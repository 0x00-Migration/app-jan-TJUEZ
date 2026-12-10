<div align="center">

# Jan on Dopame OS

**A local, offline ChatGPT-style assistant: a bundled model runs in the page, conversations are kept on your computer, nothing needs a network.**

[Quick check](#quick-check-for-the-acceptance-run) • [Self-assessment](#self-assessment) • [Core features](#core-features-and-how-to-check-each-one) • [New features](#new-features-beyond-upstream) • [Assistant](#assistant-总管-support) • [Tests](#tests) • [Known issues](#known-issues-and-differences-from-upstream) • [中文](README.zh-CN.md)

[![Check and build](https://github.com/0x00-Migration/app-jan-TJUEZ/actions/workflows/check.yml/badge.svg)](https://github.com/0x00-Migration/app-jan-TJUEZ/actions/workflows/check.yml)
[![End-to-end tests](https://github.com/0x00-Migration/app-jan-TJUEZ/actions/workflows/e2e.yml/badge.svg)](https://github.com/0x00-Migration/app-jan-TJUEZ/actions/workflows/e2e.yml)
![Tests](https://img.shields.io/badge/tests-37%20unit%20%2B%2018%20end--to--end-1b7f3b)
![Licence](https://img.shields.io/badge/licence-Apache--2.0-blue)

<img src="docs/assistant-demo.gif" alt="Jan driven through its declared actions" width="860">

</div>

A [Star Hunter](https://0x00.community/zh-CN/events/star-hunter/) entry: a Dopame OS port of [janhq/jan](https://github.com/janhq/jan).

- **Upstream:** janhq/jan, `web-app` 0.7.6 (commit `49a84bd`, 2026-11-18), Apache-2.0. The upstream notice is kept in `LICENSE`; the other bundled works are listed in `THIRD_PARTY_NOTICES.md`.
- **Bundled model:** Qwen2.5 0.5B Instruct, Q4_0 GGUF (428.7 MB), Apache-2.0, from <https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF>.
- **Inference engine:** llama.cpp compiled to WebAssembly, via [wllama](https://github.com/ngxson/wllama) 4.0.0 (MIT), vendored in `src/vendor/wllama/`.
- **Platform:** Dopame OS, Linux x86_64; built and tested with acdev `1.2.3-ces.2`; CI also passes with the organisers' `1.2.3-ces.7`.

## Quick check (for the acceptance run)

Nothing to install or configure; the model is inside the package.

| # | Core feature | Do this | You should see |
|---|---|---|---|
| 1 | See the bundled model and load it | Right panel *Model*: **Load model** | *Model state: loaded (Qwen2.5 0.5B Instruct). Ready to chat.* within a few seconds; the button disappears |
| 2 | Send a message and watch the reply stream in | Type in **Message** → **Send** | The reply appears word by word; **Stop generating** is shown meanwhile; then *Reply finished: N tokens, X tokens/s* |
| 3 | Create, rename and delete conversations | **New conversation**; the pencil *Rename conversation: …* → new title → **Save**; the cross *Delete conversation: …* → **Delete** | The list updates each time; close the window and open the app again: the conversations are still there |
| 4 | Change temperature and other parameters; they take effect | Under *Parameters* set **Temperature** to `0` → send the same message twice | The two replies are identical, and each reply shows the values it used (`temperature 0`) |

Every core feature is also an action, for example `acdev action jan send_message '{"text":"Say hi in three words.","newThread":true}'`.

## Self-assessment

Scored against the rules on the [Star Hunter page](https://0x00.community/zh-CN/events/star-hunter/). **Met** means checked, evidence in the last column.

### 1. Migration succeeds (all three needed)

| Condition | Status | Evidence |
|---|:-:|---|
| Fully packaged | Met | The page, the Bun backend, the llama.cpp WebAssembly engine and the model (as five 90 MB chunks) are all in the package; no native program, no database, no network. `acdev build` and `acdev check --platform linux` run in CI on every push. |
| Runs alone on a clean Dopame OS | Met | Built from a fresh `git clone` and pushed into a new guest on the newest published image (`20261205T020004Z`, acdev `1.2.3-ces.2`, Linux x86_64): the model loads in about 2 s, replies stream, and conversations are kept (4 were still there after closing and reopening). |
| Every core feature works | Met | The four core features below, each with steps; done by a real assistant at least once and by 18 end-to-end tests. |

### 2. Quality "excellent" (all four needed)

| Condition | Status | Evidence |
|---|:-:|---|
| Installs in one go | Met | Nothing to install or configure; the package opens and works. |
| Data is not lost | Met | Conversations, settings, templates and benchmark history survive closing and reopening the app. Checked in the guest on 2026-12-05: created a conversation, closed the app, reopened it: still there. *(That check found a bug, fixed in commit `4ce3ef9`: on the guest the app-data folder is memory-backed, so conversations used to be lost; the backend now keeps its data in the app's private folder, see Known issues.)* |
| Runs steadily | Met | Core features run twice in a row in the guest through the declared actions (12 calls, no error); 18 end-to-end tests in CI; about 650 MB of the 1 GiB limit while the model is loaded and answering; the real assistant did every core feature (below). |
| README tells the truth | Met | How to use it, what differs from upstream and the known problems are in this file. |

### 3. Points

| Item | Possible | Self-score | Basis |
|---|:-:|:-:|---|
| Difficulty tier (A) | 30 | **30** | Tier fixed by the organisers; counts because the project is "excellent". |
| Assistant can operate the app (总管能操作) | +10 | **+10** | Native, named controls and status lines; **a real assistant** loaded the model, sent a message, created, renamed and deleted conversations and changed a parameter from plain-English requests (screenshots below). |
| Assistant can call the app (总管能调用) | +15 | **+15** | 19 declared actions covering every core feature; called through the system agent in the guest, and **a real assistant** used them from plain-English requests, including the approval for the destructive ones. |
| New features (+5 each, at most +20) | +20 | **+20** | Six features beyond upstream (below), checked against upstream commit `49a84bd`; five of them are entirely new and the sixth extends a title search, so the four needed for the cap stand even if one is not counted. |
| **Total** | **75** | **75** | |

## At a glance

| Core features | | New features beyond upstream | |
|---|---|---|---|
| 1 | See the bundled model, load it | A | Export a conversation to Markdown/JSON and import it again |
| 2 | Send a message, watch the reply stream | B | Prompt templates with fill-in fields |
| 3 | Create, rename, delete conversations | C | Select several conversations: delete or export together |
| 4 | Change temperature and other parameters | D | Compare two parameter sets side by side (same seed) |
| | | E | Speed benchmark with history |
| | | F | Search inside message text |

## What was changed, and why

Jan is a Tauri app: a Rust process manages models, runs a llama.cpp server and stores conversations, and a React page talks to it over Tauri IPC. This port keeps Jan's shape and moves each part somewhere Dopame OS can run it on a clean machine:

| Jan (Tauri) | This port |
| --- | --- |
| Rust core: model management, conversation storage, settings | `server.ts`, a Bun backend. The page calls it with same-origin `fetch('/api/...')`. Data lives in the app data directory (`ACDE_APP_DATA`), or in the app's private folder when that directory is memory-backed (see Known issues). |
| llama.cpp server process (native binary) | llama.cpp as WebAssembly inside the page (`src/engine.js`). No native binary is shipped, so it does not depend on the CPU architecture or on extra programs. |
| Models downloaded from Hugging Face | One small model bundled in the package, stored as 90 MB byte chunks (`models/*.part0…4`, GitHub rejects files over 100 MB; the chunks are listed in `backend.files`, so they ship with the backend). The backend serves byte ranges of the joined file (`GET /api/models/:id/bytes`) and the page reads them in 4 MiB pieces while llama.cpp loads the model (`src/engine.js`); the file's size is checked against the catalog (`src/catalog.js`, which also records the SHA-256 of the original file). |
| React `web-app` with Tauri plugins | A small page (`index.html`, `src/`) with the same layout: conversation list, chat, model and parameter panel. It only uses standard web APIs and `acde:fs`. |

Changes to third-party code, all in `src/vendor/wllama/index.js` (see `PATCH.md`): the Dopame OS runtime cannot `postMessage` a compiled `WebAssembly.Module` to a Worker, so the wasm bytes are sent instead and compiled in the Worker; and the Worker reads the model in pieces of 8 MiB instead of 32 MiB.

**Memory.** On the current Dopame OS image every app runs in its own memory limit of 1 GiB (the app is killed when it goes over; `heapMb` does not change this). llama.cpp needs about 430 MB for the model and the WebAssembly runtime another 200 MB or so, and the runtime hands out a static asset in one piece (no `Range` requests), costing about twice its size for a while. Reading the 90 MB chunk files as web assets, as an earlier version did, therefore ended with the app being killed while it was still loading. Now the model is read from the backend in small ranges, and the app stays at about 650 MB while the model is loaded and while it answers. The model is read from memory, because the runtime's Workers have no OPFS. The pieces are always blocks of 4 MiB on a fixed grid, fetched one at a time with a timeout and a retry: on acdev 1.2.3 on a Linux host, requests of other sizes (llama.cpp asks for 1 to 3 MB at a time) were now and then never answered, which hung the loading.

Other adaptations: `confirm()`/`prompt()` do not work in this runtime, so delete, rename and the other questions use in-page dialogs.

## Services and how they talk

Nothing is installed on the machine and nothing needs a network.

- **Backend** (Bun, bundled by `acdev build`): REST on `/api/*` (models, settings, conversations, messages, templates, benchmark history), JSON file storage.
- **Inference**: runs in a Web Worker of the page (wllama). The backend does not talk to it.

## Core features and how to check each one

1. **See the bundled model and load it.** The right panel shows *Qwen2.5 0.5B Instruct, Q4_0 · 429 MB · Apache-2.0, Bundled with the app*, and a line *Model state: not loaded.* Press **Load model**. The line goes through *Model state: loading, part n of 5*, then *Model state: loaded (Qwen2.5 0.5B Instruct). Ready to chat.* and the button disappears.
2. **Send a message and watch the reply stream in.** Type in **Message**, press **Send** (or Enter). The reply appears word by word; **Stop generating** appears while it runs. When it finishes the status line says *Reply finished: N tokens, X tokens/s* and the reply shows the parameters it used. If the model is not loaded yet it is loaded first. You can switch to another conversation while a reply is being written; it keeps going and is saved in the right conversation. The model reads at most 2048 tokens: in a long conversation the oldest messages are left out of what the model sees (they stay in the conversation), and a single message that is longer than that is shortened to its start and end, with a note in the status line.
3. **Create, rename and delete conversations.**
   - **New conversation** creates one (named *New conversation N* until the first message names it).
   - The pencil button *Rename conversation: …* (or **Rename** above the chat) opens a dialog; change the title and press **Save**.
   - The cross button *Delete conversation: …* asks for confirmation; **Delete** removes it permanently.
   - Conversations survive closing and reopening the app.
4. **Change temperature and other parameters; they take effect.** In **Parameters** set **Temperature** (number or slider), **Top P**, **Max tokens** or **System prompt**. The status line confirms (*Temperature set to 0. It applies to the next message.*) and the next reply is generated with it; each reply shows the values it used. A value typed just before pressing Send is applied to that message. Check: with temperature 0 the same prompt gives the same text twice; with temperature 2 it varies.

## New features beyond upstream

Checked against upstream `janhq/jan` at commit `49a84bd`: features 1–5 do not exist there (feature 6 extends an existing title search); searched `web-app/src`, the extensions, `src-tauri`, the docs and the locale files. Each one has its own steps to try it.

### 1. Export a conversation and import it again

- **Purpose:** keep a conversation outside the app, back it up, move it to another computer, or continue it later. Upstream has no chat export (users asked for one in [#6195](https://github.com/janhq/jan/issues/6195), closed as not planned) and no chat import.
- **Export:** **Export as Markdown** writes `Documents/Jan/<title>-<id>.md` (readable) and `Documents/Jan/<title>-<id>.json` (keeps the statistics of each reply). The path is shown in the status line and in *Last export: …* under the title.
- **Import:** **Import conversation** lists the files in `Documents/Jan` as buttons *Import file: <name>*; **Choose file…** picks any other `.md` or `.json` file. The file becomes a new conversation, which opens, and the status line says *Imported "<title>": N messages.* Markdown files only need `## You` / `## Assistant` headings (also `User`, `Jan`, `你`, `助手`), so conversations written by hand or by other tools can be brought in. A file that cannot be read gives an error in the dialog.
- **Try it:** send a message, press **Export as Markdown**, then **Import conversation** → *Import file: …json*. A second conversation with the same messages appears.

### 2. Prompt templates with fill-in fields

- **Purpose:** save prompts you repeat and fill in only what changes. Upstream has persistent assistant instructions and agent skills, but no reusable user prompts with fill-in fields in normal chat ([#7019](https://github.com/janhq/jan/issues/7019) is still open).
- **Use:** **Templates** (next to **Send**) lists the templates, with *Use template: …*, *Edit template: …*, *Delete template: …* and **New template**. Three are included (Translate, Summarize, Explain simply). Write `{field}` in a template where something should be filled in. *Use template* asks for each field, shows a live preview, and either puts the text into the message box (**Insert into message box**) or sends it (**Send**).
- **Try it:** **Templates** → *Use template: Translate*, enter `French` and `Good morning`, press **Send**: the filled message is sent and the reply streams. Create a template with **New template**, reopen the app: it is still there.

### 3. Select several conversations: delete or export together

- **Purpose:** clean up or back up many conversations at once. Upstream can only delete one at a time or all of them ([#7314](https://github.com/janhq/jan/issues/7314), multi-select, closed as not planned).
- **Use:** **Select conversations** puts a checkbox *Select conversation: …* on every conversation; **Select all** selects the ones currently listed (so it works with the search box: search a word, select all, export); **Delete selected (N)** asks for confirmation; **Export selected (N)** writes each one to `Documents/Jan`. **Done selecting** leaves the mode.
- **Try it:** create three conversations, **Select conversations**, tick two, **Delete selected (2)** → **Delete**: *Deleted 2 conversations.* and one is left.

### 4. Compare two parameter sets side by side

- **Purpose:** see what temperature or Top P really change. The same prompt is answered twice with the **same random seed**, once with each set, so the only difference is the parameters. Upstream can only regenerate a reply into hidden alternatives; it has no side-by-side view.
- **Use:** **Compare settings** (above the chat). Enter a **Prompt**, set **Set A** and **Set B** (defaults: temperature 0.2 and 1.2), press **Run comparison**. Two regions, *Reply A (temperature 0.2, top P 0.9)* and *Reply B …*, fill in one after the other with their token count and speed. **Keep reply A** / **Keep reply B** adds the prompt and that reply to the open conversation (or a new one).
- **Try it:** run it, then set both sets to the same values and run again with the same seed: the two replies are identical, which shows the seed is applied.

### 5. Speed benchmark

- **Purpose:** tell how fast the model runs on this particular computer, with a fixed prompt and fixed settings (temperature 0, 96 tokens) so runs can be compared. Upstream has no such report ([#1371](https://github.com/janhq/jan/issues/1371), closed as not planned).
- **Use:** **Speed benchmark** (Model panel) → **Run benchmark**. A row is added to a table: time, first-token delay in ms, generation speed in tokens/s, tokens and CPU cores. A line summarises the runs (best, typical, and how long a 500-token reply takes here). The history is saved by the backend; **Clear history** empties it.
- **Try it:** press **Run benchmark** twice; two rows appear, and they are still there after reopening the app.

### 6. Search inside message text

Search finds conversations whose *messages* contain the text (upstream's search only looks at titles), shows how many matched (*Found N for "…"*) and shows the matching text under each hit. Try it: search for a word that only appears in a reply.

## Assistant (总管) support

### The assistant can operate the app

Every control is a native element with a name: buttons (icon buttons have `aria-label`s such as *Delete conversation: <title>*), a labelled text box for each parameter plus a labelled slider, checkboxes, tables with headers, lists and regions with names. Messages are named (*Assistant, message 4*). Conversations that have no title are named *New conversation N*, so each is distinct. Dialogs use `role="dialog"`, and everything behind an open dialog is made inert so only the dialog can be operated. Loading, generating, saved settings, exports and errors are written as text in `role="status"` lines, including a persistent *Model state: …* line. Values typed into the parameter fields are applied before a message is sent.

<details>
<summary><b>Evidence: runs with the real assistant (screenshots)</b></summary>

**Tried with the real assistant.** In a Dopame OS x86_64 guest (the 2026-11-22 image, under QEMU/KVM) with a model service configured for the assistant (GLM-4.7-Flash through the OpenAI-compatible settings), I asked in plain English: *load Jan's model, send "hello" and tell me the reply*. The assistant opened Jan, found the message box and the Send button by their names, sent the message, waited for the streamed answer and reported it, including the token statistics from the *Model state* and status lines. Nothing in the app was changed for this; it works on the semantics above.

| Jan after the assistant's request | The assistant's report |
| --- | --- |
| ![Jan with the new message and its streamed reply](docs/assistant-real-jan.png) | ![The assistant's answer](docs/assistant-real-reply.png) |

A second run covered the session and parameter features: the assistant created a conversation, opened the rename dialog and typed the title, then saved it as "Trip plan", set the temperature field to 0.2 (the status line reads "Temperature set to 0.2, takes effect on the next message") and reported the two conversations in the list. Jan was not changed for this either. The model service is a free tier reached through a flaky network, so some runs ended with the assistant's own "inference busy" message; the steps that completed are what the screenshots show.

| Renamed to "Trip plan", temperature 0.2 | The assistant's report |
| --- | --- |
| ![Jan after the rename and temperature change](docs/assistant-real-rename-temp.png) | ![The assistant's report](docs/assistant-real-report2.png) |

A third run, with the assistant's model switched to MiniMax-M4 (also through the OpenAI-compatible settings, which answered without the "inference busy" interruptions of the free tier), covered the two features left: the assistant clicked the message box, typed "Say hi", pressed Send and waited; the reply streamed and it reported the text and the token statistics ("16 tokens, 16.3 tokens/s, with the Qwen2.5 0.5B Instruct model"). Then it deleted the conversation "Say hi in three words" with its delete cross, checked the name, and reported that only "Trip plan" remains (the status line reads "Deleted “Say hi in three words”.").

| Send a message | Delete a conversation |
| --- | --- |
| ![Jan after the assistant sent Say hi](docs/assistant-real-send.png) | ![Jan after the assistant deleted a conversation](docs/assistant-real-delete.png) |

With this, each core feature has been done at least once by the real assistant: load the model, send a message (streamed reply), create, rename and delete conversations, and change a parameter.

</details>

### The assistant can call the app

`acde.config.jsonc` declares 19 actions (generated from `src/action-defs.js` by `bun scripts/gen-actions.js`); `src/actions.js` answers them with the same functions the buttons use, so whatever the assistant does is visible in the window. Arguments are validated before anything runs, and errors come back as `{error: {code, message}}`.

| Core feature | Actions |
| --- | --- |
| Bundled model, load it | `get_status`, `list_models`, `load_model` |
| Send a message, streamed reply | `send_message` (optional `threadId`, `newThread`, `temperature`, `top_p`, `max_tokens`; stops if the call is cancelled) |
| Create, rename, delete conversations | `list_conversations`, `get_conversation`, `create_conversation`, `rename_conversation`, `delete_conversation`, `delete_conversations` |
| Change parameters | `get_parameters`, `set_parameters` |
| New features | `export_conversation`, `import_conversation`, `list_templates`, `use_template`, `save_template`, `compare_parameters`, `run_speed_benchmark` |

<details>
<summary><b>Evidence: actions in the Dopame OS guest, and the assistant calling them (screenshots)</b></summary>

**Tried on a real system.** The first Dopame OS image I had (2026-11-22) had no manager side for app actions. On the image of 2026-12-03 (`dopameos-20261203T130147Z`, x86_64, under QEMU/KVM) it exists, and I ran the actions the way the system calls them, through the system agent (`acdev action jan <name> --session vm`):

| Step | Result |
| --- | --- |
| `get_status`, `load_model` | the model is loaded, `alreadyLoaded: true` on the second call |
| `send_message {"text":"Say hi in three words.","newThread":true}` | reply `Hi there!`, 3 tokens, 15.85 tokens/s, in a new conversation that shows in the window |
| `create_conversation`, `rename_conversation` | a conversation `Scratch` becomes `Trip plan` |
| `set_parameters {"temperature":0.2}`, `get_parameters` | the window reads "Temperature set to 0.2, takes effect on the next message" |
| `delete_conversation` | the system asks for approval first (it is declared `destructive`, see the second picture below); after *Allow*: `deleted: 1` |

![The system's tool list for the app jan](docs/system-tools.png)

The system lists the app as `jan` with its actions as tools (`jan.get_status`, `jan.send_message`, …) and the descriptions from the declaration. The picture below is the approval the system showed for `delete_conversation`: app, action and risk kind.

![Approval for delete_conversation](docs/action-approval.png)

Then I asked the assistant itself, in plain English and without saying how: *Use the Jan app to send the message: Say hi in five words. Then tell me the reply and which conversations Jan has.* (MiniMax-M4 as the assistant's model). It sent the message in Jan's open conversation, reported the reply (*Hello there!*) and listed the two conversations with their message counts, which matched the window.

![The assistant's answer](docs/assistant-real-actions.png)

**Rename, parameters, send and delete in plain English.** A further run on the same image, with MiniMax-M4 again, used no hints about the actions: *In Jan: create a conversation called Trip plan, rename it to Holiday, set the temperature to 0.3, then tell me the conversation list and the temperature you read back.* and then *In Jan, send the message Say hi in three words. to the Holiday conversation and tell me the reply. Then delete the Holiday conversation and confirm with the conversation list.* The system's log shows the assistant calling `create_conversation`, `rename_conversation`, `set_parameters`, `get_parameters`, `list_conversations`, `send_message` and `delete_conversation`; the delete waited for my approval (picture below), and afterwards the list was empty. The assistant reported the temperature it read back (0.3) and Jan's reply (*Hello!*).

This run found a real problem, which is fixed: the first attempt to change the temperature failed twice, because the assistant passed the number as text (`"temperature":"0.3"`) and the system refuses a call whose arguments do not match the declared schema before the app sees it. The schemas now accept a number or a numeric string for every numeric argument; the page turns the text into a number before it validates (`coerce` in `src/actions.js`), and text that is not a number (`"hot"`, `""`) is still refused with `bad_args`. It is covered by a unit test and by an end-to-end test.

| The system asks before the deletion | The assistant's report |
| --- | --- |
| ![Approval for delete_conversation, asked for the assistant](docs/natural-delete-approval.png) | ![The assistant's report: reply, deletion, empty list](docs/natural-final-reply.png) |

</details>

Try them with acdev 1.2.3-ces.2 (the window can be hidden with `--headless`):

```sh
acdev dev
acdev action jan load_model
acdev action jan send_message '{"text":"Give me one short tip for learning Python.","newThread":true}'
acdev action jan set_parameters '{"temperature":0}'
acdev action jan use_template '{"name":"Translate","values":{"language":"French","text":"Good morning"},"send":true}'
acdev action jan export_conversation '{"threadId":"<id from list_conversations>"}'
```

The recording below was made this way: each step is one `acdev action` call, and the window changes as the call runs. (It is driven by `acdev action`, which calls the app the way the assistant does; it is not a recording of the Dopame OS assistant itself.)

![The app driven through its declared actions](docs/assistant-demo.gif)

## Tests

<details>
<summary><b>Test details</b></summary>

Two kinds, both run from the project folder.

- `bun test` (also in CI): the pure functions (export and import formats, templates, action arguments, texts in both languages) and the backend (conversations, settings, templates, benchmark history, byte ranges of the model file), in 37 tests, a few seconds.
- `acdev test` (`e2e/jan.e2e.ts`): 18 end-to-end tests that start the real app in the acdev runtime, one fresh app per test (empty storage), and drive it like a person or the assistant would. About 100 seconds on a 4-core machine, the model loads in about 2 s. They check:
  - the window: first state, narrow window (360 px) and dark mode, Chinese texts when the system language is Chinese;
  - core features: the bundled model is shown and loads; a message gets a reply that grows while it is written (watched with a MutationObserver), with its statistics; the conversation is titled and kept after a reload; create, rename (from the header and from the list, with Cancel) and delete (with Cancel); parameters typed or set by the assistant (numbers may come as text) are clamped, saved, shown again after a reload, and applied (temperature 0 gives the same reply twice, max tokens limits the reply, the next reply shows the temperature used); Stop ends a reply, also while the model is still loading; Shift+Enter adds a line;
  - new features: search in message text, selecting several conversations to export or delete, export and import (list of exported files, a file picked by hand, a file that is refused), templates (sample templates, write, fill with a live preview, insert, edit, delete), compare (same sets with the same seed give the same reply, keep one), speed benchmark (history, clear);
  - the assistant: all 19 declared actions are called, in one test that fails when an action of `src/action-defs.js` is left out, and after each one the window shows the same state; wrong calls (unknown or missing arguments, wrong types, missing conversations or templates, a file that is not a conversation) get a clear error code and change nothing; the actions in `acde.config.jsonc` are the ones in `src/action-defs.js`.

  The `End-to-end tests` workflow runs them in CI too (it installs the libraries the runtime links against and the software Vulkan driver, since a runner has no GPU; a failing test is run once more, and what it left is kept as an artifact). Run a part with `acdev test -t "templates"`, or watch it with `--headed`. The two destructive actions (`delete_conversation`, `delete_conversations`) ask the user for approval on Dopame OS; on the development machine there is no system assistant to ask (the answer says `approved: false`), so the tests call them directly and check that they are declared `destructive`. What the approval looks like on Dopame OS is in "Tried on a real system" above.

</details>

## Independent review

Four reviewers each worked on a read-only copy of the code with a checklist taken from open review skills: [zrack/security-audit-skill](https://github.com/zrack/security-audit-skill) (evidence first, a severity and a confidence for every finding, say what was not covered), [tmthang86/testing-skills](https://github.com/tmthang86/testing-skills) ("false greens": tests that pass while proving nothing) and [saizul/testing-qa-skills](https://github.com/saizul/testing-qa-skills) (coverage gaps, mutation checks). Two looked for security and robustness problems, two for weak tests. Every finding was read in the code (and, where cheap, reproduced with a small script) before it was fixed. (The skills themselves were not installed; only their method was used.) There is no `innerHTML`, `eval` or markdown renderer in the page, and no key or token in the repository; the reviewers looked for both.

| Found | Fixed |
|---|---|
| A store file that could not be read was replaced by an empty one at the next save, so every conversation was lost | The file is kept as `jan-store.damaged-*.json` and a line says so in the log |
| One conversation without `messages` in the store made the whole list fail with an error | Conversations that cannot be used are left out (and the original kept); the rest load |
| `meta` of a message was stored as it came, of any size and shape | Only the numbers and flags the page writes are kept |
| Names every object has (`constructor`, `__proto__`) slipped through the strict argument check and `?lang=constructor` gave an error | Only the object's own names count |
| Exporting to Markdown and importing again could turn a line `## You` in a title or message into extra, forged messages | The title is one line, and such lines in a message are escaped and restored on import |
| A benchmark with `null` or an empty text stored 0 | Only real numbers are stored |
| Changing or deleting an unknown template filled the store with the English sample templates | An unknown id changes nothing |

**The tests were checked by breaking the code.** 21 deliberate bugs (an inverted filter, a wrong limit, a dropped check ...) were put in one at a time: the old tests noticed **5**. After adding 18 tests (37 in all; each one starts its own backend on an empty folder, so none depends on another), the 15 bugs tried again are all noticed. One test that skipped its own assertions when a function was missing now fails instead.

**Seen and not changed:** no *Origin* check on the local API (whether another web page can reach the backend depends on the runtime, which this review could not see); picking a very large file to import is read whole; the *Compare* prompt is not shortened like a chat message is; the number of conversations is not limited; the model's SHA-256 is recorded but only its size is checked when it loads. The review did not run the model and did not read the runtime or the vendored WebAssembly engine.

## Known issues and differences from upstream

- **One small model.** The app bundles Qwen2.5 0.5B Instruct (Q4_0). Its answers are short and often simple; it is chosen so that the whole package works offline inside 1 GiB. Upstream can download and run many models; this port cannot add models.
- **Speed.** llama.cpp runs as single-threaded WebAssembly in the page: about 10–16 tokens/s on the machines tested. The *Speed benchmark* shows the number for your computer.
- **Context.** The model reads at most 2048 tokens; in a long conversation the oldest messages stay in the conversation but are left out of what the model sees (the status line says so).
- **No cloud providers, agents or tools.** Upstream's remote providers, MCP servers and agent features are not part of this port.
- **Where data lives.** On the Dopame OS guest tested here the folder the runtime calls the app's data directory (`ACDE_APP_DATA`) is memory-backed in the app sandbox, so the backend (`src/datadir.ts`) reads `/proc/self/mountinfo` and uses the app's private folder (`~/.local/share/acde/files/jan`) instead when the data directory is in memory. On `acdev dev` nothing changes. Conversations kept by an earlier version that lived in the memory-backed folder are gone; there are none to migrate.
- **The assistant tests used outside model services.** The real-assistant runs above used GLM-4.7-Flash and MiniMax-M4 through the OpenAI-compatible settings; the free tier was sometimes busy, which is why some runs show the assistant's own "inference busy" message.
- **Memory.** About 650 MB while the model is loaded; two copies of the page's biggest buffers would not fit, which is why the model is read from the backend in small ranges.

## Development

Needs acdev 1.2.3-ces.2 (the version the Star Hunter guide names; <https://dl.0x00.community/ces/acdev/ces-2/install.sh>).

```sh
bun install
acdev dev                      # run with live reload
acdev check && acdev build
bun test                       # pure functions (formats, templates, action arguments) and the backend
acdev test                     # end to end: the real app, window and assistant actions
bun scripts/gen-actions.js     # after changing src/action-defs.js
```

## AI tools used

Claude (Anthropic) assisted with research, coding and testing of this port. GLM-4.7-Flash (Zhipu AI) and MiniMax-M4 (MiniMax) were the models behind the Dopame OS assistant in the tests described above.
