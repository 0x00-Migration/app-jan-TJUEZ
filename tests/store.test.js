import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Every test gets its own backend on its own empty data folder, so none depends on another or on the order they run in.
let runs = 0
async function fresh(storeText) {
  const dir = mkdtempSync(join(tmpdir(), 'jan-store-'))
  if (storeText !== undefined) writeFileSync(join(dir, 'jan-store.json'), storeText)
  process.env.ACDE_APP_DATA = dir
  const backend = (await import(`../server.ts?run=${++runs}`)).default
  const call = async (method, path, body) => {
    const response = await backend.fetch(new Request(`http://app${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) }))
    return { status: response.status, data: await response.json() }
  }
  return { dir, call, done: () => rmSync(dir, { recursive: true, force: true }) }
}

const damagedCopies = (dir) => readdirSync(dir).filter((name) => name.startsWith('jan-store.damaged-'))

test('a damaged store is kept under another name instead of being overwritten', async () => {
  const garbage = '{"threads":[{"id":"a","title":"keep me"'
  const app = await fresh(garbage)
  try {
    expect((await app.call('GET', '/api/threads')).data).toEqual({ threads: [] })
    expect(await app.call('POST', '/api/threads', { title: 'new' })).toMatchObject({ status: 201 })
    const copies = damagedCopies(app.dir)
    expect(copies).toHaveLength(1)
    expect(readFileSync(join(app.dir, copies[0]), 'utf8')).toBe(garbage)
    expect(JSON.parse(readFileSync(join(app.dir, 'jan-store.json'), 'utf8')).threads).toHaveLength(1)
  } finally {
    app.done()
  }
})

test('a store that is not an object is treated as damaged too', async () => {
  for (const text of ['null', '[]', '"x"', '']) {
    const app = await fresh(text)
    try {
      expect((await app.call('GET', '/api/threads')).status).toBe(200)
      expect(damagedCopies(app.dir)).toHaveLength(1)
    } finally {
      app.done()
    }
  }
})

test('a malformed conversation is left out, the rest is listed, and the original is kept', async () => {
  const good = { id: 'g1', seq: 1, title: 'Good', createdAt: 1, updatedAt: 2, messages: [{ id: 'm', role: 'user', content: 'hi', createdAt: 1 }] }
  const noMessages = { id: 'n1', title: 'No messages' }
  const app = await fresh(JSON.stringify({ threads: [good, noMessages, null, 5, { title: 'no id' }] }))
  try {
    const list = (await app.call('GET', '/api/threads')).data.threads
    expect(list.map((t) => t.title).sort()).toEqual(['Good', 'No messages'])
    expect((await app.call('GET', '/api/threads/n1')).data.messages).toEqual([])
    expect(damagedCopies(app.dir)).toHaveLength(1)
  } finally {
    app.done()
  }
})

test('a complete store loads without a backup', async () => {
  const app = await fresh(JSON.stringify({ threads: [{ id: 'g1', seq: 1, title: 'Good', createdAt: 1, updatedAt: 2, messages: [] }], settings: { temperature: 0.1 } }))
  try {
    expect((await app.call('GET', '/api/threads')).data.threads).toHaveLength(1)
    expect((await app.call('GET', '/api/settings')).data.temperature).toBe(0.1)
    expect(damagedCopies(app.dir)).toHaveLength(0)
  } finally {
    app.done()
  }
})

test('bulk delete removes only the listed conversations', async () => {
  const app = await fresh()
  try {
    const ids = []
    for (const title of ['a', 'b', 'c']) ids.push((await app.call('POST', '/api/threads', { title })).data.id)
    expect((await app.call('POST', '/api/threads/bulk-delete', { ids: [ids[0], ids[2], 'unknown'] })).data).toEqual({ deleted: 2 })
    expect((await app.call('GET', '/api/threads')).data.threads.map((t) => t.title)).toEqual(['b'])
    expect((await app.call('POST', '/api/threads/bulk-delete', { ids: ['nope'] })).data).toEqual({ deleted: 0 })
    expect((await app.call('POST', '/api/threads/bulk-delete', { ids: 'abc' })).status).toBe(400)
  } finally {
    app.done()
  }
})

test('import refuses bad messages, shortens huge ones and keeps only known statistics', async () => {
  const app = await fresh()
  try {
    const bad = [
      [{ role: 'system', content: 'x' }],
      [{ role: 'user', content: 5 }],
      [],
      Array.from({ length: 2001 }, () => ({ role: 'user', content: 'x' })),
    ]
    for (const messages of bad) expect((await app.call('POST', '/api/threads/import', { title: 't', messages })).status).toBe(400)

    const made = await app.call('POST', '/api/threads/import', {
      title: 't',
      messages: [{ role: 'assistant', content: 'y'.repeat(100_001), meta: { tokens: 5, speed: 'fast', evil: 'x'.repeat(5000), model: 'm' } }],
    })
    expect(made.status).toBe(201)
    expect(made.data.messages[0].content).toHaveLength(100_000)
    expect(made.data.messages[0].meta).toEqual({ tokens: 5, model: 'm' })
  } finally {
    app.done()
  }
})

test('messages: bad role, wrong method, unknown conversation, huge text, odd statistics', async () => {
  const app = await fresh()
  try {
    const id = (await app.call('POST', '/api/threads', { title: 't' })).data.id
    expect((await app.call('POST', `/api/threads/${id}/messages`, { role: 'system', content: 'x' })).status).toBe(400)
    expect((await app.call('PUT', `/api/threads/${id}/messages`, {})).status).toBe(405)
    expect((await app.call('POST', '/api/threads/nope/messages', { role: 'user', content: 'x' })).status).toBe(404)
    expect((await app.call('DELETE', '/api/threads/nope')).status).toBe(404)
    const big = await app.call('POST', `/api/threads/${id}/messages`, { role: 'user', content: 'z'.repeat(200_000) })
    expect(big.data.content).toHaveLength(100_000)
    const arrayMeta = await app.call('POST', `/api/threads/${id}/messages`, { role: 'assistant', content: 'a', meta: [1, 2] })
    expect(arrayMeta.data.meta).toBeUndefined()
  } finally {
    app.done()
  }
})

test('settings: every field is clamped and an unknown model is ignored', async () => {
  const app = await fresh()
  try {
    const high = (await app.call('PUT', '/api/settings', { temperature: 9, top_p: 9, max_tokens: 5000, system: 's'.repeat(5000), model: 'nope' })).data
    expect(high).toMatchObject({ temperature: 2, top_p: 1, max_tokens: 1024 })
    expect(high.system).toHaveLength(4000)
    expect(high.model).not.toBe('nope')
    expect((await app.call('PUT', '/api/settings', { temperature: -3, max_tokens: 1 })).data).toMatchObject({ temperature: 0, max_tokens: 16 })
    expect((await app.call('PUT', '/api/settings', { temperature: 'warm' })).data.temperature).toBe(0)
  } finally {
    app.done()
  }
})

test('templates: validation, unknown ids, the limit, and the language of the defaults', async () => {
  const app = await fresh()
  try {
    expect((await app.call('PATCH', '/api/templates/nope', { name: 'x' })).status).toBe(404)
    // A request for an unknown template must not fill the store with English defaults for a user who has not asked yet.
    expect((await app.call('GET', '/api/templates?lang=zh')).data.templates[0].name).toMatch(/[一-鿿]/)
    expect((await app.call('GET', '/api/templates?lang=constructor')).status).toBe(200)
    expect((await app.call('GET', '/api/templates?lang=__proto__')).status).toBe(200)

    expect((await app.call('POST', '/api/templates', { name: '', text: 'x' })).status).toBe(400)
    expect((await app.call('POST', '/api/templates', { name: 'x', text: '  ' })).status).toBe(400)
    const made = (await app.call('POST', '/api/templates', { name: 'Mine', text: 'Hi {who}' })).data
    expect((await app.call('PATCH', `/api/templates/${made.id}`, { name: 'Renamed' })).data).toMatchObject({ name: 'Renamed', text: 'Hi {who}' })
    expect((await app.call('DELETE', `/api/templates/${made.id}`)).status).toBe(200)
    expect((await app.call('DELETE', `/api/templates/${made.id}`)).status).toBe(404)

    const count = (await app.call('GET', '/api/templates')).data.templates.length
    for (let i = count; i < 100; i++) expect((await app.call('POST', '/api/templates', { name: `t${i}`, text: 'x' })).status).toBe(201)
    expect((await app.call('POST', '/api/templates', { name: 'one too many', text: 'x' })).status).toBe(400)
  } finally {
    app.done()
  }
})

test('a template request for an unknown id does not seed the defaults', async () => {
  const app = await fresh()
  try {
    await app.call('DELETE', '/api/templates/nope')
    expect(JSON.parse(existsSync(join(app.dir, 'jan-store.json')) ? readFileSync(join(app.dir, 'jan-store.json'), 'utf8') : '{}').templates ?? null).toBeNull()
  } finally {
    app.done()
  }
})

test('search ignores case and shows a snippet; numbers keep rising after a delete', async () => {
  const app = await fresh()
  try {
    const first = (await app.call('POST', '/api/threads', { title: 'one' })).data
    const second = (await app.call('POST', '/api/threads', { title: 'two' })).data
    const third = (await app.call('POST', '/api/threads', { title: 'three' })).data
    expect([first.seq, second.seq, third.seq]).toEqual([1, 2, 3])
    await app.call('DELETE', `/api/threads/${third.id}`)
    expect((await app.call('POST', '/api/threads', { title: 'four' })).data.seq).toBe(3)
    await app.call('DELETE', `/api/threads/${second.id}`)
    expect((await app.call('POST', '/api/threads', { title: 'five' })).data.seq).toBe(4)

    await app.call('POST', `/api/threads/${first.id}/messages`, { role: 'user', content: 'I like a ripe Banana in the morning' })
    const found = (await app.call('GET', '/api/threads?q=BANANA')).data.threads
    expect(found.map((t) => t.title)).toEqual(['one'])
    expect(found[0].snippet.toLowerCase()).toContain('banana')
  } finally {
    app.done()
  }
})

test('benchmarks keep the last 50 and ignore values that are not numbers', async () => {
  const app = await fresh()
  try {
    for (let i = 1; i <= 55; i++) await app.call('POST', '/api/benchmarks', { tokens: i })
    const list = (await app.call('GET', '/api/benchmarks')).data.benchmarks
    expect(list).toHaveLength(50)
    expect(list[0].tokens).toBe(6)
    expect(list.at(-1).tokens).toBe(55)

    const odd = (await app.call('POST', '/api/benchmarks', { tokens: null, firstTokenMs: '', generationSpeed: 'x', cores: '8', memoryGb: true })).data
    expect(odd.tokens).toBeUndefined()
    expect(odd.firstTokenMs).toBeUndefined()
    expect(odd.generationSpeed).toBeUndefined()
    expect(odd.memoryGb).toBeUndefined()
    expect(odd.cores).toBe(8)
  } finally {
    app.done()
  }
})
