import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, openSync, readSync, closeSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The backend keeps its data in ACDE_APP_DATA; point it at a throwaway folder.
const dir = mkdtempSync(join(tmpdir(), 'jan-backend-'))
process.env.ACDE_APP_DATA = dir

let backend
const call = async (method, path, body) => {
  const response = await backend.fetch(
    new Request(`http://app${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }),
  )
  return { status: response.status, data: await response.json() }
}

beforeAll(async () => {
  backend = (await import('../server.ts')).default
})

afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('conversations: create, rename, add messages, delete', async () => {
  const created = await call('POST', '/api/threads', { title: '' })
  expect(created.status).toBe(201)
  const id = created.data.id

  const renamed = await call('PATCH', `/api/threads/${id}`, { title: 'Trip plan' })
  expect(renamed.data.title).toBe('Trip plan')

  await call('POST', `/api/threads/${id}/messages`, { role: 'user', content: 'Say hi' })
  const open = await call('GET', `/api/threads/${id}`)
  expect(open.data.messages.map((m) => m.content)).toEqual(['Say hi'])

  const second = await call('POST', '/api/threads', { title: 'Scratch' })
  expect((await call('GET', '/api/threads')).data.threads).toHaveLength(2)
  await call('DELETE', `/api/threads/${second.data.id}`)
  const left = (await call('GET', '/api/threads')).data.threads
  expect(left.map((t) => t.title)).toEqual(['Trip plan'])
  expect((await call('GET', `/api/threads/${second.data.id}`)).status).toBe(404)
})

test('settings are kept and clamped', async () => {
  const saved = await call('PUT', '/api/settings', { temperature: 0.2, top_p: 5 })
  expect(saved.data.temperature).toBe(0.2)
  expect(saved.data.top_p).toBe(1)
  expect((await call('GET', '/api/settings')).data.temperature).toBe(0.2)
})

test('everything is written to the data folder as one JSON file', () => {
  const stored = JSON.parse(readFileSync(join(dir, 'jan-store.json'), 'utf8'))
  expect(stored.threads.map((t) => t.title)).toEqual(['Trip plan'])
  expect(stored.settings.temperature).toBe(0.2)
})

// The model chunks ship with the backend; the page reads them in ranges (the runtime cannot hand out a 90 MB file cheaply).
const MODEL = 'qwen2.5-0.5b-instruct-q4_0'
const CHUNK = 94371840
const chunkBytes = (index, from, length) => {
  const fd = openSync(new URL(`../models/${MODEL}.gguf.part${index}`, import.meta.url), 'r')
  try {
    const buffer = Buffer.alloc(length)
    readSync(fd, buffer, 0, length, from)
    return buffer
  } finally {
    closeSync(fd)
  }
}
const range = async (offset, length) => {
  const response = await backend.fetch(new Request(`http://app/api/models/${MODEL}/bytes?offset=${offset}&length=${length}`))
  return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) }
}

test('model bytes: a range inside one chunk file and one across two chunk files', async () => {
  const inside = await range(1000, 64)
  expect(inside.status).toBe(200)
  expect(inside.bytes.equals(chunkBytes(0, 1000, 64))).toBe(true)

  const across = await range(CHUNK - 6, 12)
  expect(across.bytes.equals(Buffer.concat([chunkBytes(0, CHUNK - 6, 6), chunkBytes(1, 0, 6)]))).toBe(true)

  // the file starts like a GGUF file
  expect((await range(0, 4)).bytes.toString('latin1')).toBe('GGUF')
})

test('model bytes: bad ranges and unknown models are refused', async () => {
  expect((await range(0, 0)).status).toBe(400)
  expect((await range(-1, 10)).status).toBe(400)
  expect((await range(0, 17 * 1024 * 1024)).status).toBe(400)
  expect((await range(428730208 - 4, 8)).status).toBe(400)
  const unknown = await backend.fetch(new Request('http://app/api/models/nope/bytes?offset=0&length=4'))
  expect(unknown.status).toBe(404)
  // the last bytes of the file can be read
  expect((await range(428730208 - 8, 8)).status).toBe(200)
})
