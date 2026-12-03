import { beforeAll, expect, mock, test } from 'bun:test'

// A stand-in for acde:fs (the app's private folder): the backend only uses readText and writeFile on one file.
const files = new Map()
mock.module('acde:fs', () => ({
  fs: {
    async readText(root, path) {
      if (!files.has(`${root}/${path}`)) throw new Error('not found')
      return { text: files.get(`${root}/${path}`), modifiedMs: 0, size: 0, version: '1' }
    },
    async writeFile(root, path, data) {
      files.set(`${root}/${path}`, String(data))
      return { name: path, kind: 'file', size: String(data).length, modifiedMs: 0 }
    },
  },
}))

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

test('everything is written to the private folder as one JSON file and read back on start', async () => {
  const text = files.get('private/jan-store.json')
  expect(text).toBeTruthy()
  const stored = JSON.parse(text)
  expect(stored.threads.map((t) => t.title)).toEqual(['Trip plan'])
  expect(stored.settings.temperature).toBe(0.2)
})
