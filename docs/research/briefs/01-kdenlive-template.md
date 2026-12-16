# Scout brief 01: Kdenlive template anatomy and headless render feasibility

You are a fact-finding scout. Your report feeds the design of **yarpod**, a
custom editor for producing the *Yelling at Robots* podcast (two hosts, Josh
and Ian, recorded on Riverside, until now edited by hand in Kdenlive from a
template project). The reader of your report is another agent that has NOT
seen anything you read and will make design decisions from your report alone.

The open design question your facts decide: should yarpod keep its own edit
format and *compile* to a `.kdenlive` project, treat `.kdenlive` as its
source of truth (round trip with the Kdenlive GUI), or skip Kdenlive and
render another way.

## Rules

- Read-only. Never modify, move, or delete an existing file. Write scratch
  files only under `SCRATCH` (below); create it if missing.
- No paid or generative calls: do not run `codex`, `claude`, `pi`, or
  anything that submits to Comfy Cloud. No network access.
- Every claim carries its evidence: `path:line`, or the exact command with
  the relevant output. Tool facts (flags, formats, versions) come from files,
  `--help`, or output seen in this run, never from memory. Mark anything
  inferred or unchecked as `UNVERIFIED`.
- Report facts. Give an opinion only where a section asks for an
  "assessment", and label it.
- Your final message is the report, captured verbatim from stdout. Do not
  write the report to a file. Markdown, at most ~2500 words. Open with
  `## Summary`: the 5-10 facts most likely to change a design decision.
- Budget: about 20 minutes of wall time. If something blocks you, state what
  and why in the report and continue with the rest.

SCRATCH=/tmp/yarpod-scouts/01-kdenlive-template

## Inputs

- `/home/jshlyd/sbox/yellingatrobots/yar_template.kdenlive` (primary)
- `/home/jshlyd/sbox/yellingatrobots/yar_template_backup1.kdenlive` and
  `yar_template_backup0.kdenlive` (older versions; only for section 7)
- `/home/jshlyd/etc/dotfiles/kdenlive/effects/two-up-frame-left.xml`,
  `two-up-frame-right.xml` (custom effects used to place each host in a
  side-by-side "two-up" frame)
- `/home/jshlyd/etc/dotfiles/kdenlive/export/customprofiles.xml` (export
  preset)
- Media the template references lives under
  `/home/jshlyd/sbox/yellingatrobots/` (`$YELLING_AT_ROBOTS_LIBRARY`).
- Tools: `kdenlive` 26.12.0 and `kdenlive_render` in
  `/run/current-system/sw/bin/`; `melt` is NOT on PATH but exists in the nix
  store (`ls -d /nix/store/*-mlt-*/bin/melt`). `ffmpeg`, `ffprobe`, `python3`,
  `yq`, `jq`, `rg` are on PATH. `xmllint` may or may not be.

## What the editor does today (context)

The human copies the template, imports each host's prepped clip, places both
on the main sequence side by side using the two-up effects, cuts the opening
credits in, cuts for content, drops ~8 s generated bumper videos at segment
transitions with bumper music, and puts a ~12 s generated video over the
closing audio. He reports: "the opening audio plays underneath the following
clip so the video cuts when it goes to black and I manually have to shift the
following clip. The opening credits are a consistent length."

## Questions

1. **Document identity.** Root element attributes, Kdenlive document version,
   MLT version, the profile (resolution, frame rate as a fraction, sample
   rate, colorspace, scan mode).
2. **Structure map.** Every producer / chain / playlist / tractor and its
   role. Which tractors are sequences (uuid, name) and which is the main one.
   Tracks in order with their names, kind (audio or video), and hide / lock
   state. Bin folders and bin clips with their resource paths; for each path
   say whether the file exists on this machine and what the path is relative
   to (note the `root` attribute).
3. **Timeline content.** For every track of the main sequence: each entry and
   blank with in, out, and timeline position, in frames and as timecode. Name
   what each is (cold open, opening credits, transition, bumper music,
   closing audio, ...). Quantify exactly the opening credits: clip length,
   where its video ends, where its audio ends, and how much of its audio
   extends under what follows.
4. **Effects and transitions.** Every filter, transition and composition used
   anywhere (clip, track, master), with MLT service name and key parameters.
   From the dotfiles XML: what the two-up effects are built on (MLT service,
   geometry / rect values, any crop). Audio filters, mixes and fades.
5. **Kdenlive bookkeeping.** What a generator must keep consistent for
   Kdenlive to open a generated file without errors or silent repair. List
   concretely, with one example each from the file: `kdenlive:` properties
   (clip ids, folder ids, uuids, control uuid, sequence properties),
   `kdenlive:docproperties.*`, groups JSON, guides / markers, file hash and
   size properties, `length` / `out` consistency, track-pair conventions
   (each Kdenlive track is two playlists?), internal mix transitions per
   track.
6. **Headless render (assessment, evidence-based).** Can this machine render
   a `.kdenlive` file without the GUI? Find a `melt` that loads the modules
   the template needs (the Kdenlive wrapper may set `MLT_REPOSITORY`,
   `MLT_DATA`, `FREI0R_PATH`, Qt plugin paths: inspect how the `kdenlive`
   launcher is wrapped and reuse its environment). Check
   `melt -query filters`, `-query transitions`, `-query consumers` for what
   the template uses. Then attempt a short render: the first ~15 s and one
   ~10 s window around the end of the opening credits, at reduced size, into
   `SCRATCH`. Extract one frame from each and look at it with the read tool.
   Report the exact commands, wall time, errors (missing media, missing
   modules, Qt / display needs such as `QT_QPA_PLATFORM=offscreen`), and
   whether the picture and audio are right. Also record what
   `kdenlive_render --help` and `kdenlive --help` say about rendering from
   the command line. Stop after about 10 minutes on this section.
7. **Template evolution.** In a few lines: what kinds of changes separate
   backup0, backup1 and the current template (tracks added, media swapped,
   document version bumps).
