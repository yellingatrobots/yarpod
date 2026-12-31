# web

A page in Blood: the program is a state, `draw` gives the whole page as a value, `on` takes in what happened. `diff` finds what changed, and `js/page.js` carries it out. There is no other JavaScript than that file and what a page puts in `host` (questions to the server or the shell, media, canvas).

- `src/node.blood`: elements, attributes, messages. `src/diff.blood`: what changed. `src/bridge.blood`: `App`, `Event`, `Ask`, `start`, `event`.
- `demo/demo.blood`: the smallest program that uses all of it.

```sh
blood test web
# With wasm-ld on PATH (or set WASM_LD to its absolute path).
BLOOD_WASM_LD="$PWD/../ui/wasm-ld" blood build web.demo --target wasm32-unknown-unknown --emit cdylib --release -o out/demo.wasm
node test/browser.mjs          # needs chromium
```
