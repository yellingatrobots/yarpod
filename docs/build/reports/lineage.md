## Done

1. **Keys.** `←` `→` step one frame and repeat while held; `↑` `↓` go to the previous and next decision; `V` switches views. `,` `.` `[` `]` stay. The map moved to `src/ui/keys.ts`; the help dialog and the frame-step hints name the same keys.
2. **Cover.** `POST /api/art/cover/pick` files a PNG with no ffmpeg filter, at the candidate's size. The thumbnail stays a 1280x720 JPEG.
3. **Art decision.** Kind `art`, id `art`, parsed, derived to nothing. The Art panel reads and writes it, creating it on first use. It is not listed and `↑` `↓` skip it. Applying a proposal keeps it.
4. **Event log.** One line each for `stills`, `video`, `bakeoff`, `enhanced`, `art-filed`, `voice-over` and `rendered`, on success and failure. A log that cannot be written fails the job or answers 500. `docs/design/api.md` has "The event log".

## Evidence

- `nix develop -c pnpm check` on the final commit: `Test Files 64 passed (64)`, `Tests 637 passed | 6 skipped (643)`; baseline was 609. It passed after each part; the last commit only adds the screenshot.
- Each new test was seen failing first, with one exception: the Learn test passed at once, because `differences` only reads the four proposer kinds.
- Headless Chromium against a real server on a scratch copy of ep29 and a scratch library, port 4975:
  - typed a cover prompt: revision 15 → 16, the rail count stayed 12 of 13 decisions;
  - reload: the prompt was still in the box;
  - `→`: clock `00:00:00` → `00:00:01`, `←` back; no movement inside the text box;
  - `↓ ↓ ↑`: `cold-open` → `show` → `cut-10058` → `show`;
  - `V`: review board with `?view=review`, and back;
  - no console errors.
- Screenshot looked at: `test/ui/screenshots/chromium-art-kept.png`.
- Server stopped and its lock gone; 4950 and 4951 still answer 200.

## Contract

- `docs/design/decisions.md`: assumed item 10 and item 17 still say 3000x3000 and "prompts are not kept".
- `HANDOFF.md` still lists "kept art prompts" as not built.
- `GLOSSARY.md` and `docs/design/modules.md` were not checked for the art decision or the new files `src/server/lineage.ts` and `src/ui/keys.ts`.
- No complexity ceiling in `.oxlintrc.json` was raised.

## Not done

- Enhance and Undo in the Art panel were not exercised in the browser (model call).
- No generation ran on the real server, so the new log lines are shown only by tests with stand-ins.
- The `voice-over` failure line is untested. A recording abandoned at the limit, by podio dying or by the server closing leaves no line.
- Whether a colour profile survives the cover's re-encode was not checked; it is not a byte copy.
- Scratch left at `/tmp/yarpod-lineage-epmhem`.

## For review

- Added beyond the brief: no other decision may have the id `art`, so writing the art decision can never replace one that places something.
- Failure lines carry `error` for `bakeoff`, `enhanced`, `art-filed`, `voice-over` and `rendered`; the brief stated this only for stills.
- When the log fails after the work succeeded, the job shows failed although the file exists; the message says where it is.
- "Generate 3" in the Art panel now saves the prompt first and does not start if that save fails.
- `still` in a log line is the path as the browser sent it, so it matches a candidate's `file`.

## Commits

```
060d96d ui: a screenshot of the Art panel with its cover prompt kept across a reload
200226e The event log has a line for everything generated or filed
07aeced Art prompts are kept in an art decision
4f553d9 Art: a cover is filed at the size the candidate was made
4ed0b2c Keys: the arrows step a frame and move between decisions, V switches views
```
