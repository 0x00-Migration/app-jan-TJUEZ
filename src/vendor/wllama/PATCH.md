# Vendored: @wllama/wllama 4.0.0 (MIT, see LICENSE)

Source: https://github.com/ngxson/wllama (npm `@wllama/wllama@4.0.0`, `esm/index.js`).
The prebuilt `wllama.wasm` in `public/wasm/` comes from the same package.

Local changes (two text replacements in `index.js`), needed because the Dopame OS runtime cannot
`postMessage` a compiled `WebAssembly.Module` to a Worker:

1. Main thread (`moduleInit`): send the wasm bytes (`fetch(wasmPath).arrayBuffer()`) to the worker instead of the compiled module.
2. Worker code (`instantiateWasm`): `WebAssembly.instantiate(bytes, imports).then((r) => onSuccess(r.instance, r.module))`.
