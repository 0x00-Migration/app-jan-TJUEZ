// Features Jan does not have: importing conversations, prompt templates, comparing two parameter sets, a speed benchmark.
// Each has a core function (used by the buttons and by the assistant's actions) and a panel.
import { element, openDialog, showPanel } from './dialogs.js'
import { t } from './i18n.js'
import { fieldsOf, fillTemplate } from './templates.js'
import { parseConversation } from './transfer.js'

const FOLDER = 'Jan'
const BENCHMARK_PROMPT =
  'Write a short paragraph about why the sky is blue, then list three everyday examples of light scattering.'

export function createFeatures(app) {
  const { api, engine, state, fs } = app

  const button = (text, onClick, props = {}) => {
    const node = element('button', { type: 'button', textContent: text, ...props })
    node.addEventListener('click', onClick)
    return node
  }

  // ---- import a conversation ----

  async function importText(text, filename) {
    let parsed
    try {
      parsed = parseConversation(text, filename, app.roleLabels())
    } catch (error) {
      throw new app.AppError('bad_file', t('importFailed', { name: filename || '', error: app.messageText(error) }))
    }
    const thread = await api.importThread(parsed.title, parsed.messages)
    state.query = ''
    document.querySelector('#search').value = ''
    await app.refreshThreads()
    await app.openThread(thread.id)
    app.setStatus(t('imported', { title: app.titleOf(thread), count: parsed.messages.length }))
    return { threadId: thread.id, title: app.titleOf(thread), messageCount: parsed.messages.length }
  }

  // path is relative to the Documents folder, for example Jan/chat.json.
  async function importFile(path) {
    let text
    try {
      text = (await fs.readText('documents', path)).text
    } catch (error) {
      throw new app.AppError('file_error', t('importFailed', { name: path, error: app.messageText(error) }))
    }
    return importText(text, path.split('/').pop())
  }

  async function listImportable() {
    try {
      const { entries } = await fs.list('documents', FOLDER)
      return entries
        .filter((entry) => entry.kind !== 'directory' && entry.kind !== 'dir' && /\.(md|markdown|json|txt)$/i.test(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) => a.localeCompare(b))
    } catch {
      return []
    }
  }

  async function openImport() {
    const names = await listImportable()
    await showPanel({
      title: t('importTitle'),
      build(root, close, helpers) {
        root.append(element('p', { textContent: t('importHint', { folder: `${FOLDER}/` }) }))
        const list = element('ul', { className: 'plain-list' })
        list.setAttribute('aria-label', t('importFiles', { folder: `${FOLDER}/` }))
        if (!names.length) list.append(element('li', { className: 'hint', textContent: t('importNone', { folder: `${FOLDER}/` }) }))
        for (const name of names) {
          const row = element('li', { className: 'row-line' }, element('span', { textContent: name }))
          row.append(
            button(t('importFile', { name }), async () => {
              helpers.setStatus('')
              try {
                const result = await importFile(`${FOLDER}/${name}`)
                close(result)
              } catch (error) {
                helpers.setStatus(app.messageText(error))
              }
            }),
          )
          list.append(row)
        }
        root.append(list)
        const picker = element('input', { type: 'file', accept: '.md,.markdown,.json,.txt', hidden: true })
        picker.setAttribute('aria-label', t('chooseFile'))
        picker.addEventListener('change', async () => {
          const file = picker.files?.[0]
          if (!file) return
          try {
            close(await importText(await file.text(), file.name))
          } catch (error) {
            helpers.setStatus(app.messageText(error))
          }
        })
        root.append(picker, button(t('chooseFile'), () => picker.click()))
      },
    })
  }

  // ---- prompt templates ----

  async function loadTemplates() {
    return (await api.templates(app.locale)).templates
  }

  async function editTemplate(template) {
    const result = await openDialog({
      title: template ? t('editTemplate') : t('newTemplate'),
      fields: [
        { name: 'name', label: t('templateName'), value: template?.name ?? '' },
        { name: 'text', label: t('templateText'), value: template?.text ?? '', multiline: true, rows: 5, hint: t('templateHint') },
      ],
      confirmLabel: t('save'),
    })
    if (!result) return null
    const data = { name: result.values.name, text: result.values.text }
    return template ? api.updateTemplate(template.id, data) : api.createTemplate({ ...data, lang: app.locale })
  }

  // Asks for the fields of a template; resolves the filled text and whether to send it.
  async function fillDialog(template) {
    const names = fieldsOf(template.text)
    const result = await openDialog({
      title: t('useTemplateTitle', { name: template.name }),
      fields: names.map((name) => ({ name, label: name, value: '', multiline: name.length > 0 && /text|原文|内容/i.test(name), rows: 3 })),
      confirmLabel: t('insert'),
      secondary: { id: 'send', label: t('send') },
      preview: { label: t('preview'), render: (values) => fillTemplate(template.text, values) },
    })
    if (!result) return null
    return { text: fillTemplate(template.text, result.values), send: result.action === 'send' }
  }

  async function useTemplate(template, values = {}, send = false) {
    const text = fillTemplate(template.text, values)
    if (send) {
      const result = await app.sendMessage(text)
      return { text, ...result }
    }
    app.insertIntoComposer(text)
    app.setStatus(t('templateInserted', { name: template.name }))
    return { text }
  }

  async function openTemplates() {
    for (;;) {
      const templates = await loadTemplates()
      const choice = await showPanel({
        title: t('templatesTitle'),
        build(root, close) {
          root.append(element('p', { className: 'hint', textContent: t('templatesHint') }))
          const list = element('ul', { className: 'plain-list' })
          list.setAttribute('aria-label', t('templatesTitle'))
          if (!templates.length) list.append(element('li', { className: 'hint', textContent: t('templatesNone') }))
          for (const template of templates) {
            const row = element('li', { className: 'row-line' })
            const label = element('span', {}, element('strong', { textContent: template.name }))
            label.append(element('span', { className: 'hint block', textContent: template.text.replace(/\s+/g, ' ').slice(0, 70) }))
            row.append(
              label,
              button(t('useTemplate', { name: template.name }), () => close({ type: 'use', template })),
              button(t('editTemplateNamed', { name: template.name }), () => close({ type: 'edit', template })),
              button(t('deleteTemplateNamed', { name: template.name }), () => close({ type: 'delete', template })),
            )
            list.append(row)
          }
          root.append(list, button(t('newTemplate'), () => close({ type: 'new' }), { className: 'primary' }))
        },
      })
      if (!choice) return
      if (choice.type === 'new') await editTemplate(null)
      else if (choice.type === 'edit') await editTemplate(choice.template)
      else if (choice.type === 'delete') {
        const ok = await openDialog({
          title: t('deleteTemplateTitle'),
          body: t('deleteTemplateBody', { name: choice.template.name }),
          confirmLabel: t('delete'),
          danger: true,
        })
        if (ok) await api.deleteTemplate(choice.template.id)
      } else if (choice.type === 'use') {
        const filled = await fillDialog(choice.template)
        if (!filled) continue
        app.insertIntoComposer(filled.text)
        app.setStatus(t('templateInserted', { name: choice.template.name }))
        if (filled.send) await app.sendMessage(filled.text).catch(() => {})
        return
      }
    }
  }

  // ---- compare two parameter sets ----

  // Runs the same prompt twice with the same seed and two parameter sets, one after the other.
  // onUpdate(side, partialText) is called while a reply streams.
  async function runCompare({ prompt, a, b, seed, maxTokens = 128, onUpdate = () => {}, signal }) {
    const release = app.claimModel()
    try {
      const text = String(prompt ?? '').trim()
      if (!text) throw new app.AppError('bad_args', 'the prompt is empty')
      await app.ensureModel()
      const seedValue = Number.isInteger(seed) ? seed : Math.floor(Math.random() * 1_000_000)
      const results = {}
      for (const [side, set] of [['a', a], ['b', b]]) {
        const params = {
          temperature: app.normalize('temperature', set?.temperature ?? state.settings.temperature),
          top_p: app.normalize('top_p', set?.top_p ?? state.settings.top_p),
          max_tokens: app.normalize('max_tokens', maxTokens),
          seed: seedValue,
        }
        const system = state.settings.system.trim() ? [{ role: 'system', content: state.settings.system }] : []
        const messages = [...system, { role: 'user', content: text }]
        const result = await engine.chat(messages, params, (partial) => onUpdate(side, partial), signal)
        results[side] = { params, text: result.text, tokens: result.tokens, tokensPerSecond: Number(result.speed.toFixed(2)), stopped: result.stopped }
        if (signal?.aborted) break
      }
      return { prompt: text, seed: seedValue, ...results }
    } finally {
      release()
    }
  }

  // Appends the prompt and one of the compared replies to the open conversation (a new one if none is open).
  async function keepComparison(result, side) {
    const kept = result[side]
    if (!kept?.text) throw new app.AppError('bad_args', 'there is no reply to keep')
    let id = state.current?.id
    if (!id) id = (await app.createConversation()).id
    const thread = await api.thread(id)
    await api.addMessage(id, { role: 'user', content: result.prompt })
    if (!thread.title && !thread.messages.length) await api.renameThread(id, result.prompt.replace(/\s+/g, ' ').slice(0, 40))
    const meta = { ...kept.params, model: app.model().id, tokens: kept.tokens, speed: kept.tokensPerSecond, stopped: kept.stopped }
    await api.addMessage(id, { role: 'assistant', content: kept.text, meta })
    await app.openThread(id)
    await app.refreshThreads()
    return { threadId: id }
  }

  async function openCompare() {
    await showPanel({
      title: t('compareTitle'),
      className: 'wide',
      build(root, close, helpers) {
        const field = (id, label, value, extra = {}) => {
          const input = element('input', { id: `cmp-${id}`, type: 'text', value: String(value), inputMode: 'decimal', ...extra })
          return element('div', { className: 'field' }, element('label', { htmlFor: `cmp-${id}`, textContent: label }), input)
        }
        root.append(element('p', { className: 'hint', textContent: t('compareHint') }))
        const promptLabel = element('label', { htmlFor: 'cmp-prompt', textContent: t('comparePrompt') })
        const prompt = element('textarea', { id: 'cmp-prompt', rows: 2 })
        const setA = element('fieldset', { className: 'set' }, element('legend', { textContent: t('compareSetA') }), field('a-temp', t('temperature'), 0.2), field('a-top', t('topP'), 0.9))
        const setB = element('fieldset', { className: 'set' }, element('legend', { textContent: t('compareSetB') }), field('b-temp', t('temperature'), 1.2), field('b-top', t('topP'), 0.9))
        const shared = element('div', { className: 'sets' }, setA, setB)
        const seedField = field('seed', t('compareSeed'), 42)
        const lengthField = field('max', t('maxTokens'), 128)
        const run = button(t('compareRun'), () => start(), { className: 'primary' })
        const stop = button(t('stop'), () => controller?.abort(), { hidden: true })
        const controls = element('div', { className: 'row-line' }, seedField, lengthField, run, stop)
        const columns = element('div', { className: 'columns' })
        const outputs = {}
        for (const side of ['a', 'b']) {
          const body = element('div', { className: 'body' })
          const stats = element('div', { className: 'meta' })
          const section = element('section', { className: 'column' }, element('h3', { textContent: t(side === 'a' ? 'compareReplyA' : 'compareReplyB') }), body, stats)
          section.setAttribute('role', 'region')
          section.setAttribute('aria-label', t(side === 'a' ? 'compareReplyA' : 'compareReplyB'))
          const keep = button(t(side === 'a' ? 'compareKeepA' : 'compareKeepB'), () => keepSide(side), { hidden: true })
          section.append(keep)
          outputs[side] = { body, stats, keep, section }
          columns.append(section)
        }
        root.append(promptLabel, prompt, shared, controls, columns)

        let controller = null
        let result = null
        const labelOf = (side) => (side === 'a' ? t('compareReplyA') : t('compareReplyB'))
        async function keepSide(side) {
          try {
            await keepComparison(result, side)
            close(side)
            app.setStatus(t('compareKept', { side: side.toUpperCase() }))
          } catch (error) {
            helpers.setStatus(app.messageText(error))
          }
        }
        async function start() {
          controller = new AbortController()
          run.disabled = true
          stop.hidden = false
          result = null
          for (const side of ['a', 'b']) {
            outputs[side].body.textContent = ''
            outputs[side].stats.textContent = ''
            outputs[side].keep.hidden = true
            outputs[side].section.setAttribute('aria-label', labelOf(side))
            outputs[side].section.setAttribute('aria-busy', 'false')
          }
          const number = (id) => Number(document.querySelector(`#cmp-${id}`).value)
          let current = 'a'
          helpers.setStatus(t('compareRunning', { side: 'A' }))
          try {
            result = await runCompare({
              prompt: prompt.value,
              a: { temperature: number('a-temp'), top_p: number('a-top') },
              b: { temperature: number('b-temp'), top_p: number('b-top') },
              seed: Number.isInteger(number('seed')) ? number('seed') : undefined,
              maxTokens: number('max'),
              signal: controller.signal,
              onUpdate: (side, partial) => {
                if (side !== current) {
                  current = side
                  helpers.setStatus(t('compareRunning', { side: side.toUpperCase() }))
                }
                outputs[side].body.textContent = partial
              },
            })
            for (const side of ['a', 'b']) {
              const r = result[side]
              if (!r) continue
              const description = t('compareReplyDetail', { side: side.toUpperCase(), temperature: r.params.temperature, top_p: r.params.top_p })
              outputs[side].section.setAttribute('aria-label', description)
              outputs[side].stats.textContent = t('compareStats', { seed: result.seed, tokens: r.tokens, speed: r.tokensPerSecond.toFixed(1) })
              outputs[side].keep.hidden = !r.text
              outputs[side].body.textContent = r.text
            }
            helpers.setStatus(controller.signal.aborted ? t('stopped') : t('compareDone'))
          } catch (error) {
            helpers.setStatus(app.messageText(error))
          } finally {
            run.disabled = false
            stop.hidden = true
            controller = null
          }
        }
        helpers.onClose(() => controller?.abort())
      },
    })
  }

  // ---- speed benchmark ----

  const median = (values) => {
    const sorted = [...values].sort((x, y) => x - y)
    return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
  }

  async function runBenchmark(onStatus = () => {}) {
    const release = app.claimModel()
    try {
      onStatus(t('benchmarkLoading'))
      await app.ensureModel()
      onStatus(t('benchmarkRunning'))
      const messages = [{ role: 'user', content: BENCHMARK_PROMPT }]
      const promptTokens = await engine.countTokens(BENCHMARK_PROMPT)
      // The same fixed prompt, greedy sampling and a fixed length, so runs on different machines can be compared.
      const params = { temperature: 0, top_p: 1, max_tokens: 96, seed: 1 }
      const result = await engine.chat(messages, params, () => {}, undefined)
      const entry = {
        model: app.model().name,
        firstTokenMs: Math.round(result.firstTokenMs),
        promptTokens,
        generationSpeed: Number(result.speed.toFixed(2)),
        tokens: result.tokens,
        contextLength: app.model().contextLength,
        cores: navigator.hardwareConcurrency ?? 0,
        memoryGb: navigator.deviceMemory ?? 0,
        cpu: navigator.platform ?? '',
      }
      return await api.addBenchmark(entry)
    } finally {
      release()
    }
  }

  async function benchmarkHistory() {
    return (await api.benchmarks()).benchmarks
  }

  async function openBenchmark() {
    await showPanel({
      title: t('benchmarkTitle'),
      className: 'wide',
      build(root, close, helpers) {
        root.append(element('p', { className: 'hint', textContent: t('benchmarkHint') }))
        const run = button(t('benchmarkRun'), () => start(), { className: 'primary' })
        const clear = button(t('benchmarkClear'), async () => {
          await api.clearBenchmarks()
          await render()
          helpers.setStatus(t('benchmarkCleared'))
        })
        const summary = element('p', { className: 'summary' })
        summary.setAttribute('role', 'status')
        const table = element('table', { className: 'table' })
        root.append(element('div', { className: 'row-line' }, run, clear), summary, table)

        async function render() {
          const rows = await benchmarkHistory()
          table.replaceChildren(element('caption', { textContent: t('benchmarkCaption') }))
          const head = element('tr')
          for (const key of ['benchTime', 'benchFirst', 'benchGen', 'benchTokens', 'benchSystem']) head.append(element('th', { scope: 'col', textContent: t(key) }))
          table.append(element('thead', {}, head))
          const body = element('tbody')
          for (const row of [...rows].reverse().slice(0, 10)) {
            const tr = element('tr')
            const cells = [
              new Date(row.at).toLocaleTimeString(),
              `${row.firstTokenMs}`,
              `${Number(row.generationSpeed).toFixed(1)}`,
              `${row.tokens}`,
              `${row.cores || '?'}`,
            ]
            for (const cell of cells) tr.append(element('td', { textContent: cell }))
            body.append(tr)
          }
          if (!rows.length) body.append(element('tr', {}, element('td', { colSpan: 5, textContent: t('benchmarkNone') })))
          table.append(body)
          clear.disabled = !rows.length
          if (rows.length) {
            const speeds = rows.map((r) => Number(r.generationSpeed))
            const typical = median(speeds)
            summary.textContent = t('benchmarkSummary', {
              runs: rows.length,
              best: Math.max(...speeds).toFixed(1),
              median: typical.toFixed(1),
              seconds: typical > 0 ? Math.round(500 / typical) : 0,
            })
          } else summary.textContent = ''
        }
        async function start() {
          run.disabled = true
          helpers.setStatus('')
          try {
            const entry = await runBenchmark(helpers.setStatus)
            helpers.setStatus(t('benchmarkDone', { speed: Number(entry.generationSpeed).toFixed(1), first: entry.firstTokenMs }))
            await render()
          } catch (error) {
            helpers.setStatus(app.messageText(error))
          } finally {
            run.disabled = false
          }
        }
        render().catch((error) => helpers.setStatus(app.messageText(error)))
      },
    })
  }

  return {
    openImport,
    importFile,
    importText,
    listImportable,
    openTemplates,
    loadTemplates,
    useTemplate,
    saveTemplate: (name, text) => api.createTemplate({ name, text, lang: app.locale }),
    openCompare,
    runCompare,
    keepComparison,
    openBenchmark,
    runBenchmark,
    benchmarkHistory,
  }
}
