// Runs the bundled GGUF model with llama.cpp compiled to WebAssembly (wllama), inside the page.
import { Wllama } from './vendor/wllama/index.js'

const quiet = { debug() {}, log() {}, warn() {}, error() {} }

// The model file as seen by llama.cpp, read from the backend in small pieces.
//
// wllama asks for the model as a Blob and reads pieces of it while llama.cpp loads the weights. On Dopame OS an app may use
// 1 GiB in all, and the model alone is 430 MB once llama.cpp holds it. Fetching the chunk files as web assets does not fit:
// the runtime hands out a file in one piece (no Range support), so a 90 MB chunk takes about 180 MB while it is handled, and
// that is freed late. So the chunks ship with the backend, which serves byte ranges (GET /api/models/:id/bytes), and this
// stand-in for the Blob has only what wllama uses (`size`, `name`, `slice().arrayBuffer()`, `stream()`).
const PIECE = 4 * 1024 * 1024
const PIECE_TIMEOUT_MS = 10000
const ATTEMPTS = 4

class RangeFile {
  #url
  #parts
  #partSize
  #onProgress
  #queue = Promise.resolve()
  #block = null

  constructor({ url, parts, partSize, size, name, onProgress }) {
    this.#url = url
    this.#parts = parts
    this.#partSize = partSize
    this.size = size
    this.name = name
    this.type = ''
    this.#onProgress = onProgress
  }

  // One request at a time, so a slow or stuck one cannot pile up behind others (each holds a piece in memory).
  #fetchPiece(at, length) {
    const job = this.#queue.then(async () => {
      let failure
      for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
        try {
          // A response that never arrives has been seen in some runtimes; give up on it and ask again.
          const response = await fetch(`${this.#url}?offset=${at}&length=${length}`, { signal: AbortSignal.timeout(PIECE_TIMEOUT_MS) })
          if (!response.ok) throw new Error(`the model could not be read: HTTP ${response.status}`)
          const bytes = new Uint8Array(await response.arrayBuffer())
          if (bytes.byteLength !== length) throw new Error(`the model could not be read: got ${bytes.byteLength} bytes, expected ${length}`)
          return bytes
        } catch (error) {
          failure = error
        }
      }
      throw failure
    })
    this.#queue = job.catch(() => {})
    return job
  }

  // Reads are rounded out to blocks of PIECE bytes on a fixed grid, and the last block is kept for the next read.
  // Requests of other sizes (llama.cpp asks for 2.3 MB, 1 MB, 8 MB ...) were sometimes never answered by the runtime on the
  // development machine; the sizes used here were not, and the retry above covers a rare miss.
  async #blockAt(index) {
    if (this.#block?.index === index) return this.#block.bytes
    const from = index * PIECE
    const bytes = await this.#fetchPiece(from, Math.min(PIECE, this.size - from))
    this.#block = { index, bytes }
    return bytes
  }

  async #bytes(start, end) {
    const out = new Uint8Array(end - start)
    for (let at = start; at < end; ) {
      const index = Math.floor(at / PIECE)
      this.#onProgress({ done: Math.min(Math.floor(at / this.#partSize), this.#parts - 1), total: this.#parts })
      const block = await this.#blockAt(index)
      const inside = at - index * PIECE
      const take = Math.min(block.byteLength - inside, end - at)
      out.set(block.subarray(inside, inside + take), at - start)
      at += take
    }
    if (end === this.size) this.#onProgress({ done: this.#parts, total: this.#parts, starting: true })
    return out
  }

  slice(start = 0, end = this.size) {
    end = Math.min(end, this.size)
    return {
      size: end - start,
      arrayBuffer: async () => (await this.#bytes(start, end)).buffer,
      stream: () => this.#stream(start, end),
    }
  }

  stream() {
    return this.#stream(0, this.size)
  }

  // Used when llama.cpp cannot read on demand: hands the file out in pieces of 8 MiB.
  #stream(start, end) {
    let at = start
    return new ReadableStream({
      pull: async (controller) => {
        if (at >= end) return controller.close()
        const to = Math.min(at + 2 * PIECE, end)
        controller.enqueue(await this.#bytes(at, to))
        at = to
      },
    })
  }
}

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

  // Reads the bundled model from the backend, piece by piece, while llama.cpp loads it.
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
    const file = new RangeFile({
      url: `/api/models/${encodeURIComponent(model.id)}/bytes`,
      parts: model.parts.length,
      partSize: model.partSize,
      size: model.size,
      name: model.id,
      onProgress,
    })
    const wllama = new Wllama({ default: '/wasm/wllama.wasm' }, { logger: quiet })
    try {
      // Small batches keep llama.cpp's working buffers small: logits take 150k floats per row of the batch.
      await wllama.loadModel([file], { n_ctx: model.contextLength, n_batch: 128, n_ubatch: 128 })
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
    if (signal?.aborted) return { text: '', tokens: 0, stopped: true, speed: 0, firstTokenMs: 0 }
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
