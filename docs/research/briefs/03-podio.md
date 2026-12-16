# Scout brief 03: podio, the audio preparation tool

You are a fact-finding scout. Your report feeds the design of **yarpod**, a
custom editor for producing the *Yelling at Robots* podcast (two hosts, Josh
and Ian, recorded on Riverside, until now edited by hand in Kdenlive from a
template project). The reader of your report is another agent that has NOT
seen anything you read and will make design decisions from your report alone.

The open design questions your facts decide: whether yarpod is built in the
same language as podio and imports it or calls its CLI, and whether podio's
transcript is precise enough to drive cuts and segment detection.

## Rules

- Read-only. Never modify, move, or delete an existing file. Write scratch
  files only under `SCRATCH` (below); create it if missing. Do not run a
  podio command that processes media, records audio, or downloads a model;
  `--help` output is allowed.
- No paid or generative calls: do not run `codex`, `claude`, `pi`. No
  network access.
- Every claim carries its evidence: `path:line`, or the exact command with
  the relevant output. Tool facts (flags, formats, versions) come from files,
  `--help`, or output seen in this run, never from memory. Mark anything
  inferred or unchecked as `UNVERIFIED`.
- Report facts. Give an opinion only where a section asks for an
  "assessment", and label it.
- Your final message is the report, captured verbatim from stdout. Do not
  write the report to a file. Markdown, at most ~2300 words. Open with
  `## Summary`: the 5-10 facts most likely to change a design decision.
- Budget: about 20 minutes of wall time. If something blocks you, state what
  and why in the report and continue with the rest.

SCRATCH=/tmp/yarpod-scouts/03-podio

## Inputs

- `/home/jshlyd/tech/podio/`: `README.md`, `CONTEXT.md`, `docs/guide.md`,
  `docs/adr/*`, `pyproject.toml`, `justfile`, `flake.nix`, `src/podio/**`,
  `tests/**`
- Help text, if it runs offline without syncing dependencies from the
  network: `uv run --offline podio --help` from that directory, or the
  installed `podio` if one is on PATH.

## How the user describes podio's place in production (context)

Raw input per episode: `josh.mp4` + `josh.wav`, `ian.mp4` + `ian.wav` from
Riverside. "Run the audio through the podio tool. This processes the audio
for better quality and bleeps out the profanity. That run also produces a
thorough transcript with EXACT times for speech. podio produces a .mov file
for each input." Later: "record transition in audio using rode usb mic
(currently done using `podio bumper` and manually put in)", and after the
edit is exported from the video editor, "run through podio master to
generate the compressed well defined audio" at a LUFS target. A recording
that is stopped and restarted yields two sets of clips for one episode.

## Questions

1. **CLI surface.** Every command and flag with purpose, inputs, and outputs,
   including exact output file names and locations. For raw `josh.mp4` +
   `josh.wav`: what does the prep step write, and under what names?
2. **Transcript.** Engine and model; where it runs (local CPU or GPU, or an
   API); output files and schema (word-level timestamps? segments? speaker
   labels? confidence?); the time base (seconds from the start of which
   file?) and precision; how censored words are marked; whether transcripts
   are per speaker or merged. Quote one example record from a test, fixture,
   or the code that writes it.
3. **Audio chain.** What each stage does (prep, censor, bleep, levels,
   adjust, master, deliver, capture, bumper, and any other): loudness
   targets, how audio / video delay is handled (flag names), what the `.mov`
   holds (video copied or re-encoded? audio codec and format?), and whether
   any stage changes duration or shifts timing relative to the input.
4. **`bumper` and `capture`.** What they record and produce: device
   selection, output naming, processing applied.
5. **`master`.** What it expects from the video editor's export and what it
   writes.
6. **Configuration.** The rig, `audio.toml`, and wordlist: locations,
   schema, defaults.
7. **Library use.** Can another Python program import podio cleanly: module
   boundaries, pure functions vs CLI glue, a stable public API or not?
   Runtime dependencies (ffmpeg, transcription library, torch or similar),
   Python version, and what the repository says about its license
   (LGPL-3.0-or-later) for a program that imports it.
8. **Performance.** Any stated or testable facts on run time per hour of
   audio and on hardware assumptions.
9. **Multi-part recordings.** Any support for an episode recorded in two or
   more parts, or for video and audio of different lengths.
10. **Vocabulary.** The glossary terms in `CONTEXT.md` (term and one-line
    meaning) that a sibling application should reuse.
11. **Engineering conventions.** Tooling and gates in use (formatter,
    linter, type checker, test runner, property tests, coverage or other
    gates, flake checks, `just` targets), so a sibling project can match.
