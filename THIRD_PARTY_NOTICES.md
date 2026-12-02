# Third-party notices

This port bundles the following works. Their licenses apply to them; `LICENSE` is the upstream Jan notice (Apache-2.0, Copyright 2025 Menlo Research).

| Component | Where | License |
| --- | --- | --- |
| [janhq/jan](https://github.com/janhq/jan) (`web-app` 0.7.6, commit `49a84bd`): the layout, concepts and wording this port follows | whole app | Apache-2.0, Copyright 2025 Menlo Research (`LICENSE`) |
| [wllama](https://github.com/ngxson/wllama) 4.0.0, patched as described in `src/vendor/wllama/PATCH.md` | `src/vendor/wllama/`, `public/wasm/wllama.wasm` | MIT (`src/vendor/wllama/LICENSE`) |
| [llama.cpp](https://github.com/ggml-org/llama.cpp), compiled to WebAssembly inside wllama | `public/wasm/wllama.wasm` | MIT, Copyright (c) 2023-2026 The ggml authors |
| [Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct) in GGUF Q4_0 from [Qwen/Qwen2.5-0.5B-Instruct-GGUF](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF), split into byte chunks without other changes | `public/models/` | Apache-2.0, Copyright Alibaba Cloud (Qwen team) |
