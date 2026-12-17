## Done

- **Server** (`src/server/art.ts`, routes in `app.ts`):
  - `POST /api/art/:kind/stills` starts a `stills` job of kind `cover` or `thumbnail`, with the prompt as written and the same result shape as a slot's.
  - `POST /api/art/:kind/pick` scales the candidate with ffmpeg (fill, then centre crop) and files it in `ASSETS/episodeNN/` as `podcast_cover.png` (3000x3000) or `video_thumbnail.jpg` (1280x720). A taken name gets `_2`, `_3`; nothing is replaced.
  - A pick is taken only from `yarpod/generated`: 403 for a file elsewhere, 404 for none, 400 for a non-picture.
  - `GET /api/art` names the filed file of each kind written last.
- **Interface** (`src/ui/art.ts`): an "Art" header button beside "Starting point" opens a panel with Cover and Thumbnail parts. Each has the filed picture and its path, a prompt with Enhance and Undo, "Generate 3", and the candidates with a refusal or failure in its place. Clicking a candidate files it.
- **The prompt lives in the page only**; a reload empties it. Keeping it needs a decision kind, outside my paths.
- "Generation" in `docs/design/api.md` documents the three routes.

## Evidence

- `nix develop -c pnpm check` on the final commit: `Test Files 62 passed (62)`, `Tests 609 passed | 6 skipped (615)`; typecheck, oxlint and prettier clean.
- `test/server/art.test.ts` (8 tests) covers the three cases the brief names, a property on the naming, and the real scaler on an ffmpeg-made picture. With the pick root widened to the state folder, the refusal test failed (`expected 200 to be 403`); restored, it passes.
- `test/ui/art.test.ts` (3 tests) covers the candidates' markup.
- Real server on a scratch episode 29 and scratch library (port 4962), headless Chromium over the DevTools protocol:
  - one real cover request with the authorized prompt returned three 1254x1254 pictures in 56 s, no refusals;
  - picking the first filed `ASSETS/episode29/podcast_cover.png`; ffprobe says `png,3000,3000,rgb24`;
  - the show played throughout (clock 00:03:17 to 01:02:03) with the panel open, and there were no console errors;
  - a pick of a real-library path answered 403.
- Screenshot looked at and committed: `test/ui/screenshots/chromium-art.png`.
- My server (pid 1561146) is stopped and its lock released; the servers on 4950, 4951 and 4931 are still listening.

## Contract

- `src/generate/index.ts` files only under `GFX` and `BUMPERS` and does not export its numbering, so the filing and numbering for the `ASSETS/episodeNN/` root are restated in `src/server/art.ts`.
- `GenerateDeps` gained `scaleStill`, so tests can stand in for ffmpeg.
- `docs/design/api.md` is frozen except "Generation"; the UI's types for these routes live in `src/ui/art.ts`.

## Not done

- Enhance and Undo in the panel were not exercised in the browser, because Enhance is a model call and was not authorized. It sends `target: "still"`, which I did not check suits a cover.
- No thumbnail was generated or filed for real; its 1280x720 JPEG is verified only by the scaler test.
- No reference images or title text are sent: the prompt alone, as the brief says.
- Each pick files a new numbered file. The panel disables a filed candidate, but the server does not deduplicate.
- Scratch left at `/tmp/yarpod-art-KWh3aH`.

## Commits

```
05d348b ui: a screenshot of the Art panel with a cover filed
242ac5f ui: an Art panel for the podcast cover and the video thumbnail
3f34097 server: the podcast cover and the video thumbnail, asked for and filed
```
