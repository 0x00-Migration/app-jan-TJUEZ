// The models bundled with the app. Shared by the backend (model management) and the page.
// The GGUF file is stored as raw byte chunks (GitHub rejects files over 100 MB); concatenating the parts in order gives the original file.
export const MODELS = [
  {
    id: 'qwen2.5-0.5b-instruct-q4_0',
    name: 'Qwen2.5 0.5B Instruct',
    quantization: 'Q4_0',
    license: 'Apache-2.0',
    source: 'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF',
    size: 428730208,
    sha256: '7671c0c304e6ce5a7fc577bcb12aba01e2c155cc2efd29b2213c95b18edaf6ed',
    contextLength: 2048,
    parts: [0, 1, 2, 3, 4].map((i) => `/models/qwen2.5-0.5b-instruct-q4_0.gguf.part${i}`),
  },
]

export const DEFAULT_SETTINGS = {
  model: MODELS[0].id,
  temperature: 0.7,
  top_p: 0.9,
  max_tokens: 256,
  system: 'You are a helpful assistant.',
}
