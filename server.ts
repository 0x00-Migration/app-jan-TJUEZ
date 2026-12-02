// Backend: model catalog, settings and conversation storage (this is what Jan's Tauri/Rust side did).
// The page talks to it with same-origin fetch('/api/...').
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, MODELS } from './src/catalog.js'

type Message = { id: string; role: 'user' | 'assistant'; content: string; createdAt: number; meta?: Record<string, unknown> }
type Thread = { id: string; title: string; createdAt: number; updatedAt: number; messages: Message[] }
type Store = { threads: Thread[]; settings: typeof DEFAULT_SETTINGS }

const dir = process.env.ACDE_APP_DATA ?? join(process.cwd(), '.data')
mkdirSync(dir, { recursive: true })
const file = join(dir, 'jan-store.json')

function load(): Store {
  try {
    if (existsSync(file)) {
      const data = JSON.parse(readFileSync(file, 'utf8'))
      return { threads: data.threads ?? [], settings: { ...DEFAULT_SETTINGS, ...(data.settings ?? {}) } }
    }
  } catch (error) {
    console.error('could not read the store, starting empty', error)
  }
  return { threads: [], settings: { ...DEFAULT_SETTINGS } }
}

const store = load()

function save() {
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(store))
  renameSync(tmp, file)
}

const id = () => crypto.randomUUID()
const json = (body: unknown, status = 200) => Response.json(body, { status })
const fail = (status: number, message: string) => json({ error: message }, status)

function summary(thread: Thread) {
  const last = thread.messages[thread.messages.length - 1]
  return {
    id: thread.id,
    title: thread.title,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    count: thread.messages.length,
    preview: last ? last.content.slice(0, 80) : '',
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
      return json({ threads: list.map(summary) })
    }
    if (method === 'POST') {
      const data = await body(request)
      const now = Date.now()
      const thread: Thread = { id: id(), title: String(data.title ?? '').slice(0, 120), createdAt: now, updatedAt: now, messages: [] }
      store.threads.push(thread)
      save()
      return json(thread, 201)
    }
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
        content: String(data.content ?? ''),
        createdAt: Date.now(),
        meta: data.meta && typeof data.meta === 'object' ? data.meta : undefined,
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
