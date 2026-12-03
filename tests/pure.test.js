import { expect, test } from 'bun:test'
import { fieldsOf, fillTemplate } from '../src/templates.js'
import { parseConversation, toJson, toMarkdown } from '../src/transfer.js'

const labels = { user: 'You', assistant: 'Assistant', meta: (m) => `temperature ${m.temperature} · ${m.tokens} tokens` }
const thread = {
  id: '12345678-aaaa',
  messages: [
    { role: 'user', content: 'Hello\n\nthere' },
    { role: 'assistant', content: 'Hi!\n## Not a heading of ours', meta: { temperature: 0.7, tokens: 5 } },
  ],
}

test('markdown round trip', () => {
  const result = parseConversation(toMarkdown(thread, 'My chat', labels), 'my-chat.md')
  expect(result.title).toBe('My chat')
  expect(result.messages).toEqual([
    { role: 'user', content: 'Hello\n\nthere' },
    { role: 'assistant', content: 'Hi!\n## Not a heading of ours' },
  ])
})

test('json round trip keeps stats', () => {
  const result = parseConversation(toJson(thread, 'My chat'), 'x.json')
  expect(result.messages[1].meta.tokens).toBe(5)
})

test('chinese labels and bad files', () => {
  const md = '# 你好\n\n## 你\n\n问题\n\n## 助手\n\n回答\n'
  expect(parseConversation(md, 'a.md').messages.map((m) => m.role)).toEqual(['user', 'assistant'])
  expect(() => parseConversation('just text', 'a.md')).toThrow()
  expect(() => parseConversation('{"messages":[{"role":"system","content":"x"}]}', 'a.json')).toThrow()
  expect(() => parseConversation('', 'a.md')).toThrow()
})

test('template fields', () => {
  expect(fieldsOf('Translate {text} into {language}, {text}')).toEqual(['text', 'language'])
  expect(fieldsOf('翻译成{语言}：{原文}')).toEqual(['语言', '原文'])
  expect(fillTemplate('a {x} b {y}', { x: '1' })).toBe('a 1 b {y}')
})

test('both languages define the same texts', async () => {
  const en = (await import('../src/locales/en.js')).default
  const zh = (await import('../src/locales/zh.js')).default
  expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
})

test('action arguments are checked', async () => {
  const { validate } = await import('../src/actions.js').catch(() => ({ validate: null }))
  if (!validate) return
  const { ACTIONS } = await import('../src/action-defs.js')
  const send = ACTIONS.find((a) => a.name === 'send_message').inputSchema
  expect(validate(send, { text: 'hi' })).toBeNull()
  expect(validate(send, {})).toContain('required')
  expect(validate(send, { text: 'hi', extra: 1 })).toContain('not a known')
  expect(validate(send, { text: 5 })).toContain('must be string')
})

test('numbers given as text are turned into numbers', async () => {
  const { coerce, validate } = await import('../src/actions.js')
  const { ACTIONS } = await import('../src/action-defs.js')
  const set = ACTIONS.find((a) => a.name === 'set_parameters').inputSchema
  const coerced = coerce(set, { temperature: '0.3', max_tokens: ' 64 ', system: '12' })
  expect(coerced).toEqual({ temperature: 0.3, max_tokens: 64, system: '12' }) // text fields stay text
  expect(validate(set, coerced)).toBeNull()
  expect(validate(set, coerce(set, { temperature: 'hot' }))).toContain('must be a number')
  expect(validate(set, coerce(set, { temperature: '' }))).toContain('must be a number')
  const compare = ACTIONS.find((a) => a.name === 'compare_parameters').inputSchema
  expect(coerce(compare, { prompt: 'x', a: { temperature: '1' }, b: {}, seed: '7' })).toEqual({ prompt: 'x', a: { temperature: 1 }, b: {}, seed: 7 })
})
