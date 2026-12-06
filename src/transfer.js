// Turning a conversation into a file and back. Pure functions, no page or backend access.

const LIMITS = { messages: 2000, content: 100_000 }
const USER_LABELS = ['you', 'user', 'human', '你', '用户', '我']
const ASSISTANT_LABELS = ['assistant', 'jan', 'ai', 'bot', '助手', '助理']

export function slugify(title) {
  return String(title).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'conversation'
}

export function fileStem(thread, title) {
  return `${slugify(title)}-${thread.id.slice(0, 8)}`
}

// labels: { user, assistant, meta(meta) -> text } in the language of the page.
export function toMarkdown(thread, title, labels) {
  const extra = { user: [labels.user], assistant: [labels.assistant] }
  const lines = [`# ${String(title).replace(/\s+/g, ' ').trim()}`, '']
  for (const message of thread.messages) {
    // A line of the text that looks like a speaker heading gets a backslash, so reading the file back cannot split the message.
    const body = message.content.split('\n').map((line) => (isSpeakerLine(line, extra) ? `\\${line}` : line)).join('\n')
    lines.push(`## ${message.role === 'user' ? labels.user : labels.assistant}`, '', body, '')
    if (message.meta?.tokens !== undefined) lines.push(`*${labels.meta(message.meta)}*`, '')
  }
  return lines.join('\n')
}

export function toJson(thread, title) {
  return JSON.stringify(
    {
      format: 'jan-conversation',
      version: 1,
      title,
      messages: thread.messages.map(({ role, content, meta, createdAt }) => ({ role, content, meta, createdAt })),
    },
    null,
    2,
  )
}

function checked(title, messages) {
  if (!messages.length) throw new Error('no messages found in this file')
  if (messages.length > LIMITS.messages) throw new Error(`more than ${LIMITS.messages} messages`)
  return {
    title: String(title ?? '').trim().slice(0, 120),
    messages: messages.map((m) => ({ ...m, content: m.content.slice(0, LIMITS.content) })),
  }
}

function parseJson(text) {
  const data = JSON.parse(text)
  const list = Array.isArray(data) ? data : data?.messages
  if (!Array.isArray(list)) throw new Error('the JSON has no "messages" list')
  const messages = list.map((m, i) => {
    const role = m?.role === 'human' ? 'user' : m?.role
    if ((role !== 'user' && role !== 'assistant') || typeof m?.content !== 'string') {
      throw new Error(`message ${i + 1} needs a role (user or assistant) and text content`)
    }
    return { role, content: m.content, ...(m.meta && typeof m.meta === 'object' ? { meta: m.meta } : {}) }
  })
  return checked(Array.isArray(data) ? '' : data.title, messages)
}

const roleOf = (heading, extra) => {
  const name = heading.trim().toLowerCase()
  if ([...USER_LABELS, ...extra.user].some((x) => x.toLowerCase() === name)) return 'user'
  if ([...ASSISTANT_LABELS, ...extra.assistant].some((x) => x.toLowerCase() === name)) return 'assistant'
  return null
}

const speakerOf = (line, extra) => {
  const heading = line.match(/^\\*##\s+(.+?)\s*$/)
  return heading ? roleOf(heading[1], extra) : null
}
const isSpeakerLine = (line, extra) => speakerOf(line, extra) !== null

// The statistics line written under a reply by toMarkdown: a whole line in *italics* with " · " separators.
const isMetaLine = (line) => /^\*.+ · .+\*$/.test(line.trim()) && /token/i.test(line)

function parseMarkdown(text, extra) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let title = ''
  let current = null
  const messages = []
  const flush = () => {
    if (!current) return
    const body = [...current.lines]
    while (body.length && !body[body.length - 1].trim()) body.pop()
    if (current.role === 'assistant' && body.length && isMetaLine(body[body.length - 1])) body.pop()
    const content = body.join('\n').trim()
    if (content) messages.push({ role: current.role, content })
    current = null
  }
  for (const line of lines) {
    const heading = line.match(/^##\s+(.+?)\s*$/)
    const role = heading ? roleOf(heading[1], extra) : null
    if (role) {
      flush()
      current = { role, lines: [] }
    } else if (!current && !title && /^#\s+\S/.test(line)) {
      title = line.replace(/^#\s+/, '').trim()
    } else if (current) {
      // Undo the backslash toMarkdown put in front of a text line that looked like a speaker heading.
      current.lines.push(/^\\/.test(line) && isSpeakerLine(line, extra) ? line.slice(1) : line)
    }
  }
  flush()
  return checked(title, messages)
}

// Reads a file written by toJson or toMarkdown (or by hand in the same shape).
// extra: { user: [labels], assistant: [labels] } for the labels of the page's language.
export function parseConversation(text, filename = '', extra = { user: [], assistant: [] }) {
  const trimmed = text.replace(/^﻿/, '').trim()
  if (!trimmed) throw new Error('the file is empty')
  const result = filename.toLowerCase().endsWith('.json') || /^[[{]/.test(trimmed) ? parseJson(trimmed) : parseMarkdown(trimmed, extra)
  if (!result.title) result.title = filename.replace(/\.(md|markdown|json|txt)$/i, '').replace(/-[0-9a-f]{8}$/, '').replace(/[-_]+/g, ' ').trim().slice(0, 120)
  return result
}
