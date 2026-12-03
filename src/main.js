import { fs } from 'acde:fs'
import { registerActions } from './actions.js'
import { api } from './api.js'
import { MODELS } from './catalog.js'
import { element, openDialog } from './dialogs.js'
import { Engine } from './engine.js'
import { createFeatures } from './features.js'
import { everyLocale, locale, t, translate } from './i18n.js'
import { fileStem, toJson, toMarkdown } from './transfer.js'

const $ = (selector) => document.querySelector(selector)

const ICONS = {
  rename: 'M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4',
  remove: 'M6 6l12 12M18 6L6 18',
}

function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  for (const [key, value] of Object.entries({
    viewBox: '0 0 24 24', width: '15', height: '15', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true',
  })) svg.setAttribute(key, value)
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
  stream: null, // the reply being written: { threadId, text, body, cancelled }
  selecting: false,
  selected: new Set(),
  busy: 0, // long jobs started by a panel (comparison, benchmark)
}

class AppError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

const model = () => MODELS.find((m) => m.id === state.settings.model) ?? MODELS[0]
const titleOf = (thread) => thread.title || t('untitledN', { n: thread.seq ?? '' }).trim()
const messageText = (error) => error?.message ?? String(error)

function setStatus(text) {
  $('#status').textContent = text
}

function setModelStatus(text) {
  $('#model-status').textContent = text
}

function safely(task) {
  return task().catch((error) => setStatus(t('backendError', { error: messageText(error) })))
}

const normalize = (key, raw) => {
  const spec = PARAMS[key]
  let value = Number(raw)
  if (!Number.isFinite(value)) value = state.settings[key]
  return Number(Math.min(spec.max, Math.max(spec.min, value)).toFixed(spec.digits))
}

// ---- conversation list ----

function renderThreads() {
  const list = $('#threads')
  list.replaceChildren()
  $('#search-status').textContent = state.query ? t('searchResults', { count: state.threads.length, query: state.query }) : ''
  $('#select-mode').setAttribute('aria-pressed', String(state.selecting))
  $('#select-mode').textContent = state.selecting ? t('selectDone') : t('selectMode')
  renderSelectionBar()
  if (!state.threads.length) {
    list.append(element('li', { className: 'thread-empty', textContent: state.query ? t('noMatches') : t('noThreads') }))
    return
  }
  for (const thread of state.threads) {
    const item = element('li')
    const active = state.current?.id === thread.id
    item.className = `thread${active ? ' active' : ''}`
    const name = titleOf(thread)
    if (state.selecting) {
      const box = element('input', { type: 'checkbox', className: 'pick', checked: state.selected.has(thread.id) })
      box.setAttribute('aria-label', t('selectThread', { title: name }))
      box.addEventListener('change', () => {
        if (box.checked) state.selected.add(thread.id)
        else state.selected.delete(thread.id)
        renderSelectionBar()
      })
      item.append(box)
    }
    const select = element('button', { type: 'button', className: 'select', textContent: name })
    if (active) select.setAttribute('aria-current', 'true')
    select.addEventListener('click', () => safely(() => openThread(thread.id)))
    item.append(select)
    if (!state.selecting) {
      const rename = element('button', { type: 'button', className: 'icon' }, icon('rename'))
      rename.setAttribute('aria-label', t('renameThread', { title: name }))
      rename.addEventListener('click', () => safely(() => renameThreadDialog(thread.id)))
      const remove = element('button', { type: 'button', className: 'icon' }, icon('remove'))
      remove.setAttribute('aria-label', t('deleteThread', { title: name }))
      remove.addEventListener('click', () => safely(() => deleteThreadDialog(thread.id)))
      item.append(rename, remove)
    }
    if (thread.snippet) item.append(element('div', { className: 'snippet', textContent: thread.snippet }))
    list.append(item)
  }
}

function renderSelectionBar() {
  const bar = $('#selection-bar')
  bar.hidden = !state.selecting
  if (!state.selecting) return
  const count = state.selected.size
  $('#selection-count').textContent = t('selectedCount', { count })
  $('#select-all').textContent = t('selectAll')
  $('#delete-selected').textContent = t('deleteSelected', { count })
  $('#export-selected').textContent = t('exportSelected', { count })
  $('#delete-selected').disabled = !count
  $('#export-selected').disabled = !count
}

async function refreshThreads() {
  state.threads = (await api.threads(state.query)).threads
  state.selected = new Set([...state.selected].filter((id) => state.threads.some((x) => x.id === id)))
  renderThreads()
}

async function openThread(id) {
  state.current = await api.thread(id)
  try {
    localStorage.setItem('jan:last', id)
  } catch {}
  renderChat()
  renderThreads()
  return state.current
}

// Reloads the open conversation after it changed on the backend, if it is still the one being shown.
async function reloadCurrent(id) {
  if (state.current?.id !== id) return
  state.current = await api.thread(id)
  renderChat()
}

async function createConversation(title = '') {
  const thread = await api.createThread(String(title).trim().slice(0, 120))
  state.query = ''
  $('#search').value = ''
  await refreshThreads()
  await openThread(thread.id)
  return thread
}

async function renameConversation(id, title) {
  const clean = String(title).trim()
  if (!clean) throw new AppError('bad_args', 'the title cannot be empty')
  await api.renameThread(id, clean)
  if (state.current?.id === id) state.current.title = clean.slice(0, 120)
  await refreshThreads()
  renderChat()
  return clean.slice(0, 120)
}

async function deleteConversation(id) {
  if (state.stream?.threadId === id) {
    state.stream.cancelled = true
    state.abort?.abort()
  }
  await api.deleteThread(id)
  const wasCurrent = state.current?.id === id
  state.selected.delete(id)
  await refreshThreads()
  if (wasCurrent) {
    state.current = null
    if (state.threads.length) await openThread(state.threads[0].id)
    else renderChat()
  }
}

async function deleteConversations(ids) {
  const list = [...new Set(ids)]
  for (const id of list) {
    if (state.stream?.threadId === id) {
      state.stream.cancelled = true
      state.abort?.abort()
    }
  }
  const { deleted } = await api.deleteThreads(list)
  const wasCurrent = state.current && list.includes(state.current.id)
  for (const id of list) state.selected.delete(id)
  await refreshThreads()
  if (wasCurrent) {
    state.current = null
    if (state.threads.length) await openThread(state.threads[0].id)
    else renderChat()
  }
  return deleted
}

async function renameThreadDialog(id) {
  const target = state.threads.find((x) => x.id === id) ?? state.current
  const result = await openDialog({
    title: t('renameTitle'),
    fields: [{ name: 'title', label: t('titleLabel'), value: target.title }],
    confirmLabel: t('save'),
  })
  if (!result) return
  await renameConversation(id, result.values.title)
}

async function deleteThreadDialog(id) {
  const target = state.threads.find((x) => x.id === id) ?? state.current
  const result = await openDialog({
    title: t('deleteTitle'),
    body: t('deleteBody', { title: titleOf(target) }),
    confirmLabel: t('delete'),
    danger: true,
  })
  if (!result) return
  await deleteConversation(id)
  setStatus(t('deleted', { title: titleOf(target) }))
}

// ---- messages ----

function messageNode(message, number) {
  const label = message.role === 'user' ? t('roleUser') : t('roleAssistant')
  const item = element('li', { className: `msg ${message.role}` })
  item.setAttribute('aria-label', t('messageLabel', { role: label, number }))
  item.append(element('div', { className: 'role', textContent: label }), element('div', { className: 'body', textContent: message.content }))
  if (message.meta?.tokens !== undefined) item.append(element('div', { className: 'meta', textContent: metaText(message.meta) }))
  return item
}

function metaText(meta) {
  const line = t('metaLine', {
    temperature: meta.temperature,
    top_p: meta.top_p,
    tokens: meta.tokens,
    speed: Number(meta.speed ?? 0).toFixed(1),
  })
  const parts = [line]
  if (Number.isInteger(meta.seed)) parts.push(t('metaSeed', { seed: meta.seed }))
  if (meta.stopped) parts.push(t('metaStopped'))
  return parts.join(' · ')
}

function renderChat() {
  $('#title').textContent = state.current ? titleOf(state.current) : t('untitled')
  $('#rename-current').disabled = !state.current
  $('#export').disabled = !state.current
  const list = $('#messages')
  list.replaceChildren()
  const messages = state.current?.messages ?? []
  const streaming = state.stream && state.stream.threadId === state.current?.id
  if (!messages.length && !streaming) {
    list.append(element('li', { className: 'empty', textContent: t('emptyHint') }))
  } else {
    messages.forEach((message, index) => list.append(messageNode(message, index + 1)))
  }
  if (streaming) {
    const node = messageNode({ role: 'assistant', content: state.stream.text }, messages.length + 1)
    node.setAttribute('aria-busy', 'true')
    state.stream.body = node.querySelector('.body')
    list.append(node)
  } else if (state.stream) {
    state.stream.body = null
  }
  list.scrollTop = list.scrollHeight
}

// Rough token estimate, used only to keep the prompt inside the context window.
const estimate = (text) => [...text].reduce((sum, ch) => sum + (ch.charCodeAt(0) < 128 ? 0.3 : 1), 0)

// Keeps the start and the end of a text that is too long for the context window, measured in real tokens.
async function shorten(text, tokenBudget) {
  let keep = text.length
  let result = text
  for (let round = 0; round < 8; round++) {
    const tokens = await engine.countTokens(result)
    if (tokens <= tokenBudget) return result
    keep = Math.max(40, Math.floor(keep * (tokenBudget / tokens) * 0.9))
    const head = Math.ceil(keep * 0.6)
    result = `${text.slice(0, head)}\n…\n${text.slice(text.length - (keep - head))}`
  }
  return result
}

// Returns the messages that fit the context window, newest first kept. A single message that alone is too long is shortened.
async function buildPrompt(messages, maxTokens) {
  const { system } = state.settings
  const budget = model().contextLength - maxTokens - 64 - estimate(system)
  const picked = []
  let used = 0
  let shortened = false
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]
    used += estimate(message.content) + 8
    if (used > budget && picked.length) break
    let content = message.content
    if (!picked.length && used > budget) {
      content = await shorten(content, Math.max(64, Math.floor(budget) - 16))
      shortened = content !== message.content
    }
    picked.unshift({ role: message.role, content })
  }
  const prompt = system.trim() ? [{ role: 'system', content: system }, ...picked] : picked
  return { prompt, shortened }
}

function syncBusy() {
  const on = state.generating || state.busy > 0
  $('#send').hidden = state.generating
  $('#stop').hidden = !state.generating
  $('#input').disabled = state.generating
  $('#load-model').disabled = on || state.loadingModel
  for (const id of ['#import', '#templates', '#compare', '#benchmark']) $(id).disabled = state.generating
}

function setGenerating(on) {
  state.generating = on
  syncBusy()
}

// Long jobs started from a panel (comparison, benchmark) take the model for their whole run.
function claimModel() {
  if (state.generating || state.loadingModel || state.busy) throw new AppError('busy', t('busy'))
  state.busy += 1
  syncBusy()
  let released = false
  return () => {
    if (released) return
    released = true
    state.busy -= 1
    syncBusy()
  }
}

async function ensureModel(onProgress) {
  if (engine.modelId === model().id) return
  if (state.loadingModel) throw new AppError('busy', t('busy'))
  state.loadingModel = true
  $('#load-model').disabled = true
  setModelStatus(t('modelLoading', { done: 1, total: model().parts.length }))
  try {
    await engine.load(model(), ({ done, total, starting }) => {
      setModelStatus(starting ? t('modelStarting') : t('modelLoading', { done: done + 1, total }))
      onProgress?.({ done, total, starting })
    })
    setModelStatus(t('modelLoaded', { name: model().name }))
  } catch (error) {
    setModelStatus(t('modelError', { error: messageText(error) }))
    throw error
  } finally {
    state.loadingModel = false
    syncBusy()
    renderModelCard()
  }
}

async function loadModel(onProgress) {
  const started = performance.now()
  const already = engine.modelId === model().id
  await ensureModel(onProgress)
  return { modelId: model().id, name: model().name, loaded: true, alreadyLoaded: already, seconds: Number(((performance.now() - started) / 1000).toFixed(2)) }
}

// Sends a message and waits for the whole reply. Used by the Send button and by the assistant's send_message action.
async function sendMessage(text, { threadId, newThread = false, params: override = {} } = {}) {
  if (state.generating || state.loadingModel || state.busy) throw new AppError('busy', t('busy'))
  const prompt = String(text).trim()
  if (!prompt) throw new AppError('bad_args', 'the message is empty')
  setGenerating(true)
  // Ready before the model loads, so Stop (shown from the start) also works while it loads.
  state.abort = new AbortController()
  let id = null
  try {
    await flushParams()
    id = threadId ?? (newThread ? null : state.current?.id ?? null)
    if (id && state.current?.id !== id) await openThread(id)
    if (!id) id = (await createConversation()).id
    const before = await api.thread(id)
    const first = before.messages.length === 0
    const userMessage = await api.addMessage(id, { role: 'user', content: prompt })
    if (first && !before.title) await api.renameThread(id, prompt.replace(/\s+/g, ' ').slice(0, 40))
    await reloadCurrent(id)
    await refreshThreads()
    $('#input').value = ''

    await ensureModel()

    const params = {
      temperature: normalize('temperature', override.temperature ?? state.settings.temperature),
      top_p: normalize('top_p', override.top_p ?? state.settings.top_p),
      max_tokens: normalize('max_tokens', override.max_tokens ?? state.settings.max_tokens),
    }
    const thread = await api.thread(id)
    state.stream = { threadId: id, text: '', body: null, cancelled: false }
    const stream = state.stream
    renderChat()
    const { prompt: context, shortened } = await buildPrompt(thread.messages, params.max_tokens)
    setStatus(t(shortened ? 'generatingShortened' : 'generating'))
    const result = await engine.chat(context, params, (partial) => {
      stream.text = partial
      if (stream.body?.isConnected) {
        stream.body.textContent = partial
        const list = $('#messages')
        list.scrollTop = list.scrollHeight
      }
    }, state.abort.signal)
    const meta = { ...params, model: model().id, tokens: result.tokens, speed: Number(result.speed.toFixed(2)), stopped: result.stopped }
    let reply = null
    if (!stream.cancelled && (result.text || !result.stopped)) reply = await api.addMessage(id, { role: 'assistant', content: result.text, meta })
    state.stream = null
    await reloadCurrent(id)
    await refreshThreads()
    setStatus(
      stream.cancelled ? t('stopped') : result.stopped ? t('stopped') : t('generated', { tokens: result.tokens, speed: result.speed.toFixed(1) }) + (shortened ? ` ${t('shortenedNote')}` : ''),
    )
    return { threadId: id, messageId: reply?.id ?? null, userMessageId: userMessage.id, reply: result.text, tokens: result.tokens, tokensPerSecond: Number(result.speed.toFixed(2)), params, stopped: result.stopped }
  } catch (error) {
    state.stream = null
    if (id) await reloadCurrent(id).catch(() => {})
    setStatus(t('genError', { error: messageText(error) }))
    throw error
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
  card.replaceChildren(
    element('strong', { textContent: m.name }),
    element('span', { textContent: `${m.quantization} · ${t('modelSize', { size: Math.round(m.size / 1e6) })} · ${m.license}` }),
    element('span', { textContent: t('bundled') }),
  )
  $('#load-model').hidden = engine.modelId === m.id
  if (engine.modelId !== m.id && !state.loadingModel && !$('#model-status').textContent) setModelStatus(t('modelNotLoaded'))
}

function syncParams() {
  for (const key of Object.keys(PARAMS)) {
    $(`#${key}`).value = state.settings[key]
    $(`#${key}-range`).value = state.settings[key]
  }
  $('#system').value = state.settings.system
}

async function commitParam(key, raw, typing = false) {
  const value = normalize(key, raw)
  $(`#${key}-range`).value = value
  if (!typing) $(`#${key}`).value = value
  if (value === state.settings[key]) return
  state.settings[key] = value
  await api.saveSettings({ [key]: value })
  setStatus(t('paramApplied', { name: t(PARAMS[key].label), value }))
}

async function commitSystem(value) {
  if (value === state.settings.system) return
  state.settings.system = value.slice(0, 4000)
  await api.saveSettings({ system: state.settings.system })
  setStatus(t('systemApplied'))
}

// Applies what is in the fields right now, so a change made a moment ago is not lost when a message is sent.
async function flushParams() {
  for (const key of Object.keys(PARAMS)) await commitParam(key, $(`#${key}`).value)
  await commitSystem($('#system').value)
}

// The assistant's set_parameters: applies the values, shows them in the fields and says what was applied.
async function setParameters(patch) {
  const applied = {}
  for (const key of Object.keys(PARAMS)) {
    if (patch[key] === undefined) continue
    await commitParam(key, patch[key])
    applied[key] = state.settings[key]
  }
  if (typeof patch.system === 'string') {
    await commitSystem(patch.system)
    $('#system').value = state.settings.system
    applied.system = state.settings.system
  }
  syncParams()
  return applied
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
    // The runtime sends no change event when a typed field is left, so leaving it also shows the value that was kept.
    number.addEventListener('blur', () => safely(() => commitParam(key, number.value)))
  }
  const saveSystem = () => safely(() => commitSystem($('#system').value))
  $('#system').addEventListener('input', debounced(saveSystem, 800))
  $('#system').addEventListener('change', saveSystem)
  $('#system').addEventListener('blur', saveSystem)
}

// ---- export ----

const labels = () => ({ user: t('roleUser'), assistant: t('roleAssistant'), meta: metaText })

// Writes Documents/Jan/<title>-<id>.md and .json; the JSON file keeps the reply statistics and is what Import reads back losslessly.
async function exportConversation(id) {
  const thread = state.current?.id === id ? state.current : await api.thread(id)
  if (!thread.messages.length) throw new AppError('empty', t('nothingToExport'))
  const stem = `Jan/${fileStem(thread, titleOf(thread))}`
  try {
    await fs.writeFile('documents', `${stem}.md`, toMarkdown(thread, titleOf(thread), labels()), { mkdirs: true })
    await fs.writeFile('documents', `${stem}.json`, toJson(thread, titleOf(thread)), { mkdirs: true })
  } catch (error) {
    throw new AppError('export_failed', t('exportFailed', { error: messageText(error) }))
  }
  $('#export-note').textContent = t('lastExport', { path: `${stem}.md` })
  return { markdown: `${stem}.md`, json: `${stem}.json` }
}

async function exportCurrent() {
  const thread = state.current
  if (!thread?.messages.length) return setStatus(t('nothingToExport'))
  try {
    const paths = await exportConversation(thread.id)
    setStatus(t('exported', { path: paths.markdown }))
  } catch (error) {
    setStatus(messageText(error))
  }
}

async function exportMany(ids) {
  const paths = []
  for (const id of ids) {
    const thread = await api.thread(id)
    if (!thread.messages.length) continue
    paths.push((await exportConversation(id)).markdown)
  }
  return paths
}

async function exportSelected() {
  const ids = [...state.selected]
  try {
    const paths = await exportMany(ids)
    if (paths.length) $('#export-note').textContent = t('lastExport', { path: 'Jan/' })
    setStatus(paths.length ? t('exportedMany', { count: paths.length, folder: 'Jan/' }) : t('nothingToExport'))
  } catch (error) {
    setStatus(messageText(error))
  }
}

async function deleteSelected() {
  const ids = [...state.selected]
  if (!ids.length) return
  const result = await openDialog({
    title: t('deleteManyTitle', { count: ids.length }),
    body: t('deleteManyBody', { count: ids.length }),
    confirmLabel: t('delete'),
    danger: true,
  })
  if (!result) return
  const deleted = await deleteConversations(ids)
  setStatus(t('deletedMany', { count: deleted }))
}

function setSelecting(on) {
  state.selecting = on
  if (!on) state.selected.clear()
  renderThreads()
}

// ---- features with their own panels, and the assistant's actions ----

const app = {
  state,
  api,
  engine,
  fs,
  PARAMS,
  locale,
  AppError,
  model,
  titleOf,
  setStatus,
  messageText,
  safely,
  openThread,
  reloadCurrent,
  refreshThreads,
  createConversation,
  renameConversation,
  deleteConversation,
  deleteConversations,
  ensureModel,
  loadModel,
  claimModel,
  sendMessage,
  setParameters,
  normalize,
  exportConversation,
  exportMany,
  buildPrompt,
  insertIntoComposer(text) {
    $('#input').value = text
    $('#input').focus()
  },
  roleLabels: () => ({ user: everyLocale('roleUser'), assistant: everyLocale('roleAssistant') }),
}
const features = createFeatures(app)

// ---- start ----

function bindEvents() {
  $('#new-thread').addEventListener('click', () => safely(async () => (await createConversation(), $('#input').focus(), setStatus(''))))
  $('#rename-current').addEventListener('click', () => state.current && safely(() => renameThreadDialog(state.current.id)))
  $('#export').addEventListener('click', exportCurrent)
  $('#load-model').addEventListener('click', () => loadModel().catch(() => {}))
  $('#stop').addEventListener('click', () => state.abort?.abort())
  $('#select-mode').addEventListener('click', () => setSelecting(!state.selecting))
  $('#select-all').addEventListener('click', () => {
    for (const thread of state.threads) state.selected.add(thread.id)
    renderThreads()
  })
  $('#delete-selected').addEventListener('click', () => safely(deleteSelected))
  $('#export-selected').addEventListener('click', () => safely(exportSelected))
  $('#import').addEventListener('click', () => safely(features.openImport))
  $('#templates').addEventListener('click', () => safely(features.openTemplates))
  $('#compare').addEventListener('click', () => safely(features.openCompare))
  $('#benchmark').addEventListener('click', () => safely(features.openBenchmark))
  $('#composer').addEventListener('submit', (event) => {
    event.preventDefault()
    const text = $('#input').value.trim()
    if (text) sendMessage(text).catch(() => {})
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
    setStatus(t('backendError', { error: messageText(error) }))
  }
  registerActions(app, features)
}

start()
