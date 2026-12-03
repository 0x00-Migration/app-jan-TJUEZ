# Vendored: @wllama/wllama 4.0.0 (MIT, see LICENSE)

Source: https://github.com/ngxson/wllama (npm `@wllama/wllama@4.0.0`, `esm/index.js`).
The prebuilt `wllama.wasm` in `public/wasm/` comes from the same package.

Local changes (two text replacements in `index.js`), needed because the Dopame OS runtime cannot
`postMessage` a compiled `WebAssembly.Module` to a Worker:

1. Main thread (`moduleInit`): send the wasm bytes (`fetch(wasmPath).arrayBuffer()`) to the worker instead of the compiled module.
2. Worker code (`instantiateWasm`): `WebAssembly.instantiate(bytes, imports).then((r) => onSuccess(r.instance, r.module))`.
3. Worker code (`READ_CHUNK`): reads from the model file are served in pieces of at most 8 MiB instead of 32 MiB. Each piece is
   copied a few times while it travels to the worker, and an app on Dopame OS may use 1 GiB in all.
