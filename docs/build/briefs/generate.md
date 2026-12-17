# Brief: generate (stills and video for the show's slots)

You own: `src/generate/**` and `test/generate/**`.

## What the owner asked for, in his words

> I'll do the initial prompt. yarpod should show me the setup (i.e. the topic
> of the section and a few bullet points of what was discussed. Then I write
> the image prompt. I do like having three alt images to choose from. for
> video gen, i will provide a prompt and yarpod allows me "enhance" it.

> NO. Always start with codex for image generation. satire framing for sure.

> For any model picker give an indicator of gating.

> bakeoff i should be able to toggle any models i want.

> I have a comfy cloud pro plan. also don't be afraid to use good video
> models here.

Satire of public figures is a core use of this show (see `AGENTS.md`).

## What exists to port

- `/home/jshlyd/etc/ai/skills/yelling-at-robots/scripts/codex_image.py`:
  how a still is generated today through `codex exec`, where the image
  lands, how a reply is read. `references/stills.md` and
  `references/bumper.md` beside it hold the show's prompt scaffolds for a
  cover, a thumbnail and a bumper seed, and
  `scripts/yar_paths.py` the rules for filing results in the library.
- `/home/jshlyd/tech/yarpod/prototypes/bakeoff/`: `catalogue.json` (19 video
  models, each with its graph, durations, price formula and gate, all
  verified against Comfy's live node list) and `bakeoff.mjs` (the Comfy
  client: upload, submit, poll, download, cancel; the credit ledger with a
  cap; the run loop). Its report is
  `/home/jshlyd/tech/yarpod/docs/research/17-bakeoff-harness.md`. Its upload,
  submit, poll and download path has run for real and worked.

## Shape

- `stills.ts`: `generateStills`: one prompt, optional reference images, a
  kind (`bumper`, `closing`, `cover`, `thumbnail`) and a count (three by
  default), run through Codex that many times at once, each in its own
  `codex exec`. The prompt is the owner's text inside the show's scaffold
  for that kind, with satire framing: a plain statement that this is
  satirical commentary for a comedy show, fictional and absurd on its face.
  Each result is a file and Codex's one-line reply. A refusal is reported
  with Codex's words, per alternate, and does not fail the others.
- `routes.ts`: the still routes as data, in order: Codex first, always.
  The routes after it (image models on Comfy) are listed with their gates
  and are not implemented; choosing one is an error that says so.
- `catalogue.ts` and `catalogue.json`: the video models, moved in from the
  prototype, with types; for each model its gate (`none`, `anti-deception`,
  `needs-permission`, `blocks-real-people`, `bans-parody`, `unknown`), the
  sentence and source behind it, and its price for a duration.
- `comfy.ts`: the Comfy client in TypeScript, key from
  `COMFY_CLOUD_API_KEY` or `$XDG_CONFIG_HOME/sops-nix/secrets/comfy.env`
  read as dotenv text. The key is never printed, logged or written.
- `video.ts`: `generateVideo`: a model id, a still, a motion prompt and 8
  or 12 seconds to a video file and what the model did (accepted or
  refused, with its words).
- `ledger.ts`: the episode's credit ledger: 211 credits to the dollar, a
  ceiling of 30 dollars unless told otherwise, a reservation before every
  submission, and a refusal before anything is sent when the ceiling would
  be passed.
- `jobs.ts`: jobs in memory with states (queued, running, done, failed,
  refused) and a listener, so the server can report them; stills and videos
  run side by side within limits (five Comfy jobs at once).
- `bakeoff.ts`: one still and prompt through any set of models, through the
  same code as `generateVideo`.
- `filing.ts`: results go into the library the way `yar_paths.py` files
  them (`ASSETS/episodeNN/GFX/<name>.<ext>`, `BUMPERS/<name>.<ext>`, never
  overwriting: `_2`, `_3`).
- `index.ts`: what the server will call.

## Tests

- Pure: the scaffold for each kind, refusal detection on real refusal texts,
  the ledger (property: the sum of reservations never passes the ceiling,
  under any order of reserve, release and refuse), a graph built from each
  catalogue entry has no placeholder left and the stated duration, filing
  never overwrites.
- With stand-ins: a fake `codex` on PATH, a fake Comfy client; a refusal of
  one alternate leaves the other two; a job that passes its deadline is
  cancelled and reported.
- Real calls authorized: at most three Codex image generations in total,
  for one bumper still, to prove the path. Use this prompt of the owner's
  kind: "The NVIDIA boardroom. A giant hand reaches in from Washington,
  picks up the CEO in his black leather jacket like a chess piece, and sets
  him back in the big chair." Look at what comes back with the read tool.
  Submit nothing to Comfy: the bake-off is doing that now.

Budget: 45 minutes.
