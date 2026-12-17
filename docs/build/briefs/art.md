# Brief: the podcast cover and the video thumbnail

You own: `src/server/**`, `test/server/**`, `src/ui/**`, `test/ui/**`, and
the "Generation" section of `docs/design/api.md`.

The owner's requirement: "Cover and thumbnail can be triggered at any time."
`src/generate` already knows the still kinds `cover` (square) and
`thumbnail` (16:9); nothing serves them and nothing shows them. Build the
smallest thing that does, on the pattern of a slot's stills
(`POST /api/slots/:decisionId/stills` in `src/server/app.ts`, and the slot
inspector in `src/ui/`). Reuse; add no new mechanism.

## Server

- `POST /api/art/:kind/stills`, `kind` is `cover` or `thumbnail`, body
  `{ prompt: string; count?: number }`: `{ job }`, a `stills` job whose
  result has the shape a slot's stills job has. The prompt is the owner's,
  used as written.
- `POST /api/art/:kind/pick`, body `{ still: string }`: file the chosen
  candidate in the library as the show always has: `podcast_cover.png`
  (scaled to 3000x3000) and `video_thumbnail.jpg` (1280x720) in
  `ASSETS/episodeNN/`. Never replace a file: when the name is taken, the
  next free one is used (`podcast_cover_2.png`). The still must be one of
  this episode's generated files. The answer is `{ file: string }`.
- `GET /api/art`: `{ cover: string | null; thumbnail: string | null }`, the
  newest filed file of each kind.

## Interface

A header button "Art" beside "Starting point", opening a panel with two
parts, Cover and Thumbnail. Each: the filed picture if there is one, a
prompt box with Enhance and Undo as a slot's still prompt has, "Generate 3",
the candidates (a refusal or a failure shown in its place, as for a slot),
and a click on a candidate to file it, then the path it was filed at. It
works while the show plays and whatever is selected. The prompt lives in the
page only; say so in your report (keeping it needs a decision kind, which is
outside your paths).

## Check

`nix develop -c pnpm check` passes. Tests with the stand-ins: the job asks
for the right kind; a pick is filed under the right name and size class and
never replaces a file; a still from outside the episode's generated files
is refused. In headless Chromium, against a real server on your own scratch
copy of an episode and your own scratch library (links to the real
library's `MX`, `opening_sequence.mp4`, `closing_credits.mp4`,
`CHARACTER_REF`, and an empty `ASSETS`; never the real library, which is
read-only; `~/.cache/yarpod/research/ui2/ep29` is open in another server, so
copy its `yarpod/decisions.json` and link its media as the report of the
last brief describes in `docs/build/reports/last.md`): one screenshot of the
panel, looked at. Authorized: one real stills request for the cover (three
alternates through Codex), with the prompt "The two hosts as plush toys
yelling at a small confused robot"; pick one and confirm the filed file is
3000x3000. Stop your server when done.

Budget: 22 minutes. If the interface is not done by then, stop with the
server part committed and say what is missing.
