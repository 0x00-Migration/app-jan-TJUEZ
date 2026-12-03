// What the assistant (总管) may ask of this app. This list is copied into acde.config.jsonc by scripts/gen-actions.js,
// and src/actions.js answers each name. Descriptions say what the action does, what it takes and what it returns,
// because the assistant reads them to decide when to call an action.

const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false })
// Outputs describe what comes back; they do not forbid extra fields.
const out = (properties = {}) => ({ type: 'object', properties })
const str = (description, extra = {}) => ({ type: 'string', description, ...extra })
// Smaller models often pass numbers as text ("0.3"), and the system refuses a call that does not fit the schema,
// so numbers also accept a numeric string; the page turns it into a number before using it (see coerce in actions.js).
const num = (description, min, max) => ({ type: ['number', 'string'], description, minimum: min, maximum: max })
const threadId = str('Id of the conversation, as returned by list_conversations or create_conversation.')
const params = {
  temperature: num('Randomness of the reply, 0 (always the likeliest word) to 2 (very varied).', 0, 2),
  top_p: num('Nucleus sampling: only words inside this probability mass are used, 0 to 1.', 0, 1),
  max_tokens: num('Longest reply in tokens, 16 to 1024.', 16, 1024),
}
const paramSet = (description) => ({ ...obj({ temperature: params.temperature, top_p: params.top_p }), description })
const settingsOutput = out({
  temperature: { type: 'number' },
  top_p: { type: 'number' },
  max_tokens: { type: 'number' },
  system: { type: 'string' },
})

export const ACTIONS = [
  {
    name: 'get_status',
    description:
      'Reports the state of the app: whether the bundled model is loaded, whether a reply is being generated, the open conversation and the current parameters. Takes no arguments.',
    inputSchema: obj(),
    outputSchema: out({
      modelId: { type: 'string' },
      modelLoaded: { type: 'boolean' },
      generating: { type: 'boolean' },
      currentThreadId: { type: ['string', 'null'] },
      conversations: { type: 'number' },
      settings: settingsOutput,
    }),
    annotations: { readOnly: true },
  },
  {
    name: 'list_models',
    description: 'Lists the models bundled with the app (name, quantization, size in MB, license) and whether each one is loaded. Takes no arguments.',
    inputSchema: obj(),
    outputSchema: out({ models: { type: 'array', items: { type: 'object' } } }),
    annotations: { readOnly: true },
  },
  {
    name: 'load_model',
    description:
      'Loads the bundled model into memory so it can answer (takes a few seconds the first time). Returns the model id and how long loading took. Does nothing if it is already loaded.',
    inputSchema: obj(),
    outputSchema: out({ modelId: { type: 'string' }, loaded: { type: 'boolean' }, seconds: { type: 'number' } }),
    longRunning: true,
  },
  {
    name: 'send_message',
    description:
      'Sends a message and waits for the complete reply, which streams into the window while it is written. Uses the open conversation, or the one given in threadId, or a new one when newThread is true. temperature, top_p and max_tokens apply to this reply only (otherwise the saved parameters are used). Returns the reply text, token count, speed and the parameters used.',
    inputSchema: obj(
      {
        text: str('The message to send.', { minLength: 1, maxLength: 8000 }),
        threadId: threadId,
        newThread: { type: 'boolean', description: 'Start a new conversation for this message.' },
        ...params,
      },
      ['text'],
    ),
    outputSchema: out({
      threadId: { type: 'string' },
      reply: { type: 'string' },
      tokens: { type: 'number' },
      tokensPerSecond: { type: 'number' },
      params: { type: 'object' },
      stopped: { type: 'boolean' },
    }),
    longRunning: true,
  },
  {
    name: 'list_conversations',
    description:
      'Lists the conversations, newest first, with id, title and message count. The optional query keeps only conversations whose title or message text contains it.',
    inputSchema: obj({ query: str('Text to look for in titles and messages.') }),
    outputSchema: out({ conversations: { type: 'array', items: { type: 'object' } } }),
    annotations: { readOnly: true },
  },
  {
    name: 'get_conversation',
    description: 'Returns the messages of one conversation (role, text and, for replies, the parameters and speed). lastN limits it to the newest messages.',
    inputSchema: obj({ threadId, lastN: { type: ['integer', 'string'], minimum: 1, maximum: 500, description: 'Only the newest N messages.' } }, ['threadId']),
    outputSchema: out({ threadId: { type: 'string' }, title: { type: 'string' }, messages: { type: 'array', items: { type: 'object' } } }),
    annotations: { readOnly: true },
  },
  {
    name: 'create_conversation',
    description: 'Creates a new empty conversation and opens it. The optional title names it; without one it is titled from its first message. Returns its id.',
    inputSchema: obj({ title: str('Title of the new conversation.', { maxLength: 120 }) }),
    outputSchema: out({ threadId: { type: 'string' }, title: { type: 'string' } }),
  },
  {
    name: 'rename_conversation',
    description: 'Renames a conversation. Takes threadId and the new title; returns the title that was saved.',
    inputSchema: obj({ threadId, title: str('The new title.', { minLength: 1, maxLength: 120 }) }, ['threadId', 'title']),
    outputSchema: out({ threadId: { type: 'string' }, title: { type: 'string' } }),
  },
  {
    name: 'delete_conversation',
    description: 'Permanently deletes one conversation and all its messages. Takes threadId.',
    inputSchema: obj({ threadId }, ['threadId']),
    outputSchema: out({ deleted: { type: 'number' } }),
    annotations: { destructive: true },
  },
  {
    name: 'delete_conversations',
    description: 'Permanently deletes several conversations at once. Takes threadIds (a list of ids); returns how many were deleted.',
    inputSchema: obj({ threadIds: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 200, description: 'Ids of the conversations to delete.' } }, ['threadIds']),
    outputSchema: out({ deleted: { type: 'number' } }),
    annotations: { destructive: true },
  },
  {
    name: 'get_parameters',
    description: 'Returns the saved generation parameters: temperature, top_p, max_tokens and the system prompt. Takes no arguments.',
    inputSchema: obj(),
    outputSchema: settingsOutput,
    annotations: { readOnly: true },
  },
  {
    name: 'set_parameters',
    description:
      'Changes the saved generation parameters (any of temperature 0-2, top_p 0-1, max_tokens 16-1024, system prompt). Values outside the range are clamped. The change applies to the next message. Returns the values now in force.',
    inputSchema: obj({ ...params, system: str('System prompt for later messages.', { maxLength: 4000 }) }),
    outputSchema: settingsOutput,
  },
  {
    name: 'export_conversation',
    description:
      'Writes a conversation to the Documents folder as Jan/<title>-<id>.md (readable) and Jan/<title>-<id>.json (lossless, can be imported again). Takes threadId; returns both paths.',
    inputSchema: obj({ threadId }, ['threadId']),
    outputSchema: out({ markdown: { type: 'string' }, json: { type: 'string' } }),
  },
  {
    name: 'import_conversation',
    description:
      'Creates a new conversation from a file written by export_conversation (Markdown or JSON). Give path, relative to the Documents folder (for example Jan/chat.json), or give content with the file text. Returns the new conversation id and message count.',
    inputSchema: obj({
      path: str('File path relative to Documents, for example Jan/chat.json.'),
      content: str('The file text itself, as an alternative to path.', { maxLength: 2000000 }),
      filename: str('Name of the content, used to tell JSON from Markdown (for example chat.md).'),
    }),
    outputSchema: out({ threadId: { type: 'string' }, title: { type: 'string' }, messageCount: { type: 'number' } }),
  },
  {
    name: 'list_templates',
    description: 'Lists the saved prompt templates: id, name, text and the {fields} each one asks for. Takes no arguments.',
    inputSchema: obj(),
    outputSchema: out({ templates: { type: 'array', items: { type: 'object' } } }),
    annotations: { readOnly: true },
  },
  {
    name: 'use_template',
    description:
      'Fills a prompt template and puts the text in the message box, or sends it when send is true. Takes templateId (or the template name) and values, an object with one entry per {field}. Returns the filled text.',
    inputSchema: obj(
      {
        templateId: str('Id of the template.'),
        name: str('Name of the template, as an alternative to templateId.'),
        values: { type: 'object', description: 'Field name to text, for example {"language": "French", "text": "Good morning"}.', additionalProperties: { type: 'string' } },
        send: { type: 'boolean', description: 'Send the filled text as a message.' },
      },
      [],
    ),
    outputSchema: out({ text: { type: 'string' }, reply: { type: 'string' } }),
    longRunning: true,
  },
  {
    name: 'save_template',
    description: 'Saves a new prompt template. Takes name and text; mark the parts to fill in later with {field} (for example "Translate into {language}: {text}"). Returns its id.',
    inputSchema: obj({ name: str('Template name.', { minLength: 1, maxLength: 80 }), text: str('Template text with {fields}.', { minLength: 1, maxLength: 4000 }) }, ['name', 'text']),
    outputSchema: out({ id: { type: 'string' }, name: { type: 'string' } }),
  },
  {
    name: 'compare_parameters',
    description:
      'Answers the same prompt twice with the same random seed, once with parameter set a and once with set b, and returns both replies with their speed. Use it to see what changing temperature or top_p does. Does not change the saved parameters or any conversation.',
    inputSchema: obj(
      {
        prompt: str('The prompt to answer twice.', { minLength: 1, maxLength: 4000 }),
        a: paramSet('Parameters for reply A.'),
        b: paramSet('Parameters for reply B.'),
        seed: { type: ['integer', 'string'], description: 'Random seed shared by both replies (default 42).' },
        maxTokens: num('Longest reply in tokens (default 128).', 16, 512),
      },
      ['prompt', 'a', 'b'],
    ),
    outputSchema: out({ seed: { type: 'number' }, a: { type: 'object' }, b: { type: 'object' } }),
    longRunning: true,
  },
  {
    name: 'run_speed_benchmark',
    description:
      'Measures how fast the model runs on this computer with a fixed prompt and settings: time to the first token, prompt speed and generation speed in tokens per second. The result is added to the saved benchmark history, which is also returned.',
    inputSchema: obj(),
    outputSchema: out({ result: { type: 'object' }, history: { type: 'array', items: { type: 'object' } } }),
    longRunning: true,
  },
]
