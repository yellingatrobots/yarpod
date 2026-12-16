# Scout brief 02: the yelling-at-robots and comfy-cloud skills, and the assets they produced

You are a fact-finding scout. Your report feeds the design of **yarpod**, a
custom editor for producing the *Yelling at Robots* podcast (two hosts, Josh
and Ian, recorded on Riverside, until now edited by hand in Kdenlive from a
template project). The reader of your report is another agent that has NOT
seen anything you read and will make design decisions from your report alone.

The open design questions your facts decide: how much existing code yarpod
can reuse for writing Kdenlive projects and generating media, and what in the
existing skills is out of date.

## Rules

- Read-only. Never modify, move, or delete an existing file. Write scratch
  files only under `SCRATCH` (below); create it if missing.
- No paid or generative calls: do not run `codex`, `claude`, `pi`, or
  anything that submits to Comfy Cloud (the runner's `--dry-run` and
  `models` subcommands are allowed; they spend nothing). No network access.
- Offline unit tests are allowed and wanted; point any output they write at
  `SCRATCH`.
- Every claim carries its evidence: `path:line`, or the exact command with
  the relevant output. Tool facts (flags, formats, versions) come from files,
  `--help`, or output seen in this run, never from memory. Mark anything
  inferred or unchecked as `UNVERIFIED`.
- Report facts. Give an opinion only where a section asks for an
  "assessment", and label it.
- Never print secrets. Do not read or print
  `~/.config/sops-nix/secrets/comfy.env`.
- Your final message is the report, captured verbatim from stdout. Do not
  write the report to a file. Markdown, at most ~2300 words. Open with
  `## Summary`: the 5-10 facts most likely to change a design decision.
- Budget: about 20 minutes of wall time. If something blocks you, state what
  and why in the report and continue with the rest.

SCRATCH=/tmp/yarpod-scouts/02-yar-comfy-skills

## Inputs

- `/home/jshlyd/etc/ai/skills/yelling-at-robots/` (SKILL.md,
  `references/stills.md`, `references/bumper.md`, `scripts/*.py` with their
  tests, `scripts/preview.sh`)
- `/home/jshlyd/etc/ai/skills/comfy-cloud/` (SKILL.md,
  `scripts/comfy_cloud.py`, its test, `resources/*.json`)
- `/home/jshlyd/etc/ai/skills/kdenlive-copilot/` (SKILL.md, FAQ.md): only
  for facts about the user's Kdenlive setup and habits
- History: `git -C /home/jshlyd/etc log --date=short --format='%h %ad %s' -- ai/skills/yelling-at-robots ai/skills/comfy-cloud`
- The media library `/home/jshlyd/sbox/yellingatrobots/`
  (`$YELLING_AT_ROBOTS_LIBRARY`): `ASSETS/episodeNN/`, `VIDEO/`, `GFX/`,
  `MX/`, `CHARACTER_REF/`, plus top-level `bumper.wav`, `bleep_1k_5s.wav`,
  `opening_sequence.mp4`, `hackers_opening_sequence.mp4`,
  `closing_credits.mp4`

## The workflow the skills are supposed to serve (the user's own words, condensed)

Static assets per episode: a podcast thumbnail (plushies) from a prompt plus
reference images in `CHARACTER_REF/plushies`; a YouTube video still with the
title. Editing: (6) generate seed shots for segment intro videos with the
yar skill; (7) generate 8 second segment videos with the comfy skill; (8)
place each at a segment transition; (9) cut in bumper music from the
template; (10) record a transition voice-over (`podio bumper`); (11) generate
a still for the closing credits, usually topical or from a funny moment;
(12) generate a 12 s video from that still with comfy; (13) cut it in over
the outro audio. Stills come from Codex image generation on the command
line. The user says the comfy skill "has not been updated".

## Questions

1. **`yar_assemble.py`.** The exact algorithm that turns the template into
   `epNN.kdenlive`: XML library, which elements it creates or edits
   (producers, chains, bin entries, playlist entries, filters, groups), how
   ids, uuids, hashes and lengths are computed, how `ffprobe` is used, what
   it asserts, how it fails, and what its tests cover. Is it importable
   (function boundaries, pure vs I/O) or script-only? State what its current
   code could not express without change: more than two clips, a clip not
   starting at frame 0, several entries per track (cuts), a third video
   track (screen share), a clip placed mid-timeline.
2. **`yar_add_clip.py`, `yar_paths.py`.** Behaviour and naming rules.
3. **`codex_image.py`.** The exact `codex exec` invocation and flags, how
   references are passed, how the output image is located, timing, failure
   modes, resume. Anything tied to a Codex version.
4. **References.** The prompt scaffolds for cover, thumbnail and bumper seed
   (structure, fixed style text, character reference handling, how
   candidates are reviewed). The bumper flow from seed to video: which
   questions are put to the user every time (model, duration, motion
   prompt), and where results are filed.
5. **comfy-cloud runner.** Image and video models per `workflows.json`; how
   duration is injected and the allowed durations per video model (are 8 s
   and 12 s valid for each?); resolution and aspect handling; API endpoints;
   polling bounds and timeouts; authentication. Run
   `python -m unittest -v scripts/test_comfy_cloud.py` from the skill
   directory and the yar skill's tests, and report results. List anything
   stale or inconsistent between SKILL.md, `workflows.json`, the fan-out
   JSONs, and the tests.
6. **Actual practice.** For `ASSETS/episode25` through `episode28`: which
   files exist (cover, thumbnail, GFX seeds, BUMPERS videos), and for each
   bumper video its duration, resolution, frame rate, codec, and whether it
   has audio (`ffprobe`). Same for `VIDEO/closing_tags`, `VIDEO/bumpers`,
   `VIDEO/title_cards`, and the top-level opening and closing files. Give a
   table. Any embedded metadata naming the generating model.
7. **Library layout.** The directory structure and counts under `VIDEO/`,
   `GFX/`, `MX/`, `CHARACTER_REF/` (names only; do not describe images).
8. **Gaps.** Facts only: which of workflow steps 6-13 above no skill script
   covers today, and which skill rules conflict with running those steps
   unattended (for example "ask for model and duration every time").
