// End-to-end tests of Jan in the real runtime:  acdev test
//
// Every test starts a fresh, isolated app (empty storage). They cover the window (what a person does), the actions the
// assistant (总管) may call, and the checks in between: the window shows what an action did, and the other way round.
// The tests that need the model load it as the app does (about 2 s). Run one group with  acdev test -t "templates".
import { expect, test } from 'acdev/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ACTIONS } from '../src/action-defs.js'

const MODEL = { timeout: 180_000 }
// How long to wait for what the model does: a CI runner without a fast CPU needs several times as long as a laptop.
const SLOW = 60_000

// A conversation as export_conversation writes it, so tests can have messages without running the model.
const chat = (title: string, ...lines: string[]) =>
  JSON.stringify({
    title,
    messages: lines.map((content, index) => ({ role: index % 2 === 0 ? 'user' : 'assistant', content })),
  })

// Calls an action as the assistant does and returns its output; fails the test with the answer when it did not succeed.
async function act(acde: any, name: string, args: Record<string, unknown> = {}) {
  const answer = await acde.action('jan', name, args)
  if (!answer.ok) throw new Error(`${name} ${JSON.stringify(args)} failed: ${JSON.stringify(answer)}`)
  return answer.output
}

// The error an action answers with (the call must be refused, not crash).
async function refused(acde: any, name: string, args: Record<string, unknown>) {
  const answer = await acde.action('jan', name, args)
  expect(answer.ok).toBeUndefined()
  return answer.error as { code: string; message: string }
}

const status = (app: any) => app.locator('#status')
const modelStatus = (app: any) => app.locator('#model-status')
const dialog = (app: any, name: string | RegExp) => app.getByRole('dialog', { name })
const field = (app: any, id: string) => app.locator(`#${id}`)

async function send(app: any, text: string) {
  await app.getByRole('textbox', { name: 'Message' }).fill(text)
  await app.getByRole('button', { name: 'Send' }).click()
}

async function setParameter(app: any, id: string, value: string) {
  // Typed like a person does, so the field's own change event fires when it is left.
  await field(app, id).clear()
  await field(app, id).type(value)
  await field(app, id).press('Tab')
  await app.locator('h1').click() // clicking elsewhere surely moves the focus
}

// ---------------------------------------------------------------------------------------------- the window

test('window: starts empty, says the model is bundled, shows the parameters', async ({ app }) => {
  await expect(app!.getByRole('heading', { name: 'New conversation', level: 1 })).toBeVisible()
  await expect(app!.getByText('No conversations yet')).toBeVisible()
  await expect(app!.getByText('Qwen2.5 0.5B Instruct')).toBeVisible()
  await expect(app!.getByText('Bundled with the app')).toBeVisible()
  await expect(modelStatus(app)).toHaveText('Model state: not loaded.')
  await expect(field(app, 'temperature')).toHaveValue('0.7')
  await expect(field(app, 'top_p')).toHaveValue('0.9')
  await expect(field(app, 'max_tokens')).toHaveValue('256')
  await expect(field(app, 'system')).toHaveValue('You are a helpful assistant.')
})

test('window: still usable in a narrow window and in dark mode', async ({ app, acde }) => {
  await app!.resize(360, 700)
  await acde.emulate({ colorScheme: 'dark' })
  await expect(app!.getByRole('button', { name: 'Send' })).toBeVisible()
  await expect(app!.getByRole('button', { name: 'New conversation' })).toBeVisible()
  const overflow = await app!.evaluate<number>('document.documentElement.scrollWidth - document.documentElement.clientWidth')
  expect(overflow).toBeLessThanOrEqual(0)
})

test('window: shows the Chinese texts when the system language is Chinese', async ({ app }) => {
  await app!.addInitScript("Object.defineProperty(navigator, 'language', { get: () => 'zh-CN' })")
  await app!.reload()
  await expect(app!.getByRole('button', { name: '新建会话' })).toBeVisible()
  await expect(app!.getByRole('button', { name: '发送' })).toBeVisible()
  await expect(modelStatus(app)).toContainText('模型状态')
})

// ---------------------------------------------------------------------------------- core: conversations

test('conversations: create, rename (both ways) and delete, with cancel leaving them alone', async ({ app }) => {
  await app!.getByRole('button', { name: 'New conversation' }).click()
  await expect(app!.locator('#threads li')).toHaveCount(1)

  // Rename from the header.
  await app!.getByRole('button', { name: 'Rename', exact: true }).click()
  await expect(dialog(app, 'Rename conversation')).toBeVisible()
  await app!.getByLabel('Title').fill('Trip plan')
  await app!.getByRole('button', { name: 'Save' }).click()
  await expect(app!.getByRole('heading', { name: 'Trip plan', level: 1 })).toBeVisible()
  await expect(app!.getByRole('button', { name: 'Trip plan', exact: true })).toBeVisible()

  // Rename from the list, and cancel once.
  await app!.getByRole('button', { name: 'Rename conversation: Trip plan' }).click()
  await app!.getByLabel('Title').fill('Ignored')
  await app!.getByRole('button', { name: 'Cancel' }).click()
  await expect(app!.getByRole('heading', { name: 'Trip plan', level: 1 })).toBeVisible()
  await app!.getByRole('button', { name: 'Rename conversation: Trip plan' }).click()
  await app!.getByLabel('Title').fill('Packing list')
  await app!.getByLabel('Title').press('Enter')
  await expect(app!.getByRole('heading', { name: 'Packing list', level: 1 })).toBeVisible()

  // A second one, then the first is switched to and deleted.
  await app!.getByRole('button', { name: 'New conversation' }).click()
  await expect(app!.locator('#threads li')).toHaveCount(2)
  await app!.getByRole('button', { name: 'Delete conversation: Packing list' }).click()
  await expect(dialog(app, 'Delete this conversation?')).toBeVisible()
  await app!.getByRole('button', { name: 'Cancel' }).click()
  await expect(app!.locator('#threads li')).toHaveCount(2)
  await app!.getByRole('button', { name: 'Delete conversation: Packing list' }).click()
  await app!.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(app!.locator('#threads li')).toHaveCount(1)
  await expect(app!.getByRole('button', { name: 'Delete conversation: Packing list' })).toHaveCount(0)

  // What the window shows is what is stored.
  await app!.reload()
  await expect(app!.locator('#threads li')).toHaveCount(1)
})

test('conversations: the list is kept after a restart of the window, newest first', async ({ app, acde }) => {
  await act(acde, 'import_conversation', { content: chat('Older', 'one', 'two'), filename: 'a.json' })
  await act(acde, 'import_conversation', { content: chat('Newer', 'three', 'four'), filename: 'b.json' })
  await app!.reload()
  await expect(app!.locator('#threads li')).toHaveCount(2)
  const titles = await app!.evaluate<string[]>("[...document.querySelectorAll('#threads .select')].map((x) => x.textContent)")
  expect(titles).toEqual(['Newer', 'Older'])
  await app!.getByRole('button', { name: 'Older', exact: true }).click()
  await expect(app!.getByRole('listitem', { name: /You, message 1/ })).toContainText('one')
  await expect(app!.getByRole('listitem', { name: /Assistant, message 2/ })).toContainText('two')
})

// ------------------------------------------------------------------------------------ core: parameters

test('parameters: typed values and sliders are checked, saved and applied', async ({ app, acde }) => {
  await setParameter(app, 'temperature', '0.2')
  await expect(status(app)).toContainText('Temperature set to 0.2')
  await setParameter(app, 'top_p', '5') // above the range: clamped
  await expect(field(app, 'top_p')).toHaveValue('1')
  await setParameter(app, 'max_tokens', '20')
  await expect(field(app, 'max_tokens')).toHaveValue('20')
  await setParameter(app, 'temperature', 'abc') // not a number: the old value stays
  await expect(field(app, 'temperature')).toHaveValue('0.2')
  await field(app, 'system').fill('Answer in one word.')
  await field(app, 'system').press('Tab')
  await expect(status(app)).toContainText('System prompt saved')

  expect(await act(acde, 'get_parameters')).toEqual({ temperature: 0.2, top_p: 1, max_tokens: 20, system: 'Answer in one word.' })
  await app!.reload()
  await expect(field(app, 'temperature')).toHaveValue('0.2')
  await expect(field(app, 'max_tokens')).toHaveValue('20')
  await expect(field(app, 'system')).toHaveValue('Answer in one word.')
})

test('parameters: the assistant changes them and the window follows', async ({ app, acde }) => {
  const now = await act(acde, 'set_parameters', { temperature: 1.5, max_tokens: 5000, system: 'Be brief.' })
  expect(now).toEqual({ temperature: 1.5, top_p: 0.9, max_tokens: 1024, system: 'Be brief.' }) // 5000 is clamped to 1024
  await expect(field(app, 'temperature')).toHaveValue('1.5')
  await expect(field(app, 'max_tokens')).toHaveValue('1024')
  await expect(field(app, 'system')).toHaveValue('Be brief.')
})

test('parameters: numbers given as text are accepted, as smaller models send them', async ({ app, acde }) => {
  const now = await act(acde, 'set_parameters', { temperature: '0.3', top_p: ' 0.5 ', max_tokens: '64' })
  expect(now).toMatchObject({ temperature: 0.3, top_p: 0.5, max_tokens: 64 })
  await expect(field(app, 'temperature')).toHaveValue('0.3')
  expect(await refused(acde, 'set_parameters', { temperature: '' })).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'set_parameters', { temperature: '0.3x' })).toMatchObject({ code: 'bad_args' })
})

// -------------------------------------------------------------------------------- core: model and chat

test('chat: the bundled model loads, a reply streams in, and the parameters apply', MODEL, async ({ app, acde }) => {
  // Watch the reply grow, to tell a streamed reply from one that appears at the end.
  await app!.evaluate(`(() => {
    window.__lengths = []
    new MutationObserver(() => {
      const node = document.querySelector('#messages .msg.assistant .body')
      if (node) window.__lengths.push(node.textContent.length)
    }).observe(document.querySelector('#messages'), { childList: true, subtree: true, characterData: true })
  })()`)

  await setParameter(app, 'temperature', '0')
  await setParameter(app, 'max_tokens', '48')
  await send(app, 'Name three colours.')

  await expect(modelStatus(app)).toContainText('Model state: loaded (Qwen2.5 0.5B Instruct)', { timeout: SLOW })
  await expect(app!.getByRole('listitem', { name: /You, message 1/ })).toContainText('Name three colours.', { timeout: SLOW })
  const reply = app!.getByRole('listitem', { name: /Assistant, message 2/ })
  await expect(reply).toBeVisible({ timeout: SLOW })
  await expect(status(app)).toContainText(/Reply finished: \d+ tokens, [\d.]+ tokens\/s/, { timeout: SLOW })
  await expect(reply).toContainText('temperature 0 · top P 0.9')
  const text = (await reply.evaluate((node: Element) => node.querySelector('.body')!.textContent)) as string
  expect(text.trim().length).toBeGreaterThan(0)

  const lengths = await app!.evaluate<number[]>('window.__lengths')
  expect(new Set(lengths).size).toBeGreaterThan(3) // many growing steps

  // max_tokens applies: at most 48 tokens.
  const tokens = Number(/(\d+) tokens ·/.exec((await reply.evaluate((node: Element) => node.textContent)) as string)![1])
  expect(tokens).toBeLessThanOrEqual(48)

  // The conversation was titled from the first message and is kept.
  await expect(app!.getByRole('heading', { name: 'Name three colours.', level: 1 })).toBeVisible()
  await app!.reload()
  await app!.getByRole('button', { name: 'Name three colours.', exact: true }).click()
  await expect(app!.getByRole('listitem', { name: /Assistant, message 2/ })).toContainText(text.slice(0, 10))

  // Temperature 0 is greedy: the same question in a new conversation gets the same answer.
  await app!.getByRole('button', { name: 'New conversation' }).click()
  await send(app, 'Name three colours.')
  await expect(status(app)).toContainText(/Reply finished/, { timeout: SLOW })
  const again = (await app!.getByRole('listitem', { name: /Assistant, message 2/ }).evaluate((node: Element) => node.querySelector('.body')!.textContent)) as string
  expect(again).toBe(text)

  // A changed temperature shows on the next reply.
  await setParameter(app, 'temperature', '1.1')
  await send(app, 'And one more.')
  await expect(app!.getByRole('listitem', { name: /Assistant, message 4/ })).toContainText('temperature 1.1', { timeout: SLOW })
})

test('chat: Stop ends a long reply and Shift+Enter adds a line', MODEL, async ({ app }) => {
  await setParameter(app, 'max_tokens', '1024')
  const box = app!.getByRole('textbox', { name: 'Message' })
  await box.fill('Count from 1 to 900, separated by commas.')
  await box.press('Shift+Enter')
  await box.type('Do not stop early.')
  await expect(box).toHaveValue('Count from 1 to 900, separated by commas.\nDo not stop early.')
  await box.press('Enter') // Enter sends
  await expect(app!.getByRole('listitem', { name: /You, message 1/ })).toContainText('Do not stop early.', { timeout: SLOW })
  await expect(app!.getByRole('button', { name: 'Stop generating' })).toBeVisible({ timeout: SLOW })
  await app!.getByRole('button', { name: 'Stop generating' }).click()
  await expect(status(app)).toContainText('Generation stopped', { timeout: SLOW })
  await expect(app!.getByRole('button', { name: 'Send' })).toBeVisible({ timeout: SLOW })
})

// ------------------------------------------------------------------- new: search, several at once

test('search and selection: find by message text, delete or export several', async ({ app, acde }) => {
  for (const [title, a, b] of [
    ['Fruit', 'Do you like bananas?', 'Yes, bananas are great.'],
    ['Sky', 'Why is the sky blue?', 'Because of scattering.'],
    ['Soup', 'A soup with banana?', 'Odd, but fine.'],
  ]) await act(acde, 'import_conversation', { content: chat(title, a, b), filename: `${title}.json` })
  await app!.reload()
  await expect(app!.locator('#threads li')).toHaveCount(3)

  // Search looks into the text of the messages, not only the titles.
  await app!.getByRole('searchbox', { name: 'Search conversations' }).fill('banana')
  await expect(app!.locator('#threads li')).toHaveCount(2)
  await expect(app!.locator('#search-status')).toContainText('Found 2 for "banana"')
  await app!.getByRole('searchbox', { name: 'Search conversations' }).fill('zebra')
  await expect(app!.getByText('No matching conversations')).toBeVisible()
  await app!.getByRole('searchbox', { name: 'Search conversations' }).fill('')
  await expect(app!.locator('#threads li')).toHaveCount(3)

  // Select two and export them together.
  await app!.getByRole('button', { name: 'Select conversations' }).click()
  await app!.getByRole('checkbox', { name: 'Select conversation: Fruit' }).check()
  await app!.getByRole('checkbox', { name: 'Select conversation: Soup' }).check()
  await expect(app!.locator('#selection-count')).toHaveText('2 selected')
  await app!.getByRole('button', { name: 'Export selected (2)' }).click()
  await expect(app!.locator('#export-note')).toContainText('Last export: Documents/Jan/')

  // Delete them together: the dialog names the number, Cancel keeps them.
  await app!.getByRole('button', { name: 'Delete selected (2)' }).click()
  await expect(dialog(app, 'Delete 2 conversations?')).toBeVisible()
  await app!.getByRole('button', { name: 'Cancel' }).click()
  await expect(app!.locator('#threads li')).toHaveCount(3)
  await app!.getByRole('button', { name: 'Delete selected (2)' }).click()
  await app!.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(app!.locator('#threads li')).toHaveCount(1)
  await expect(app!.getByRole('button', { name: 'Sky', exact: true })).toBeVisible()

  // Select all.
  await app!.getByRole('button', { name: 'Select all' }).click()
  await expect(app!.locator('#selection-count')).toHaveText('1 selected')
  await app!.getByRole('button', { name: 'Done selecting' }).click()
})

// ------------------------------------------------------------------------- new: export and import

test('export and import: Markdown for reading, JSON for importing, and files picked by hand', async ({ app, acde, home }) => {
  await act(acde, 'import_conversation', { content: chat('Recipe', 'How do I boil an egg?', 'Eight minutes in boiling water.'), filename: 'x.json' })
  await app!.reload()
  await app!.getByRole('button', { name: 'Recipe', exact: true }).click()
  await app!.getByRole('button', { name: 'Export as Markdown' }).click()
  await expect(app!.locator('#export-note')).toContainText(/Last export: Documents\/Jan\/Recipe-.*\.md/)

  // Import it again from the list of exported files: a second conversation with the same messages.
  await app!.getByRole('button', { name: 'Import conversation' }).click()
  await expect(dialog(app, 'Import a conversation')).toBeVisible()
  await app!.getByRole('button', { name: /^Import file: Recipe-.*\.json$/ }).click()
  await expect(status(app)).toContainText('Imported "Recipe": 2 messages.')
  await expect(app!.locator('#threads li')).toHaveCount(2)
  await expect(app!.getByRole('listitem', { name: /Assistant, message 2/ })).toContainText('Eight minutes')

  // A Markdown file chosen with the file picker.
  const folder = join(home, 'picked')
  mkdirSync(folder, { recursive: true })
  const file = join(folder, 'notes.md')
  writeFileSync(file, '# Picked notes\n\n## You\n\nHello from a file\n\n## Assistant\n\nHello back\n')
  await acde.chooseFiles([file])
  await app!.getByRole('button', { name: 'Import conversation' }).click()
  await app!.getByRole('button', { name: 'Choose file…' }).click()
  await expect(status(app)).toContainText('Imported "Picked notes": 2 messages.')

  // A file that is not a conversation is refused with a message, and nothing is added.
  const bad = join(folder, 'bad.md')
  writeFileSync(bad, 'just some text')
  await acde.chooseFiles([bad])
  await app!.getByRole('button', { name: 'Import conversation' }).click()
  await app!.getByRole('button', { name: 'Choose file…' }).click()
  await expect(dialog(app, 'Import a conversation').getByRole('status')).not.toBeEmpty()
  await app!.getByRole('button', { name: 'Close' }).click()
  await expect(app!.locator('#threads li')).toHaveCount(3)
})

// ----------------------------------------------------------------------------- new: prompt templates

test('templates: write one, fill it in, insert it, edit it, delete it', async ({ app }) => {
  const composer = app!.getByRole('textbox', { name: 'Message' })
  await app!.getByRole('button', { name: 'Templates' }).click()
  await expect(dialog(app, 'Prompt templates')).toBeVisible()
  await expect(app!.getByRole('list', { name: 'Prompt templates' }).getByRole('listitem').first()).toBeVisible() // samples come with the app

  // New template with two fields.
  await app!.getByRole('button', { name: 'New template' }).click()
  await app!.getByLabel('Template name').fill('Roundtrip')
  await app!.getByLabel('Template text').fill('Translate into {language}: {text}')
  await app!.getByRole('button', { name: 'Save' }).click()
  await expect(app!.getByRole('button', { name: 'Use template: Roundtrip' })).toBeVisible()

  // Use it: one input per field, a live preview, then insert into the message box.
  await app!.getByRole('button', { name: 'Use template: Roundtrip' }).click()
  await expect(dialog(app, 'Use template: Roundtrip')).toBeVisible()
  await app!.getByLabel('language').fill('French')
  await app!.getByLabel('text').fill('Good morning')
  await expect(app!.getByRole('status', { name: 'Preview of the message' })).toHaveText('Translate into French: Good morning')
  await app!.getByRole('button', { name: 'Insert into message box' }).click()
  await expect(composer).toHaveValue('Translate into French: Good morning')
  await expect(status(app)).toContainText('Template "Roundtrip" inserted')

  // Edit and delete.
  await app!.getByRole('button', { name: 'Templates' }).click()
  await app!.getByRole('button', { name: 'Edit template: Roundtrip' }).click()
  await app!.getByLabel('Template name').fill('Roundtrip two')
  await app!.getByRole('button', { name: 'Save' }).click()
  await expect(app!.getByRole('button', { name: 'Use template: Roundtrip two', exact: true })).toBeVisible()
  await app!.getByRole('button', { name: 'Delete template: Roundtrip two', exact: true }).click()
  await expect(dialog(app, 'Delete this template?')).toBeVisible()
  await app!.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(app!.getByRole('button', { name: 'Use template: Roundtrip two', exact: true })).toHaveCount(0)
})

// ------------------------------------------------------------------------- new: compare, benchmark

test('compare: two parameter sets with one seed; the same sets give the same reply; one can be kept', MODEL, async ({ app }) => {
  await app!.getByRole('button', { name: 'Compare settings' }).click()
  await expect(dialog(app, 'Compare two parameter sets')).toBeVisible({ timeout: SLOW })
  await app!.locator('#cmp-prompt').fill('Write one short sentence about the sea.')
  await field(app, 'cmp-max').fill('32')
  // Both sets alike: with the same seed the two replies must be identical, which shows the seed is shared.
  for (const id of ['cmp-a-temp', 'cmp-b-temp']) await field(app, id).fill('0.8')
  await app!.getByRole('button', { name: 'Run comparison' }).click()
  await expect(app!.getByText('Both replies are ready.')).toBeVisible({ timeout: 90_000 })
  const a = (await app!.getByRole('region', { name: /Reply A/ }).evaluate((node: Element) => node.querySelector('.body')!.textContent)) as string
  const b = (await app!.getByRole('region', { name: /Reply B/ }).evaluate((node: Element) => node.querySelector('.body')!.textContent)) as string
  expect(a.trim().length).toBeGreaterThan(0)
  expect(b).toBe(a)
  await expect(app!.getByRole('region', { name: /Reply A/ })).toContainText('seed 42')

  // Keep reply B: the prompt and that reply land in the conversation.
  await app!.getByRole('button', { name: 'Keep reply B' }).click()
  await expect(status(app)).toContainText('Reply B was added to the conversation.')
  await expect(dialog(app, 'Compare two parameter sets')).toHaveCount(0)
  await expect(app!.getByRole('listitem', { name: /You, message 1/ })).toContainText('Write one short sentence about the sea.')
  await expect(app!.getByRole('listitem', { name: /Assistant, message 2/ })).toContainText(a.slice(0, 10))
})

test('benchmark: runs, shows the speed, keeps a history, and can clear it', MODEL, async ({ app }) => {
  await app!.getByRole('button', { name: 'Speed benchmark' }).click()
  await expect(dialog(app, 'Speed benchmark')).toBeVisible({ timeout: SLOW })
  await expect(app!.getByText('No runs yet.')).toBeVisible()
  await app!.getByRole('button', { name: 'Run benchmark' }).click()
  await expect(app!.getByText(/Done: [\d.]+ tokens\/s, first token after \d+ ms\./)).toBeVisible({ timeout: 90_000 })
  await expect(app!.locator('.table caption')).toHaveText('Benchmark history (newest first)')
  await expect(app!.locator('.table tbody tr')).toHaveCount(1)
  await app!.getByRole('button', { name: 'Run benchmark' }).click()
  await expect(app!.locator('.table tbody tr')).toHaveCount(2, { timeout: 90_000 })
  await expect(app!.locator('.summary')).toContainText('2 runs')
  await app!.getByRole('button', { name: 'Clear history' }).click()
  await expect(app!.getByText('No runs yet.')).toBeVisible()
})

// ------------------------------------------------------------------------- the assistant (总管) calls

const called = new Set<string>()

test('assistant: every declared action works and what it does is visible in the window', MODEL, async ({ app, acde }) => {
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    called.add(name)
    return act(acde, name, args)
  }

  // Reading state.
  const first = await call('get_status')
  expect(first).toMatchObject({ modelId: 'qwen2.5-0.5b-instruct-q4_0', modelLoaded: false, generating: false, conversations: 0 })
  const models = await call('list_models')
  expect(models.models).toHaveLength(1)
  expect(models.models[0]).toMatchObject({ name: 'Qwen2.5 0.5B Instruct', bundled: true, loaded: false, license: 'Apache-2.0' })

  // Loading the model, twice: the second one does nothing.
  const loaded = await call('load_model')
  expect(loaded).toMatchObject({ loaded: true, modelId: 'qwen2.5-0.5b-instruct-q4_0' })
  expect((await call('load_model')).alreadyLoaded).toBe(true)
  await expect(modelStatus(app)).toContainText('Model state: loaded')
  expect((await call('get_status')).modelLoaded).toBe(true)

  // Parameters, then a message that uses them: the window shows both sides.
  await call('set_parameters', { temperature: 0, max_tokens: 40 })
  expect(await call('get_parameters')).toMatchObject({ temperature: 0, max_tokens: 40 })
  const sent = await call('send_message', { text: 'Say hi in three words.', newThread: true })
  expect(sent.reply.trim().length).toBeGreaterThan(0)
  expect(sent).toMatchObject({ stopped: false, params: { temperature: 0, max_tokens: 40 } })
  expect(sent.tokens).toBeGreaterThan(0)
  await expect(app!.getByRole('listitem', { name: /You, message 1/ })).toContainText('Say hi in three words.')
  await expect(app!.getByRole('listitem', { name: /Assistant, message 2/ })).toContainText(sent.reply.trim().slice(0, 8))

  // A second message with its own parameters, in the same conversation.
  const second = await call('send_message', { text: 'Again, please.', threadId: sent.threadId, temperature: 0.3, max_tokens: 20 })
  expect(second.threadId).toBe(sent.threadId)
  expect(second.params).toMatchObject({ temperature: 0.3, max_tokens: 20 })
  expect((await call('get_parameters')).temperature).toBe(0) // a per-message value does not change the saved ones

  // Reading conversations.
  const listed = await call('list_conversations')
  expect(listed.conversations).toHaveLength(1)
  expect(listed.conversations[0]).toMatchObject({ id: sent.threadId, title: 'Say hi in three words.', messageCount: 4 })
  expect((await call('list_conversations', { query: 'again' })).conversations).toHaveLength(1)
  expect((await call('list_conversations', { query: 'zebra' })).conversations).toHaveLength(0)
  const whole = await call('get_conversation', { threadId: sent.threadId })
  expect(whole.messages.map((m: any) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant'])
  expect(whole.messages[1].meta).toMatchObject({ temperature: 0 })
  expect((await call('get_conversation', { threadId: sent.threadId, lastN: 2 })).messages).toHaveLength(2)

  // Create, rename, delete: the list in the window follows each step.
  const created = await call('create_conversation', { title: 'Scratch' })
  await expect(app!.getByRole('heading', { name: 'Scratch', level: 1 })).toBeVisible()
  await call('rename_conversation', { threadId: created.threadId, title: 'Trip plan' })
  await expect(app!.getByRole('heading', { name: 'Trip plan', level: 1 })).toBeVisible()
  expect((await call('list_conversations')).conversations.map((c: any) => c.title)).toContain('Trip plan')
  expect(await call('delete_conversation', { threadId: created.threadId })).toEqual({ deleted: 1 })
  await expect(app!.getByRole('button', { name: 'Trip plan', exact: true })).toHaveCount(0)

  // Export, delete, import: the conversation comes back with the same messages.
  const exported = await call('export_conversation', { threadId: sent.threadId })
  expect(exported.markdown).toMatch(/^Jan\/.*\.md$/)
  expect(exported.json).toMatch(/^Jan\/.*\.json$/)
  const imported = await call('import_conversation', { path: exported.json })
  expect(imported).toMatchObject({ title: 'Say hi in three words.', messageCount: 4 })
  expect((await call('get_conversation', { threadId: imported.threadId })).messages.map((m: any) => m.content)).toEqual(whole.messages.map((m: any) => m.content))
  const text = await call('import_conversation', { content: '# From text\n\n## You\n\nhello\n\n## Assistant\n\nhi\n', filename: 'text.md' })
  expect(text).toMatchObject({ title: 'From text', messageCount: 2 })

  // Delete several at once.
  expect(await call('delete_conversations', { threadIds: [imported.threadId, text.threadId] })).toEqual({ deleted: 2 })
  expect((await call('list_conversations')).conversations).toHaveLength(1)

  // Templates: save, list, fill without sending (text goes to the message box), fill and send.
  const saved = await call('save_template', { name: 'Roundtrip', text: 'Translate into {language}: {text}' })
  const templates = (await call('list_templates')).templates
  expect(templates.find((t: any) => t.id === saved.id)).toMatchObject({ name: 'Roundtrip', fields: ['language', 'text'] })
  const filled = await call('use_template', { name: 'roundtrip', values: { language: 'French', text: 'Good morning' } })
  expect(filled.text).toBe('Translate into French: Good morning')
  await expect(app!.getByRole('textbox', { name: 'Message' })).toHaveValue('Translate into French: Good morning')
  const viaSend = await call('use_template', { templateId: saved.id, values: { language: 'German', text: 'Thanks' }, send: true })
  expect(viaSend.reply.trim().length).toBeGreaterThan(0)
  expect(viaSend.text).toBe('Translate into German: Thanks')

  // Compare two parameter sets; the saved parameters stay as they were.
  const compared = await call('compare_parameters', { prompt: 'Name a fruit.', a: { temperature: 0.2 }, b: { temperature: 0.2 }, seed: 7, maxTokens: 16 })
  expect(compared.seed).toBe(7)
  expect(compared.a.text.length).toBeGreaterThan(0)
  expect(compared.b.text).toBe(compared.a.text)
  expect((await call('get_parameters')).temperature).toBe(0)

  // Speed benchmark.
  const bench = await call('run_speed_benchmark')
  expect(bench.result.generationSpeed).toBeGreaterThan(0)
  expect(bench.history.length).toBeGreaterThanOrEqual(1)

  // Every action in the declared list was used by this test.
  const declared = ACTIONS.map((a: any) => a.name).sort()
  expect([...called].sort()).toEqual(declared)
})

test('assistant: wrong calls are refused with a clear error and change nothing', async ({ app, acde }) => {
  expect(await refused(acde, 'get_status', { surprise: 1 })).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'send_message', {})).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'send_message', { text: 5 })).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'send_message', { text: '   ' })).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'rename_conversation', { threadId: 'x' })).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'delete_conversations', { threadIds: [] })).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'set_parameters', { temperature: 'hot' })).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'use_template', { name: 'nothing like it' })).toMatchObject({ code: 'not_found' })
  expect(await refused(acde, 'get_conversation', { threadId: 'missing' })).toMatchObject({ code: 'not_found' })
  expect(await refused(acde, 'rename_conversation', { threadId: 'missing', title: 'x' })).toMatchObject({ code: 'not_found' })
  expect(await refused(acde, 'import_conversation', {})).toMatchObject({ code: 'bad_args' })
  expect(await refused(acde, 'import_conversation', { content: 'just text', filename: 'a.md' })).toMatchObject({ code: 'bad_file' })

  const made = await act(acde, 'create_conversation', {})
  const clash = await act(acde, 'save_template', { name: 'Hello {x}', text: 'Hi {name}' })
  expect(await refused(acde, 'use_template', { templateId: clash.id, values: {} })).toMatchObject({ code: 'bad_args' })

  // Nothing above changed the state, and the window is still working.
  expect(await act(acde, 'get_parameters')).toMatchObject({ temperature: 0.7, top_p: 0.9, max_tokens: 256 })
  expect((await act(acde, 'list_conversations')).conversations.map((c: any) => c.id)).toEqual([made.threadId])
  await expect(app!.getByRole('button', { name: 'Send' })).toBeVisible()
})

test('assistant: the action list in acde.config.jsonc is the one the page answers', async ({ acde }) => {
  const config = await Bun.file(new URL('../acde.config.jsonc', import.meta.url)).text()
  for (const { name } of ACTIONS as { name: string }[]) expect(config).toContain(`"name": "${name}"`)
  expect(ACTIONS.length).toBeGreaterThanOrEqual(3)
  const read = ACTIONS.filter((a: any) => a.annotations?.readOnly).map((a: any) => a.name)
  const risky = ACTIONS.filter((a: any) => a.annotations?.destructive).map((a: any) => a.name)
  expect(risky.sort()).toEqual(['delete_conversation', 'delete_conversations'])
  expect(read).toContain('get_status')
  // Every declared action is answered (a missing handler would answer no_handler after 10 s).
  for (const name of read) {
    const answer = await acde.action('jan', name, {})
    expect(answer.ok || answer.error?.code === 'bad_args').toBe(true)
  }
})
