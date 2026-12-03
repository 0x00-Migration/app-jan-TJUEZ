// Backend: model catalog, settings, conversations, prompt templates and benchmark history
// (this is what Jan's Tauri/Rust side did). The page talks to it with same-origin fetch('/api/...').
import { fs } from 'acde:fs'
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATES, MODELS } from './src/catalog.js'

type Message = { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; meta?: Record<string, unknown> }
type Thread = { id: string; seq: number; title: string; createdAt: number; updatedAt: number; messages: Message[] }
type Template = { id: string; name: string; text: string }
type Benchmark = Record<string, unknown> & { id: string; at: number }
type Store = { threads: Thread[]; settings: typeof DEFAULT_SETTINGS; templates: Template[] | null; benchmarks: Benchmark[] }

const MAX_IMPORT_MESSAGES = 2000
const MAX_CONTENT = 100_000
const MAX_BENCHMARKS = 50

// The store is one JSON file in the app's private folder (the `fs` capability).
const ROOT = 'private'
const FILE = 'jan-store.json'

async function load(): Promise<Store> {
  try {
    const found = await fs.readText(ROOT, FILE).catch(() => null)
    if (found) {
      const data = JSON.parse(found.text)
      const threads: Thread[] = data.threads ?? []
      // Older stores had no sequence numbers: number the conversations in the order they were created.
      let seq = Math.max(0, ...threads.map((t) => t.seq ?? 0))
      for (const thread of [...threads].sort((a, b) => a.createdAt - b.createdAt)) thread.seq ??= ++seq
      return {
        threads,
        settings: { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) },
        templates: Array.isArray(data.templates) ? data.templates : null,
        benchmarks: Array.isArray(data.benchmarks) ? data.benchmarks : [],
      }
    }
  } catch (error) {
    console.error('could not read the store, starting empty', error)
  }
  return { threads: [], settings: { ...DEFAULT_SETTINGS }, templates: null, benchmarks: [] }
}

const store = await load()

// Writes go one after another so a slow one cannot land after a newer one; a handler waits for its own write.
let writing: Promise<unknown> = Promise.resolve()
function save() {
  const text = JSON.stringify(store)
  const next = writing.then(() => fs.writeFile(ROOT, FILE, text, { mkdirs: true }))
  writing = next.catch((error) => console.error('could not save the store', error))
  return next
}

const id = () => crypto.randomUUID()
const json = (body: unknown, status = 200) => Response.json(body, { status })
const fail = (status: number, message: string) => json({ error: message }, status)
const nextSeq = () => Math.max(0, ...store.threads.map((t) => t.seq)) + 1

// When a search matched only inside the messages, shows the matching text so the hit can be told apart.
function snippet(thread: Thread, q: string) {
  if (!q || thread.title.toLowerCase().includes(q)) return undefined
  for (const message of thread.messages) {
    const at = message.content.toLowerCase().indexOf(q)
    if (at < 0) continue
    const start = Math.max(0, at - 24)
    return `${start ? '…' : ''}${message.content.slice(start, at + q.length + 40).replace(/\s+/g, ' ')}…`
  }
  return undefined
}

function summary(thread: Thread, q = '') {
  const last = thread.messages[thread.messages.length - 1]
  return {
    id: thread.id,
    seq: thread.seq,
    title: thread.title,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    count: thread.messages.length,
    preview: last ? last.content.slice(0, 80) : '',
    snippet: snippet(thread, q),
  }
}

function clamp(value: unknown, min: number, max: number, fallback: number) {
  const n = Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

async function body(request: Request) {
  try {
    return (await request.json()) as Record<string, any>
  } catch {
    return {}
  }
}

// Messages from a file or an assistant call are untrusted: keep only what a conversation can hold.
function cleanMessages(input: unknown): Message[] | string {
  if (!Array.isArray(input) || !input.length) return 'messages must be a non-empty list'
  if (input.length > MAX_IMPORT_MESSAGES) return `at most ${MAX_IMPORT_MESSAGES} messages`
  const now = Date.now()
  const messages: Message[] = []
  for (const [index, item] of input.entries()) {
    if (!item || (item.role !== 'user' && item.role !== 'assistant') || typeof item.content !== 'string') {
      return `message ${index + 1} needs a role (user or assistant) and text content`
    }
    messages.push({
      id: id(),
      role: item.role,
      content: item.content.slice(0, MAX_CONTENT),
      createdAt: now + index,
      meta: item.meta && typeof item.meta === 'object' && !Array.isArray(item.meta) ? item.meta : undefined,
    })
  }
  return messages
}

function cleanTemplate(data: Record<string, any>): { name: string; text: string } | string {
  const name = String(data.name ?? '').trim().slice(0, 80)
  const text = String(data.text ?? '').trim().slice(0, 4000)
  if (!name) return 'a template needs a name'
  if (!text) return 'a template needs text'
  return { name, text }
}

async function templates(lang: string) {
  if (!store.templates) {
    const defaults = DEFAULT_TEMPLATES[lang as keyof typeof DEFAULT_TEMPLATES] ?? DEFAULT_TEMPLATES.en
    store.templates = defaults.map((x) => ({ id: id(), ...x }))
    await save()
  }
  return store.templates
}

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const path = url.pathname.replace(/\/+$/, '')
  const method = request.method

  if (path === '/api/models' && method === 'GET') {
    return json({ models: MODELS.map(({ parts, ...model }) => ({ ...model, files: parts.length })), selected: store.settings.model })
  }

  if (path === '/api/settings') {
    if (method === 'GET') return json(store.settings)
    if (method === 'PUT') {
      const data = await body(request)
      const s = store.settings
      s.temperature = clamp(data.temperature, 0, 2, s.temperature)
      s.top_p = clamp(data.top_p, 0, 1, s.top_p)
      s.max_tokens = Math.round(clamp(data.max_tokens, 16, 1024, s.max_tokens))
      if (typeof data.system === 'string') s.system = data.system.slice(0, 4000)
      if (typeof data.model === 'string' && MODELS.some((m) => m.id === data.model)) s.model = data.model
      await save()
      return json(s)
    }
  }

  if (path === '/api/threads') {
    if (method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').trim().toLowerCase()
      const list = store.threads
        .filter((t) => !q || t.title.toLowerCase().includes(q) || t.messages.some((m) => m.content.toLowerCase().includes(q)))
        .sort((a, b) => b.updatedAt - a.updatedAt)
      return json({ threads: list.map((thread) => summary(thread, q)) })
    }
    if (method === 'POST') {
      const data = await body(request)
      const now = Date.now()
      const thread: Thread = { id: id(), seq: nextSeq(), title: String(data.title ?? '').slice(0, 120), createdAt: now, updatedAt: now, messages: [] }
      store.threads.push(thread)
      await save()
      return json(thread, 201)
    }
  }

  // Creates a conversation that already holds messages (importing a file, keeping a comparison).
  if (path === '/api/threads/import' && method === 'POST') {
    const data = await body(request)
    const messages = cleanMessages(data.messages)
    if (typeof messages === 'string') return fail(400, messages)
    const now = Date.now()
    const thread: Thread = { id: id(), seq: nextSeq(), title: String(data.title ?? '').trim().slice(0, 120), createdAt: now, updatedAt: now, messages }
    store.threads.push(thread)
    await save()
    return json(thread, 201)
  }

  if (path === '/api/threads/bulk-delete' && method === 'POST') {
    const data = await body(request)
    if (!Array.isArray(data.ids)) return fail(400, 'ids must be a list')
    const ids = new Set(data.ids.map(String))
    const before = store.threads.length
    store.threads = store.threads.filter((t) => !ids.has(t.id))
    await save()
    return json({ deleted: before - store.threads.length })
  }

  const match = path.match(/^\/api\/threads\/([\w-]+)(\/messages)?$/)
  if (match) {
    const thread = store.threads.find((t) => t.id === match[1])
    if (!thread) return fail(404, 'conversation not found')

    if (match[2]) {
      if (method !== 'POST') return fail(405, 'method not allowed')
      const data = await body(request)
      if (data.role !== 'user' && data.role !== 'assistant') return fail(400, 'role must be user or assistant')
      const message: Message = {
        id: id(),
        role: data.role,
        content: String(data.content ?? '').slice(0, MAX_CONTENT),
        createdAt: Date.now(),
        meta: data.meta && typeof data.meta === 'object' ? data.meta : undefined,
      }
      thread.messages.push(message)
      thread.updatedAt = message.createdAt
      await save()
      return json(message, 201)
    }

    if (method === 'GET') return json(thread)
    if (method === 'PATCH') {
      const data = await body(request)
      if (typeof data.title === 'string') thread.title = data.title.trim().slice(0, 120)
      thread.updatedAt = Date.now()
      await save()
      return json(summary(thread))
    }
    if (method === 'DELETE') {
      store.threads = store.threads.filter((t) => t !== thread)
      await save()
      return json({ ok: true })
    }
  }

  if (path === '/api/templates') {
    if (method === 'GET') return json({ templates: await templates(url.searchParams.get('lang') ?? 'en') })
    if (method === 'POST') {
      const data = await body(request)
      const clean = cleanTemplate(data)
      if (typeof clean === 'string') return fail(400, clean)
      const list = await templates(String(data.lang ?? 'en'))
      if (list.length >= 100) return fail(400, 'at most 100 templates')
      const template = { id: id(), ...clean }
      list.push(template)
      await save()
      return json(template, 201)
    }
  }

  const templateMatch = path.match(/^\/api\/templates\/([\w-]+)$/)
  if (templateMatch) {
    const list = await templates('en')
    const template = list.find((x) => x.id === templateMatch[1])
    if (!template) return fail(404, 'template not found')
    if (method === 'PATCH') {
      const clean = cleanTemplate({ name: template.name, text: template.text, ...(await body(request)) })
      if (typeof clean === 'string') return fail(400, clean)
      Object.assign(template, clean)
      await save()
      return json(template)
    }
    if (method === 'DELETE') {
      store.templates = list.filter((x) => x !== template)
      await save()
      return json({ ok: true })
    }
  }

  if (path === '/api/benchmarks') {
    if (method === 'GET') return json({ benchmarks: store.benchmarks })
    if (method === 'POST') {
      const data = await body(request)
      const numbers = ['firstTokenMs', 'generationSpeed', 'tokens', 'promptTokens', 'contextLength', 'cores', 'memoryGb']
      const entry: Benchmark = { id: id(), at: Date.now() }
      for (const key of numbers) if (Number.isFinite(Number(data[key]))) entry[key] = Number(data[key])
      for (const key of ['model', 'cpu']) if (typeof data[key] === 'string') entry[key] = data[key].slice(0, 120)
      store.benchmarks = [...store.benchmarks, entry].slice(-MAX_BENCHMARKS)
      await save()
      return json(entry, 201)
    }
    if (method === 'DELETE') {
      store.benchmarks = []
      await save()
      return json({ ok: true })
    }
  }

  return fail(404, 'not found')
}

export default {
  async fetch(request: Request) {
    try {
      return await handle(request)
    } catch (error) {
      console.error(error)
      return fail(500, 'internal error')
    }
  },
}
