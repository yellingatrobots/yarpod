## Done

- Added voice-over controls to segment and closing slots: microphone picker, Record/Stop with elapsed clock, take duration, playback, removal, and dialog-free retakes. Stop remains accessible when navigating away.
- Added Learn beside Starting point. It runs without interrupting playback and presents corrections, a highlighted instruction diff, reasons, optional replay comparisons, Accept, Dismiss, and an empty-result state.
- Added six regression tests and six inspected browser screenshots.

## Evidence

`nix develop -c pnpm check` — passed on the final commit:

```text
Test Files  53 passed (53)
     Tests  496 passed | 6 skipped (502)
  Duration  33.94s
```

`node /tmp/tmp.xI7b737CJ1/browser.ts <chromium|firefox> [review|overlap]` — passed in both engines against the real episode 29 server on port 14953, with canned recording and Learn responses.

| Check | Chromium | Firefox |
|---|---:|---:|
| Preview advancement | 1.54 s | 1.49 s |
| Advancement during Learn | 1.46 s | 1.68 s |
| Take playback | Passed | Passed |
| Local WAV playback | Passed | Passed |

Verified retakes, closing-slot removal, microphone failure recovery, Learn acceptance conflicts, empty results, and simultaneous recording and Learn completion. Inspected all six committed screenshots.

`GET /api/state` and `GET /api/jobs` — revision 9, 79,732 frames, no real jobs.

`git diff --cached --check` — passed. `git status --short --branch` — clean.

## Contract

**The server rejects prepared WAV files.** `src/server/files.ts` excludes `.wav` from `MEDIA_TYPES`, although voice-over preparation produces WAVs. The interface requests `/api/file` first and offers local playback of the named file on failure.

## Files changed

- `src/ui/{api,app,inspector,jobs,learn,slots,view,voice}.ts`
- `src/ui/index.html`, `src/ui/tools.css`
- `test/ui/voice-learn.test.ts`
- `test/ui/screenshots/{chromium,firefox}-{recording,take,learn}.png`

## Not done

Automatic playback of real server-produced WAVs requires the server change above.

## Not verified

Live recording, real Learn execution, and instruction replacement were deliberately not performed. No paid or generative calls.

## For review

Allow `.wav` as `audio/wav` in the server’s existing restricted media-file route to enable one-click playback of prepared takes.

## Commits

```text
1e595e2 ui: record slot voice-overs and review Learn drafts during playback
```
