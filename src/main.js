import { fs } from 'acde:fs'
import { api } from './api.js'
import { MODELS } from './catalog.js'
import { Engine } from './engine.js'
import { t, translate } from './i18n.js'

const $ = (selector) => document.querySelector(selector)

const ICONS = {
  rename: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  remove: 'M6 6l12 12M18 6L6 18',
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('width', '15')
  svg.setAttribute('height', '15')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.setAttribute('d', ICONS[name])
  svg.append(path)
  return svg
}
const engine = new Engine()
const PARAMS = {
  temperature: { label: 'temperature', min: 0, max: 2, digits: 1 },
  top_p: { label: 'topP', min: 0, max: 1, digits: 2 },
  max_tokens: { label: 'maxTokens', min: 16, max: 1024, digits: 0 },
}

const state = {
  settings: null,
  threads: [],
  current: null, // the open conversation, with its messages
  query: '',
  generating: false,
  abort: null,
  loadingModel: false,
}

const model = () => MODELS.find((m) => m.id === state.settings.model) ?? MODELS[0]
const titleOf = (thread) => thread.title || t('untitled')

function setStatus(text) {
  $('#status').textContent = text
}

function setModelStatus(text) {
  $('#model-status').textContent = text
}

function safely(task) {
  return task().catch((error) => setStatus(t('backendError', { error: error.message })))
}

// ---- dialogs (confirm() and prompt() do not work in this runtime, so these are in-page) ----

function openDialog({ title, body, field, confirmLabel, danger = false }) {
  return new Promise((resolve) => {
    const previous = document.activeElement
    const overlay = document.createElement('div')
    overlay.className = 'overlay'
    const dialog = document.createElement('div')
    dialog.className = 'dialog'
    dialog.setAttribute('role', 'dialog')
    dialog.setAttribute('aria-modal', 'true')
    dialog.setAttribute('aria-labelledby', 'dialog-title')
    const heading = Object.assign(document.createElement('h2'), { id: 'dialog-title', textContent: title })
    dialog.append(heading)
    if (body) dialog.append(Object.assign(document.createElement('p'), { textContent: body }))
    let input = null
    if (field) {
      const label = Object.assign(document.createElement('label'), { htmlFor: 'dialog-input', textContent: field.label })
      input = Object.assign(document.createElement('input'), { id: 'dialog-input', type: 'text', value: field.value ?? '' })
      dialog.append(label, input)
    }
    const row = document.createElement('div')
    row.className = 'row'
    const cancel = Object.assign(document.createElement('button'), { type: 'button', textContent: t('cancel') })
    const confirm = Object.assign(document.createElement('button'), { type: 'button', textContent: confirmLabel })
    confirm.className = danger ? 'danger' : 'primary'
    row.append(cancel, confirm)
    dialog.append(row)
    overlay.append(dialog)
    $('#dialog-root').append(overlay)

    const close = (result) => {
      overlay.remove()
      previous?.focus?.()
      resolve(result)
    }
    cancel.addEventListener('click', () => close(null))
    confirm.addEventListener('click', () => close(input ? input.value : true))
    overlay.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') close(null)
      else if (event.key === 'Enter' && input && event.target === input) close(input.value)
      else if (event.key === 'Tab') {
        const focusable = [...dialog.querySelectorAll('input, button')]
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (event.shiftKey && document.activeElement === first) (event.preventDefault(), last.focus())
        else if (!event.shiftKey && document.activeElement === last) (event.preventDefault(), first.focus())
      }
    })
    ;(input ?? (danger ? cancel : confirm)).focus()
    input?.select()
  })
}

// ---- conversation list ----

function renderThreads() {
  const list = $('#threads')
  list.replaceChildren()
  if (!state.threads.length) {
    const item = document.createElement('li')
    item.className = 'thread-empty'
    item.textContent = state.query ? t('noMatches') : t('noThreads')
    list.append(item)
    return
  }
  for (const thread of state.threads) {
    const item = document.createElement('li')
    const active = state.current?.id === thread.id
    item.className = `thread${active ? ' active' : ''}`
    const select = Object.assign(document.createElement('button'), { type: 'button', className: 'select', textContent: titleOf(thread) })
    if (active) select.setAttribute('aria-current', 'true')
    select.addEventListener('click', () => safely(() => openThread(thread.id)))
    const rename = Object.assign(document.createElement('button'), { type: 'button', className: 'icon' })
    rename.append(icon('rename'))
    rename.setAttribute('aria-label', t('renameThread', { title: titleOf(thread) }))
    rename.addEventListener('click', () => safely(() => renameThread(thread.id)))
    const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'icon' })
    remove.append(icon('remove'))
    remove.setAttribute('aria-label', t('deleteThread', { title: titleOf(thread) }))
    remove.addEventListener('click', () => safely(() => deleteThread(thread.id)))
    item.append(select, rename, remove)
    list.append(item)
  }
}

async function refreshThreads() {
  state.threads = (await api.threads(state.query)).threads
  renderThreads()
}

async function openThread(id) {
  state.current = await api.thread(id)
  try {
    localStorage.setItem('jan:last', id)
  } catch {}
  renderChat()
  renderThreads()
}

async function newThread() {
  const thread = await api.createThread()
  state.query = ''
  $('#search').value = ''
  await refreshThreads()
  await openThread(thread.id)
  $('#input').focus()
  setStatus('')
}

async function renameThread(id) {
  const target = state.threads.find((x) => x.id === id) ?? state.current
  const title = await openDialog({
    title: t('renameTitle'),
    field: { label: t('titleLabel'), value: target.title },
    confirmLabel: t('save'),
  })
  if (title === null) return
  await api.renameThread(id, title)
  if (state.current?.id === id) state.current.title = title.trim()
  await refreshThreads()
  renderChat()
}

async function deleteThread(id) {
  const target = state.threads.find((x) => x.id === id) ?? state.current
  const ok = await openDialog({
    title: t('deleteTitle'),
    body: t('deleteBody', { title: titleOf(target) }),
    confirmLabel: t('delete'),
    danger: true,
  })
  if (!ok) return
  await api.deleteThread(id)
  const wasCurrent = state.current?.id === id
  await refreshThreads()
  if (wasCurrent) {
    state.current = null
    if (state.threads.length) await openThread(state.threads[0].id)
    else renderChat()
  }
}

// ---- messages ----

function messageNode(message) {
  const item = document.createElement('li')
  item.className = `msg ${message.role}`
  const role = Object.assign(document.createElement('div'), {
    className: 'role',
    textContent: message.role === 'user' ? t('roleUser') : t('roleAssistant'),
  })
  const body = Object.assign(document.createElement('div'), { className: 'body', textContent: message.content })
  item.append(role, body)
  if (message.meta?.tokens !== undefined) {
    const meta = Object.assign(document.createElement('div'), { className: 'meta', textContent: metaText(message.meta) })
    item.append(meta)
  }
  return item
}

function metaText(meta) {
  const line = t('metaLine', {
    temperature: meta.temperature,
    top_p: meta.top_p,
    tokens: meta.tokens,
    speed: Number(meta.speed ?? 0).toFixed(1),
  })
  return meta.stopped ? `${line} · ${t('metaStopped')}` : line
}

function renderChat() {
  $('#title').textContent = state.current ? titleOf(state.current) : t('untitled')
  $('#rename-current').disabled = !state.current
  $('#export').disabled = !state.current
  const list = $('#messages')
  list.replaceChildren()
  if (!state.current?.messages.length) {
    list.append(Object.assign(document.createElement('li'), { className: 'empty', textContent: t('emptyHint') }))
  } else {
    for (const message of state.current.messages) list.append(messageNode(message))
  }
  list.scrollTop = list.scrollHeight
}

// Rough token estimate, used only to keep the prompt inside the context window.
const estimate = (text) => [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 128 ? 0.3 : 1), 0)

function buildPrompt(thread) {
  const { system, max_tokens } = state.settings
  const budget = model().contextLength - max_tokens - 64 - estimate(system)
  const picked = []
  let used = 0
  for (let i = thread.messages.length - 1; i >= 0; i--) {
    const message = thread.messages[i]
    used += estimate(message.content) + 8
    if (used > budget && picked.length) break
    picked.unshift({ role: message.role, content: message.content })
  }
  return system.trim() ? [{ role: 'system', content: system }, ...picked] : picked
}

function setGenerating(on) {
  state.generating = on
  $('#send').hidden = on
  $('#stop').hidden = !on
  $('#input').disabled = on
  $('#load-model').disabled = on || state.loadingModel
}

async function ensureModel() {
  if (engine.modelId === model().id) return
  state.loadingModel = true
  $('#load-model').disabled = true
  setModelStatus(t('modelLoading', { done: 0, total: model().parts.length }))
  try {
    await engine.load(model(), ({ done, total, starting }) =>
      setModelStatus(starting ? t('modelStarting') : t('modelLoading', { done: done + 1, total })),
    )
    setModelStatus(t('modelLoaded', { name: model().name }))
  } catch (error) {
    setModelStatus(t('modelError', { error: error.message }))
    throw error
  } finally {
    state.loadingModel = false
    $('#load-model').disabled = state.generating
    renderModelCard()
  }
}

async function send(text) {
  if (state.generating) return
  setGenerating(true)
  try {
    if (!state.current) {
      const thread = await api.createThread()
      await openThread(thread.id)
    }
    const thread = state.current
    const first = thread.messages.length === 0
    const userMessage = await api.addMessage(thread.id, { role: 'user', content: text })
    thread.messages.push(userMessage)
    if (first && !thread.title) {
      thread.title = text.replace(/\s+/g, ' ').slice(0, 40)
      await api.renameThread(thread.id, thread.title)
    }
    renderChat()
    renderThreads()
    $('#input').value = ''

    await ensureModel()

    const params = { temperature: state.settings.temperature, top_p: state.settings.top_p, max_tokens: state.settings.max_tokens }
    const node = messageNode({ role: 'assistant', content: '' })
    $('#messages').append(node)
    const body = node.querySelector('.body')
    const list = $('#messages')
    state.abort = new AbortController()
    setStatus(t('generating'))
    const result = await engine.chat(
      buildPrompt(thread),
      params,
      (partial) => {
        body.textContent = partial
        list.scrollTop = list.scrollHeight
      },
      state.abort.signal,
    )
    const meta = { ...params, model: model().id, tokens: result.tokens, speed: Number(result.speed.toFixed(2)), stopped: result.stopped }
    if (result.text || !result.stopped) {
      const saved = await api.addMessage(thread.id, { role: 'assistant', content: result.text, meta })
      thread.messages.push(saved)
    }
    renderChat()
    await refreshThreads()
    setStatus(result.stopped ? t('stopped') : t('generated', { tokens: result.tokens, speed: result.speed.toFixed(1) }))
  } catch (error) {
    setStatus(t('genError', { error: error.message }))
    renderChat()
  } finally {
    state.abort = null
    setGenerating(false)
    $('#input').focus()
  }
}

// ---- model and parameters ----

function renderModelCard() {
  const m = model()
  const card = $('#model-card')
  card.replaceChildren()
  const name = Object.assign(document.createElement('strong'), { textContent: m.name })
  const meta = Object.assign(document.createElement('span'), {
    textContent: `${m.quantization} · ${t('modelSize', { size: Math.round(m.size / 1e6) })} · ${m.license}`,
  })
  const bundled = Object.assign(document.createElement('span'), { textContent: t('bundled') })
  card.append(name, meta, bundled)
  const loaded = engine.modelId === m.id
  $('#load-model').hidden = loaded
  if (!loaded && !state.loadingModel && !$('#model-status').textContent) setModelStatus(t('modelNotLoaded'))
}

function syncParams() {
  for (const [key, spec] of Object.entries(PARAMS)) {
    const value = state.settings[key]
    $(`#${key}`).value = value
    $(`#${key}-range`).value = value
  }
  $('#system').value = state.settings.system
}

async function commitParam(key, raw, typing = false) {
  const spec = PARAMS[key]
  let value = Number(raw)
  if (!Number.isFinite(value)) value = state.settings[key]
  value = Math.min(spec.max, Math.max(spec.min, value))
  value = Number(value.toFixed(spec.digits))
  $(`#${key}-range`).value = value
  if (!typing) $(`#${key}`).value = value
  if (value === state.settings[key]) return
  state.settings[key] = value
  await api.saveSettings({ [key]: value })
  setStatus(t('paramApplied', { name: t(spec.label), value }))
}

function debounced(task, delay) {
  let timer
  return (...args) => {
    clearTimeout(timer)
    timer = setTimeout(() => task(...args), delay)
  }
}

// A value is saved on "change" (leaving the field, releasing the slider) and also shortly after any "input",
// so it is applied however the field was edited (typing, slider, or an assistant setting the text).
function bindParams() {
  for (const key of Object.keys(PARAMS)) {
    const number = $(`#${key}`)
    const range = $(`#${key}-range`)
    const later = debounced((value) => safely(() => commitParam(key, value, true)), 500)
    range.addEventListener('input', () => {
      number.value = range.value
      later(range.value)
    })
    range.addEventListener('change', () => safely(() => commitParam(key, range.value)))
    number.addEventListener('input', () => number.value !== '' && later(number.value))
    number.addEventListener('change', () => safely(() => commitParam(key, number.value)))
  }
  const saveSystem = () =>
    safely(async () => {
      if ($('#system').value === state.settings.system) return
      state.settings.system = $('#system').value
      await api.saveSettings({ system: state.settings.system })
      setStatus(t('systemApplied'))
    })
  $('#system').addEventListener('input', debounced(saveSystem, 800))
  $('#system').addEventListener('change', saveSystem)
}

// ---- export ----

function toMarkdown(thread) {
  const lines = [`# ${titleOf(thread)}`, '']
  for (const message of thread.messages) {
    lines.push(`## ${message.role === 'user' ? t('roleUser') : t('roleAssistant')}`, '', message.content, '')
    if (message.meta?.tokens !== undefined) lines.push(`*${metaText(message.meta)}*`, '')
  }
  return lines.join('\n')
}

async function exportCurrent() {
  const thread = state.current
  if (!thread?.messages.length) return setStatus(t('nothingToExport'))
  const slug = titleOf(thread).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 40) || 'conversation'
  const path = `Jan/${slug}-${thread.id.slice(0, 8)}.md`
  try {
    await fs.writeFile('documents', path, toMarkdown(thread), { mkdirs: true })
    setStatus(t('exported', { path }))
  } catch (error) {
    setStatus(t('exportFailed', { error: error.message ?? String(error) }))
  }
}

// ---- start ----

function bindEvents() {
  $('#new-thread').addEventListener('click', () => safely(newThread))
  $('#rename-current').addEventListener('click', () => state.current && safely(() => renameThread(state.current.id)))
  $('#export').addEventListener('click', exportCurrent)
  $('#load-model').addEventListener('click', () => ensureModel().catch(() => {}))
  $('#stop').addEventListener('click', () => state.abort?.abort())
  $('#composer').addEventListener('submit', (event) => {
    event.preventDefault()
    const text = $('#input').value.trim()
    if (text) send(text)
  })
  $('#input').addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault()
      $('#composer').requestSubmit()
    }
  })
  let timer
  $('#search').addEventListener('input', (event) => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      state.query = event.target.value.trim()
      safely(refreshThreads)
    }, 200)
  })
}

async function start() {
  translate()
  bindEvents()
  bindParams()
  try {
    state.settings = await api.settings()
    if (typeof state.settings?.temperature !== 'number') throw new Error('unexpected settings response')
    syncParams()
    renderModelCard()
    await refreshThreads()
    let last = null
    try {
      last = localStorage.getItem('jan:last')
    } catch {}
    const target = state.threads.find((x) => x.id === last) ?? state.threads[0]
    if (target) await openThread(target.id)
    else renderChat()
  } catch (error) {
    state.settings ??= { model: MODELS[0].id, temperature: 0.7, top_p: 0.9, max_tokens: 256, system: '' }
    renderChat()
    setStatus(t('backendError', { error: error.message }))
  }
}

start()
