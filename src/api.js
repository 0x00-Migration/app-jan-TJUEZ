// Same-origin calls to the app backend (server.ts).
async function call(method, path, body) {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`)
  return data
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
}
