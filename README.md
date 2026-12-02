# Jan on Dopame OS

[Star Hunter](https://0x00.community/zh-CN/events/star-hunter/) entry: a Dopame OS port of [janhq/jan](https://github.com/janhq/jan), a local, offline ChatGPT-style assistant.

- **Upstream:** janhq/jan, `web-app` 0.7.6 (commit `49a84bd`, 2026-11-18), Apache-2.0. The upstream license applies to this port; see `LICENSE` notes below.
- **Bundled model:** Qwen2.5 0.5B Instruct, Q4_0 GGUF (428.7 MB), Apache-2.0, from <https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF>.
- **Inference engine:** llama.cpp compiled to WebAssembly, via [wllama](https://github.com/ngxson/wllama) 4.0.0 (MIT), vendored in `src/vendor/wllama/`.

## What was changed, and why

Jan is a Tauri app: a Rust process manages models, runs a llama.cpp server and stores conversations, and a React page talks to it over Tauri IPC. This port keeps Jan's shape and moves each part somewhere Dopame OS can run it on a clean machine:

| Jan (Tauri) | This port |
| --- | --- |
| Rust core: model management, conversation storage, settings | `server.ts`, a Bun backend. The page calls it with same-origin `fetch('/api/...')`. Data lives in the app data directory (`ACDE_APP_DATA`). |
| llama.cpp server process (native binary) | llama.cpp as WebAssembly inside the page (`src/engine.js`). No native binary is shipped, so it does not depend on the CPU architecture or on extra programs. |
| Models downloaded from Hugging Face | One small model bundled in the package, stored as 90 MB byte chunks (`public/models/*.part0…4`, GitHub rejects files over 100 MB). The page joins them in order; the joined file's size is checked against the catalog (`src/catalog.js`, which also records the SHA-256 of the original file). |
| React `web-app` with Tauri plugins | A small page (`index.html`, `src/`) with the same layout: conversation list, chat, model and parameter panel. It only uses standard web APIs and `acde:fs`. |

Changes to third-party code, both in `src/vendor/wllama/index.js` (see `PATCH.md`): the Dopame OS runtime cannot `postMessage` a compiled `WebAssembly.Module` to a Worker, so the wasm bytes are sent instead and compiled in the Worker. The model is loaded from memory, because the runtime's Workers have no OPFS.

Other adaptations: `confirm()`/`prompt()` do not work in this runtime, so delete and rename use in-page dialogs.

## Services and how they talk

Nothing is installed on the machine and nothing needs a network.

- **Backend** (Bun, bundled by `acdev build`): REST on `/api/*` (models, settings, conversations, messages), JSON file storage.
- **Inference**: runs in a Web Worker of the page (wllama). The backend does not talk to it.

## Core features and how to check each one

1. **See the bundled model and load it.** The right panel shows *Qwen2.5 0.5B Instruct, Q4_0 · 429 MB · Apache-2.0, Bundled with the app*. Press **Load model**. The status line goes through *Loading model… part n of 5*, then *Model loaded: Qwen2.5 0.5B Instruct. Ready to chat.* and the button disappears.
2. **Send a message and watch the reply stream in.** Type in **Message**, press **Send** (or Enter). The reply appears word by word; **Stop generating** appears while it runs. When it finishes the status line says *Reply finished: N tokens, X tokens/s* and the reply shows the parameters it used. If the model is not loaded yet it is loaded first.
3. **Create, rename and delete conversations.**
   - **New conversation** creates one (the first message names it).
   - The pencil button *Rename conversation: …* (or **Rename** above the chat) opens a dialog; change the title and press **Save**.
   - The cross button *Delete conversation: …* asks for confirmation; **Delete** removes it permanently.
   - Conversations survive closing and reopening the app.
4. **Change temperature and other parameters; they take effect.** In **Parameters** set **Temperature** (number or slider), **Top P**, **Max tokens** or **System prompt**. The status line confirms (*Temperature set to 0. It applies to the next message.*) and the next reply is generated with it; each reply shows the values it used. Check: with temperature 0 the same prompt gives the same text twice; with temperature 2 it varies.

## New features beyond upstream

1. **Export a conversation as Markdown** (**Export as Markdown**): writes `Jan/<title>-<id>.md` into Documents and reports the path.
2. **Search conversations** (search box above the list): matches titles and message text.
3. **Per-reply statistics**: every reply shows the temperature, top P, token count and speed used for it.
4. **Editable system prompt** that is saved and applied to later messages (Parameters panel).

## Accessibility for the assistant

All controls are native elements with names (icon buttons have `aria-label`s), dialogs use `role="dialog"`, and state changes (loading, generating, errors, saved settings) are written as text in `role="status"` regions.

## Development

```sh
bun install
acdev dev      # run with live reload
acdev check && acdev build
```

## AI tools used

Claude (Anthropic) assisted with research, coding and testing of this port.
