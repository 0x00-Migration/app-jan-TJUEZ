// Same-origin calls to the app backend (server.ts).
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// The backend starts when the first window opens, so the first reads can arrive before it is up.
// Reads are retried (for up to about 15 s) when the request fails, returns a 5xx or an empty body; writes are never retried.
async function call(method, path, body) {
  const attempts = method === 'GET' ? 30 : 1
  let failure
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await sleep(500)
    let response
    try {
      response = await fetch(path, {
        method,
        headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (error) {
      failure = error
      continue
    }
    const data = await response.json().catch(() => null)
    if (response.ok && data !== null) return data
    failure = Object.assign(new Error(data?.error ?? `HTTP ${response.status}`), { status: response.status })
    if (response.status < 500 && response.status !== 200) throw failure
  }
  throw failure
}

export const api = {
  models: () => call('GET', '/api/models'),
  settings: () => call('GET', '/api/settings'),
  saveSettings: (patch) => call('PUT', '/api/settings', patch),
  threads: (q = '') => call('GET', `/api/threads${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  createThread: (title = '') => call('POST', '/api/threads', { title }),
  thread: (id) => call('GET', `/api/threads/${id}`),
  renameThread: (id, title) => call('PATCH', `/api/threads/${id}`, { title }),
  deleteThread: (id) => call('DELETE', `/api/threads/${id}`),
  addMessage: (id, message) => call('POST', `/api/threads/${id}/messages`, message),
  importThread: (title, messages) => call('POST', '/api/threads/import', { title, messages }),
  deleteThreads: (ids) => call('POST', '/api/threads/bulk-delete', { ids }),
  templates: (lang) => call('GET', `/api/templates?lang=${encodeURIComponent(lang)}`),
  createTemplate: (template) => call('POST', '/api/templates', template),
  updateTemplate: (id, template) => call('PATCH', `/api/templates/${id}`, template),
  deleteTemplate: (id) => call('DELETE', `/api/templates/${id}`),
  benchmarks: () => call('GET', '/api/benchmarks'),
  addBenchmark: (entry) => call('POST', '/api/benchmarks', entry),
  clearBenchmarks: () => call('DELETE', '/api/benchmarks'),
}
