## Done

Renamed Hit to Sting and Slide to Position throughout the editor and tests. H still places the sting; S opens the script. Timing and test meaning unchanged.

## Evidence

- `nix develop -c pnpm check` — committed HEAD passed: 88 files, 884 tests, 6 skipped.
- `node /tmp/tmp.y9cwItkiXH/browser.ts {chromium,firefox} shots` — passed. Inspected all four screenshots; both terms visible.
- `node /tmp/tmp.y9cwItkiXH/browser.ts firefox edit` — H, S and T passed.
- Server stopped; port and lock released.

`grep -rniw hit src test`

```text
src/ui/voice.ts:223:          // podio can exit (or hit its limit) before Stop, even before the POST returns.
src/render/cache.ts:36:async function hit(path: string): Promise<boolean> {
src/render/cache.ts:107:  if (await update(dir, () => hit(path))) return 0;
grep: test/ui/screenshots/firefox-recording.png: binary file matches
grep: test/ui/screenshots/chromium-take.png: binary file matches
test/render/cache.test.ts:35:it.each(["chunk", "still"])("keeps a recently hit %s when writing the other kind", async (kind) => {
```

`grep -rni slide src test`

```text
src/ui/keys.ts:17: * What each key does outside a text box, a select or a slider, where keys keep
test/core/derive.test.ts:755:    // The offset slides it: at the first frame of the bumper, and on past its end at 1110.
```

## Files changed

21 files under `src/**` and `test/**`.

## Contract

- `docs/design/bumper-audio.md:119,146` omits `sting`.
- `GLOSSARY.md:38` should say position in the slot, covering the closing too.
- `docs/design/api.md:111` still says lanes.

## Not done

No outstanding implementation. No recording or model calls.

## Not verified

Six baseline skips.

## For review

Contract corrections above.

## Commits

`50ad8a3` — Sting and Position. Clean worktree.
