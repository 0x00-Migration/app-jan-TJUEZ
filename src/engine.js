// Runs the bundled GGUF model with llama.cpp compiled to WebAssembly (wllama), inside the page.
import { Wllama } from './vendor/wllama/index.js'

const quiet = { debug() {}, log() {}, warn() {}, error() {} }

export class Engine {
  #wllama = null
  #modelId = null
  #loading = null

  get modelId() {
    return this.#modelId
  }

  get ready() {
    return this.#modelId !== null
  }

  // Fetches the model chunks, joins them and hands the result to llama.cpp.
  load(model, onProgress = () => {}) {
    if (this.#modelId === model.id) return Promise.resolve()
    if (this.#loading) return this.#loading
    this.#loading = this.#load(model, onProgress).finally(() => {
      this.#loading = null
    })
    return this.#loading
  }

  async #load(model, onProgress) {
    await this.unload()
    let parts = []
    for (let i = 0; i < model.parts.length; i++) {
      onProgress({ done: i, total: model.parts.length })
      const response = await fetch(model.parts[i])
      if (!response.ok) throw new Error(`${model.parts[i]}: HTTP ${response.status}`)
      parts.push(await response.blob())
    }
    onProgress({ done: model.parts.length, total: model.parts.length, starting: true })
    const blob = new Blob(parts)
    parts = []
    if (blob.size !== model.size) throw new Error(`model file is ${blob.size} bytes, expected ${model.size}`)
    const wllama = new Wllama({ default: '/wasm/wllama.wasm' }, { logger: quiet })
    try {
      await wllama.loadModel([blob], { n_ctx: model.contextLength })
    } catch (error) {
      await wllama.exit().catch(() => {})
      throw error
    }
    this.#wllama = wllama
    this.#modelId = model.id
  }

  async unload() {
    const wllama = this.#wllama
    this.#wllama = null
    this.#modelId = null
    if (wllama) await wllama.exit().catch(() => {})
  }

  // Streams a reply. Resolves with the text so far when the model finishes or the signal aborts.
  async chat(messages, params, onText, signal) {
    if (!this.#wllama) throw new Error('no model loaded')
    const started = performance.now()
    let firstAt = 0
    let tokens = 0
    let text = ''
    let stopped = false
    try {
      const stream = await this.#wllama.createChatCompletion({
        messages,
        temperature: params.temperature,
        top_p: params.top_p,
        max_tokens: params.max_tokens,
        // A seed makes sampling repeatable; without one llama.cpp picks a random seed for each reply.
        ...(Number.isInteger(params.seed) ? { seed: params.seed } : {}),
        stream: true,
        abortSignal: signal,
      })
      for await (const chunk of stream) {
        const piece = chunk.choices?.[0]?.delta?.content
        if (!piece) continue
        if (!firstAt) firstAt = performance.now()
        tokens += 1
        text += piece
        onText(text)
      }
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') stopped = true
      else throw error
    }
    const seconds = Math.max((performance.now() - (firstAt || started)) / 1000, 0.001)
    return {
      text,
      tokens,
      stopped,
      speed: tokens > 1 ? (tokens - 1) / seconds : 0,
      firstTokenMs: firstAt ? firstAt - started : 0,
    }
  }

  async countTokens(text) {
    if (!this.#wllama) throw new Error('no model loaded')
    return (await this.#wllama.tokenize(text)).length
  }
}
