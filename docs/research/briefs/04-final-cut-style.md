# Scout brief 04: the house style, measured from finished episodes

You are a fact-finding scout. Your report feeds the design of **yarpod**, a
custom editor for producing the *Yelling at Robots* podcast (two hosts, Josh
and Ian, recorded on Riverside, until now edited by hand in Kdenlive from a
template project). The reader of your report is another agent that has NOT
seen anything you read and will make design decisions from your report alone.

The open design question your facts decide: what set of layouts and cut
patterns the editor's data model must express, and which of them are regular
enough to apply by rule.

## Rules

- Read-only. Never modify, move, or delete an existing file. Write scratch
  files only under `SCRATCH` (below); create it if missing.
- No paid or generative calls: do not run `codex`, `claude`, `pi`. No
  network access.
- Every claim carries its evidence: the exact command with the relevant
  output, or a timestamp in a named file plus the scratch image you looked
  at. Mark anything inferred or unchecked as `UNVERIFIED`. Say "not
  measured" instead of estimating silently.
- Report facts. Give an opinion only where a section asks for an
  "assessment", and label it.
- Your final message is the report, captured verbatim from stdout. Do not
  write the report to a file. Markdown, at most ~2200 words. Open with
  `## Summary`: the 5-10 facts most likely to change a design decision.
- Budget: about 25 minutes of wall time. Do the full pass on e28 first, then
  a structural skim of e27, then e26 only if time remains. If something
  blocks you, state what and why in the report and continue with the rest.

SCRATCH=/tmp/yarpod-scouts/04-final-cut-style

## Inputs

- `/home/jshlyd/sbox/yellingatrobots/FINAL_CUTS/yelling_at_robots_s01_e28.mp4` (primary)
- `.../yelling_at_robots_s01_e27.mp4` (cross-check), `..._e26.mp4` (optional)
- `ffmpeg`, `ffprobe`, `python3` on PATH. The read tool displays images;
  keep each image at or under 2000 px on its long side.

## Suggested method (adapt freely)

- `ffprobe` for container and stream facts.
- Coarse pass: one frame every 10 s, scaled to about 320 px wide, tiled into
  contact sheets (for example 6 x 5) with a known index-to-time mapping, then
  read the sheets.
- Fine pass: around each structural boundary found, one frame per second.
- Cuts: `ffmpeg -vf "select='gt(scene,0.25)',showinfo"` (or `scdet`) to list
  cut times; derive shot lengths with `python3`.
- Loudness: `ffmpeg -af ebur128` summary, or `loudnorm` in print mode.

## What the editor says he does (context, to confirm or contradict)

Two hosts sit side by side ("two-up", one left, one right) for most of the
show. A cut for content is covered like this: cut to a single shot of one
host just before the cut, cut to a single shot of the other host after it,
then back to the two-up. The show opens with a cold open, then opening
credits of fixed length whose audio continues under the next clip. Segments
are introduced by roughly 8 second generated videos with bumper music and a
recorded voice-over. The show closes with a roughly 12 second generated
video over outro audio. Some episodes include screen sharing.

## Questions

1. **Technical.** Duration, resolution, frame rate, video and audio codecs,
   bit rates, audio layout, integrated loudness and true peak.
2. **Structure of e28 with timestamps.** Cold open (start, end), opening
   credits (start, end, exact duration), each segment (start, end), each
   segment-intro video (start, duration), what is heard over it, the closing
   (start, duration), any title cards, lower thirds, captions or graphics.
3. **Layout grammar.** Every distinct on-screen layout, each with example
   timestamps and geometry at output resolution (approximate pixel
   rectangles, borders, background, who is on which side): two-up, single
   Josh, single Ian, any screen-share layout, anything else.
4. **Cut patterns.** How often the layout changes (per 10 minutes); the
   count and duration distribution (min, median, max) of single-shot
   inserts; whether the "single A, single B, back to two-up" pattern holds
   around cuts and how long each leg lasts; any dissolves or other
   transitions as opposed to hard cuts.
5. **Screen share.** Where it appears and exactly how it is shown.
6. **Consistency.** e27 against e28: same structure and layouts? Is the
   opening credits sequence the same length to the frame?
7. **Flourishes.** Anything a rule-based editor would have to support beyond
   the above: zooms, captions, sound effects, freeze frames, picture in
   picture, speed changes, bleeps with a visual.
