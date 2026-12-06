// Answers the actions declared in acde.config.jsonc (list in action-defs.js) for the assistant (总管).
// Every handler calls the same functions as the buttons do, so what the assistant does is also visible in the window.
import { ACTIONS } from './action-defs.js'
import { fieldsOf } from './templates.js'

const typeOf = (value) => (Array.isArray(value) ? 'array' : value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value)
const matches = (value, type) => {
  const actual = typeOf(value)
  return actual === type || (type === 'number' && actual === 'integer')
}

const numeric = (types) => types?.some((type) => type === 'number' || type === 'integer')

// Turns numeric strings into numbers wherever the schema allows a number ("0.3" -> 0.3), as the declared schemas permit both.
export function coerce(schema, value) {
  if (typeof value === 'string' && value.trim() !== '' && numeric([].concat(schema.type ?? []))) {
    const number = Number(value)
    return Number.isFinite(number) ? number : value
  }
  if (Array.isArray(value) && schema.items) return value.map((item) => coerce(schema.items, item))
  if (value && typeof value === 'object' && !Array.isArray(value) && schema.properties) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, Object.hasOwn(schema.properties, key) ? coerce(schema.properties[key], item) : item]))
  }
  return value
}

// Arguments are untrusted input: checks types, required fields, unknown fields, lengths and enums.
// Numbers outside a range are not refused here; the handlers clamp them, as the parameter fields do.
export function validate(schema, value, path = 'arguments') {
  const types = schema.type === undefined ? null : [].concat(schema.type)
  // A string where a number belongs: coerce() could not turn it into one.
  if (typeof value === 'string' && numeric(types)) return `${path} must be a number`
  if (types && !types.some((type) => matches(value, type))) return `${path} must be ${types.join(' or ')}`
  if (schema.enum && !schema.enum.includes(value)) return `${path} must be one of ${schema.enum.join(', ')}`
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.trim().length < schema.minLength) return `${path} is too short`
    if (schema.maxLength !== undefined && value.length > schema.maxLength) return `${path} is too long (at most ${schema.maxLength} characters)`
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) return `${path} needs at least ${schema.minItems} items`
    if (schema.maxItems !== undefined && value.length > schema.maxItems) return `${path} has too many items (at most ${schema.maxItems})`
    if (schema.items) {
      for (const [index, item] of value.entries()) {
        const problem = validate(schema.items, item, `${path}[${index}]`)
        if (problem) return problem
      }
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value) && (schema.properties || schema.additionalProperties !== undefined)) {
    for (const key of schema.required ?? []) if (value[key] === undefined) return `${path}.${key} is required`
    for (const [key, item] of Object.entries(value)) {
      const sub = schema.properties && Object.hasOwn(schema.properties, key) ? schema.properties[key] : undefined
      if (sub) {
        if (item === undefined) continue
        const problem = validate(sub, item, `${path}.${key}`)
        if (problem) return problem
      } else if (schema.additionalProperties === false) return `${path}.${key} is not a known argument`
      else if (typeof schema.additionalProperties === 'object') {
        const problem = validate(schema.additionalProperties, item, `${path}.${key}`)
        if (problem) return problem
      }
    }
  }
  return null
}

const failure = (code, message) => ({ error: { code, message } })

function describe(error) {
  const message = error?.message ?? String(error)
  if (error?.code) return failure(error.code, message)
  if (/not found/i.test(message)) return failure('not_found', message)
  if (error?.status === 404) return failure('not_found', 'not found: there is no such conversation or template')
  return failure('failed', message)
}

export function registerActions(app, features) {
  const { state, api, engine } = app

  const settingsOf = () => ({
    temperature: state.settings.temperature,
    top_p: state.settings.top_p,
    max_tokens: state.settings.max_tokens,
    system: state.settings.system,
  })

  const handlers = {
    get_status: async () => ({
      modelId: app.model().id,
      modelLoaded: engine.modelId === app.model().id,
      generating: state.generating || state.busy > 0,
      currentThreadId: state.current?.id ?? null,
      conversations: (await api.threads()).threads.length,
      settings: settingsOf(),
    }),
    list_models: async () => ({
      models: (await api.models()).models.map((m) => ({
        id: m.id,
        name: m.name,
        quantization: m.quantization,
        sizeMB: Math.round(m.size / 1e6),
        license: m.license,
        bundled: true,
        loaded: engine.modelId === m.id,
      })),
    }),
    load_model: async (args, call) =>
      app.loadModel(({ done, total, starting }) => call.progress(starting ? 95 : Math.round((done / total) * 90), starting ? 'starting the engine' : `part ${done + 1} of ${total}`)),
    send_message: async (args, call) => {
      const onAbort = () => state.abort?.abort()
      call.signal.addEventListener('abort', onAbort)
      try {
        const { text, threadId, newThread, ...params } = args
        return await app.sendMessage(text, { threadId, newThread, params })
      } finally {
        call.signal.removeEventListener('abort', onAbort)
      }
    },
    list_conversations: async ({ query }) => ({
      conversations: (await api.threads(query ?? '')).threads.map((x) => ({ id: x.id, title: app.titleOf(x), messageCount: x.count, updatedAt: x.updatedAt })),
    }),
    get_conversation: async ({ threadId, lastN }) => {
      const thread = await api.thread(threadId)
      const messages = (lastN ? thread.messages.slice(-lastN) : thread.messages).map(({ id, role, content, meta }) => ({ id, role, content, meta }))
      return { threadId, title: app.titleOf(thread), messages }
    },
    create_conversation: async ({ title }) => {
      const thread = await app.createConversation(title ?? '')
      return { threadId: thread.id, title: app.titleOf(thread) }
    },
    rename_conversation: async ({ threadId, title }) => {
      const saved = await app.renameConversation(threadId, title)
      return { threadId, title: saved }
    },
    delete_conversation: async ({ threadId }) => {
      await app.deleteConversation(threadId)
      return { deleted: 1 }
    },
    delete_conversations: async ({ threadIds }) => ({ deleted: await app.deleteConversations(threadIds) }),
    get_parameters: async () => settingsOf(),
    set_parameters: async (args) => {
      await app.setParameters(args)
      return settingsOf()
    },
    export_conversation: async ({ threadId }) => app.exportConversation(threadId),
    import_conversation: async ({ path, content, filename }) => {
      if (path) return features.importFile(path)
      if (content) return features.importText(content, filename ?? 'conversation.json')
      throw Object.assign(new Error('give path or content'), { code: 'bad_args' })
    },
    list_templates: async () => ({ templates: (await features.loadTemplates()).map((x) => ({ ...x, fields: fieldsOf(x.text) })) }),
    use_template: async ({ templateId, name, values = {}, send = false }) => {
      const list = await features.loadTemplates()
      const template = list.find((x) => x.id === templateId) ?? list.find((x) => name && x.name.toLowerCase() === name.toLowerCase())
      if (!template) throw Object.assign(new Error('template not found'), { code: 'not_found' })
      const missing = fieldsOf(template.text).filter((field) => !Object.hasOwn(values, field))
      if (missing.length) throw Object.assign(new Error(`values are missing for: ${missing.join(', ')}`), { code: 'bad_args' })
      const result = await features.useTemplate(template, values, send)
      return { text: result.text, ...(send ? { reply: result.reply, threadId: result.threadId } : {}) }
    },
    save_template: async ({ name, text }) => {
      const saved = await features.saveTemplate(name, text)
      return { id: saved.id, name: saved.name }
    },
    compare_parameters: async ({ prompt, a, b, seed, maxTokens }, call) => {
      const result = await features.runCompare({ prompt, a, b, seed: seed ?? 42, maxTokens: maxTokens ?? 128, signal: call.signal })
      const trim = ({ params, text, tokens, tokensPerSecond }) => ({ params, text, tokens, tokensPerSecond })
      return { seed: result.seed, a: trim(result.a), b: result.b ? trim(result.b) : null }
    },
    run_speed_benchmark: async () => ({ result: await features.runBenchmark(), history: await features.benchmarkHistory() }),
  }

  import('acde:actions')
    .then(({ actions }) => {
      for (const def of ACTIONS) {
        actions.handle(def.name, async (args, call) => {
          args = coerce(def.inputSchema, args ?? {})
          const problem = validate(def.inputSchema, args)
          if (problem) return failure('bad_args', problem)
          if (!state.settings) return failure('not_ready', 'the app is still starting')
          try {
            return { ok: true, output: await handlers[def.name](args ?? {}, call) }
          } catch (error) {
            return describe(error)
          }
        })
      }
    })
    .catch(() => {})

  // For development: the same handlers can be tried from the console or `acdev eval` (window.__jan.run(name, args)).
  window.__jan = { run: (name, args = {}) => handlers[name](args, { signal: new AbortController().signal, progress() {} }), actions: ACTIONS.map((x) => x.name) }
}
