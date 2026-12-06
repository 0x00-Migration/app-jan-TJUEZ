// Backend: model catalog, settings, conversations, prompt templates and benchmark history
// (this is what Jan's Tauri/Rust side did). The page talks to it with same-origin fetch('/api/...').
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATES, MODELS } from './src/catalog.js'
import { chooseDataDir } from './src/datadir'

type Message = { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; meta?: Record<string, unknown> }
type Thread = { id: string; seq: number; title: string; createdAt: number; updatedAt: number; messages: Message[] }
type Template = { id: string; name: string; text: string }
type Benchmark = Record<string, unknown> & { id: string; at: number }
type Store = { threads: Thread[]; settings: typeof DEFAULT_SETTINGS; templates: Template[] | null; benchmarks: Benchmark[] }

const MAX_IMPORT_MESSAGES = 2000
const MAX_CONTENT = 100_000
const MAX_BENCHMARKS = 50

const chosen = process.env.ACDE_APP_DATA ? chooseDataDir() : { dir: join(process.cwd(), '.data'), reason: 'a folder next to the program (no ACDE_APP_DATA)' }
const dir = chosen.dir
console.log(`jan: data in ${dir} (${chosen.reason})`)
mkdirSync(dir, { recursive: true })
const file = join(dir, 'jan-store.json')

const id = () => crypto.randomUUID()
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

// Only the statistics the page writes under a reply are kept; anything else (or anything big) in `meta` is dropped.
function cleanMeta(meta: unknown): Message['meta'] {
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return undefined
  const source = meta as Record<string, unknown>
  const kept: Record<string, unknown> = {}
  for (const key of ['temperature', 'top_p', 'max_tokens', 'seed', 'tokens', 'speed']) if (finite(source[key])) kept[key] = source[key]
  if (typeof source.model === 'string') kept.model = source.model.slice(0, 120)
  if (typeof source.stopped === 'boolean') kept.stopped = source.stopped
  return Object.keys(kept).length ? kept : undefined
}

// A store written by an older version, edited by hand or cut short: keep every conversation that is still usable.
function cleanThread(raw: any): Thread | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null
  const createdAt = finite(raw.createdAt) ? raw.createdAt : Date.now()
  const messages: Message[] = []
  for (const m of Array.isArray(raw.messages) ? raw.messages : []) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') continue
    messages.push({ id: typeof m.id === 'string' && m.id ? m.id : id(), role: m.role, content: m.content, createdAt: finite(m.createdAt) ? m.createdAt : createdAt, meta: m.meta })
  }
  return { ...raw, title: typeof raw.title === 'string' ? raw.title : '', createdAt, updatedAt: finite(raw.updatedAt) ? raw.updatedAt : createdAt, messages }
}

// Never let a damaged file be overwritten by the next save: keep it next to the store under another name.
function keepDamaged(reason: string) {
  const backup = join(dir, `jan-store.damaged-${Date.now()}.json`)
  try {
    copyFileSync(file, backup)
    console.error(`jan: ${reason}; the original is kept as ${backup}`)
  } catch (error) {
    console.error(`jan: ${reason}; could not keep a copy`, error)
  }
}

function load(): Store {
  if (!existsSync(file)) return { threads: [], settings: { ...DEFAULT_SETTINGS }, templates: null, benchmarks: [] }
  let data: any
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('the store is not an object')
  } catch (error) {
    keepDamaged(`the store could not be read (${(error as Error).message})`)
    return { threads: [], settings: { ...DEFAULT_SETTINGS }, templates: null, benchmarks: [] }
  }
  const listed: unknown[] = Array.isArray(data.threads) ? data.threads : []
  const threads = listed.map(cleanThread).filter((t): t is Thread => t !== null)
  if (threads.length !== listed.length || (data.threads !== undefined && !Array.isArray(data.threads))) keepDamaged(`${listed.length - threads.length} conversation(s) in the store were unusable and left out`)
  // Older stores had no sequence numbers: number the conversations in the order they were created.
  let seq = Math.max(0, ...threads.map((t) => (finite(t.seq) ? t.seq : 0)))
  for (const thread of [...threads].sort((a, b) => a.createdAt - b.createdAt)) if (!finite(thread.seq)) thread.seq = ++seq
  return {
    threads,
    settings: { ...DEFAULT_SETTINGS, ...(data.settings && typeof data.settings === 'object' ? data.settings : {}) },
    templates: Array.isArray(data.templates) ? data.templates : null,
    benchmarks: Array.isArray(data.benchmarks) ? data.benchmarks : [],
  }
}

const store = load()

function save() {
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(store))
  renameSync(tmp, file)
}

// The model chunks ship with the backend (backend.files in acde.config.jsonc). A page that fetched a 90 MB asset would
// hold it twice at once, which an app cannot afford on Dopame OS (1 GiB for everything), so the page asks for ranges.
const MODEL_DIR = join(import.meta.dir, 'models')
const MAX_RANGE = 16 * 1024 * 1024

function readModelRange(model: (typeof MODELS)[number], offset: number, length: number) {
  const out = Buffer.alloc(length)
  let done = 0
  while (done < length) {
    const at = offset + done
    const index = Math.floor(at / model.partSize)
    const inPart = at - index * model.partSize
    const take = Math.min(length - done, model.partSize - inPart)
    const fd = openSync(join(MODEL_DIR, model.parts[index]), 'r')
    try {
      const got = readSync(fd, out, done, take, inPart)
      if (got !== take) throw new Error(`${model.parts[index]} is shorter than expected`)
    } finally {
      closeSync(fd)
    }
    done += take
  }
  return out
}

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
      meta: cleanMeta(item.meta),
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

function templates(lang: string) {
  if (!store.templates) {
    const defaults = Object.hasOwn(DEFAULT_TEMPLATES, lang) ? DEFAULT_TEMPLATES[lang as keyof typeof DEFAULT_TEMPLATES] : DEFAULT_TEMPLATES.en
    store.templates = defaults.map((x) => ({ id: id(), ...x }))
    save()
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

  const bytes = path.match(/^\/api\/models\/([\w.-]+)\/bytes$/)
  if (bytes && method === 'GET') {
    const model = MODELS.find((m) => m.id === bytes[1])
    if (!model) return fail(404, 'model not found')
    const offset = Number(url.searchParams.get('offset'))
    const length = Number(url.searchParams.get('length'))
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 1 || length > MAX_RANGE || offset + length > model.size) {
      return fail(400, `offset and length must be whole numbers inside the file (${model.size} bytes), at most ${MAX_RANGE} bytes at a time`)
    }
    return new Response(readModelRange(model, offset, length), { headers: { 'content-type': 'application/octet-stream' } })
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
      save()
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
      save()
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
    save()
    return json(thread, 201)
  }

  if (path === '/api/threads/bulk-delete' && method === 'POST') {
    const data = await body(request)
    if (!Array.isArray(data.ids)) return fail(400, 'ids must be a list')
    const ids = new Set(data.ids.map(String))
    const before = store.threads.length
    store.threads = store.threads.filter((t) => !ids.has(t.id))
    save()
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
        meta: cleanMeta(data.meta),
      }
      thread.messages.push(message)
      thread.updatedAt = message.createdAt
      save()
      return json(message, 201)
    }

    if (method === 'GET') return json(thread)
    if (method === 'PATCH') {
      const data = await body(request)
      if (typeof data.title === 'string') thread.title = data.title.trim().slice(0, 120)
      thread.updatedAt = Date.now()
      save()
      return json(summary(thread))
    }
    if (method === 'DELETE') {
      store.threads = store.threads.filter((t) => t !== thread)
      save()
      return json({ ok: true })
    }
  }

  if (path === '/api/templates') {
    if (method === 'GET') return json({ templates: templates(url.searchParams.get('lang') ?? 'en') })
    if (method === 'POST') {
      const data = await body(request)
      const clean = cleanTemplate(data)
      if (typeof clean === 'string') return fail(400, clean)
      const list = templates(String(data.lang ?? 'en'))
      if (list.length >= 100) return fail(400, 'at most 100 templates')
      const template = { id: id(), ...clean }
      list.push(template)
      save()
      return json(template, 201)
    }
  }

  const templateMatch = path.match(/^\/api\/templates\/([\w-]+)$/)
  if (templateMatch) {
    const list = store.templates ?? []
    const template = list.find((x) => x.id === templateMatch[1])
    if (!template) return fail(404, 'template not found')
    if (method === 'PATCH') {
      const clean = cleanTemplate({ name: template.name, text: template.text, ...(await body(request)) })
      if (typeof clean === 'string') return fail(400, clean)
      Object.assign(template, clean)
      save()
      return json(template)
    }
    if (method === 'DELETE') {
      store.templates = list.filter((x) => x !== template)
      save()
      return json({ ok: true })
    }
  }

  if (path === '/api/benchmarks') {
    if (method === 'GET') return json({ benchmarks: store.benchmarks })
    if (method === 'POST') {
      const data = await body(request)
      const numbers = ['firstTokenMs', 'generationSpeed', 'tokens', 'promptTokens', 'contextLength', 'cores', 'memoryGb']
      const entry: Benchmark = { id: id(), at: Date.now() }
      for (const key of numbers) {
        const value = data[key]
        if (finite(value) || (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))) entry[key] = Number(value)
      }
      for (const key of ['model', 'cpu']) if (typeof data[key] === 'string') entry[key] = data[key].slice(0, 120)
      store.benchmarks = [...store.benchmarks, entry].slice(-MAX_BENCHMARKS)
      save()
      return json(entry, 201)
    }
    if (method === 'DELETE') {
      store.benchmarks = []
      save()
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
