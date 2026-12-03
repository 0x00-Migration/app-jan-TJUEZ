// The models bundled with the app. Shared by the backend (model management) and the page.
// The GGUF file is stored as raw byte chunks in models/ (GitHub rejects files over 100 MB); concatenating the parts in order gives the original file.
// The backend serves byte ranges of it (GET /api/models/:id/bytes), see server.ts.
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
    partSize: 94371840,
    parts: [0, 1, 2, 3, 4].map((i) => `qwen2.5-0.5b-instruct-q4_0.gguf.part${i}`),
  },
]

export const DEFAULT_SETTINGS = {
  model: MODELS[0].id,
  temperature: 0.7,
  top_p: 0.9,
  max_tokens: 256,
  system: 'You are a helpful assistant.',
}

// Prompt templates created the first time the list is read; {name} marks a field filled in when the template is used.
export const DEFAULT_TEMPLATES = {
  en: [
    { name: 'Translate', text: 'Translate the following text into {language}:\n\n{text}' },
    { name: 'Summarize', text: 'Summarize the following text in {points} bullet points:\n\n{text}' },
    { name: 'Explain simply', text: 'Explain {topic} in simple words, as if to a ten-year-old.' },
  ],
  zh: [
    { name: '翻译', text: '请把下面的文字翻译成{语言}：\n\n{原文}' },
    { name: '总结', text: '请用 {条数} 个要点总结下面的文字：\n\n{原文}' },
    { name: '通俗解释', text: '请用通俗易懂的话向十岁的孩子解释：{主题}' },
  ],
}
