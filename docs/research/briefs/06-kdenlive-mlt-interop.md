# Scout brief 06: Kdenlive and MLT interoperability, from primary sources

You are a fact-finding scout. Your report feeds the design of **yarpod**, a
custom editor for producing the *Yelling at Robots* podcast (two hosts, Josh
and Ian, recorded on Riverside, until now edited by hand in Kdenlive from a
template project). The reader of your report is another agent that has NOT
seen anything you read and will make design decisions from your report alone.

The open design question your facts decide: should yarpod keep its own edit
format and *compile* to a `.kdenlive` project, treat `.kdenlive` as its
source of truth (round trip with the Kdenlive GUI), or skip Kdenlive and
render another way (plain MLT XML, OpenTimelineIO, an ffmpeg filter graph).

## Rules

- Read-only on this machine. Write scratch files only under `SCRATCH`
  (below); create it if missing.
- Network access is allowed for reading public documentation and source
  only (`curl -sL`, and `defuddle` if it is on PATH). Primary sources only:
  official documentation, the project's own repository, release notes, the
  package index entry. No blog posts, forum answers or AI summaries as
  evidence; if only a secondary source exists, say so and mark the claim
  `UNVERIFIED`.
- No paid or generative calls: do not run `codex`, `claude`, `pi`.
- Every claim carries its evidence: the URL and the date you fetched it, or
  the local command with the relevant output. Facts come from pages and
  output seen in this run, never from memory. Mark anything inferred or
  unchecked as `UNVERIFIED`, and write "not found" where a search came up
  empty.
- Report facts. Give an opinion only where a section asks for an
  "assessment", and label it.
- Your final message is the report, captured verbatim from stdout. Do not
  write the report to a file. Markdown, at most ~2000 words. Open with
  `## Summary`: the 5-10 facts most likely to change a design decision.
- Budget: about 20 minutes of wall time. If something blocks you, state what
  and why in the report and continue with the rest.

SCRATCH=/tmp/yarpod-scouts/06-kdenlive-mlt-interop

## Local facts already known

Kdenlive 26.12.0 (`/run/current-system/sw/bin/kdenlive`, with
`kdenlive_render` beside it), MLT 7.42.0 in the nix store, NixOS, Python and
Node available. The project template is a Kdenlive document with sequences.

## Questions

1. **The `.kdenlive` format.** Where the format is officially documented for
   current versions (Kdenlive's `dev-docs` in its repository on
   invent.kde.org, docs.kdenlive.org). The current document version number.
   The compatibility policy: are older documents upgraded on open, do newer
   documents open in older releases, how often has the format changed in the
   last two years (release notes). The sequence / uuid model and what the
   documentation says a valid file must contain.
2. **Rendering without the GUI.** The officially documented ways to render a
   `.kdenlive` project from the command line: `kdenlive --render`,
   `kdenlive_render`, `melt project.kdenlive -consumer avformat:...`. Exact
   usage per the docs or source, and any stated limits. Add what
   `kdenlive --help` and `kdenlive_render --help` print on this machine.
3. **Plain MLT XML.** What Kdenlive does when given MLT XML that carries no
   Kdenlive metadata (opens as a project, imports as a clip, refuses), per
   the documentation or source.
4. **Generators and adapters.** The OpenTimelineIO Kdenlive adapter:
   repository, maintenance status, last release date, which Kdenlive
   document versions and features it reads and writes (cuts, tracks,
   effects, transitions, markers). Python bindings for MLT and whether
   nixpkgs packages them. Any other maintained library that reads or writes
   `.kdenlive`.
5. **Text-based editing prior art.** Kdenlive's own speech-to-text and
   text-based edit feature in the current release: engines, what editing by
   text does to the timeline, limits. `auto-editor`: which export formats it
   supports today (Kdenlive? Shotcut? Premiere, Resolve, Final Cut?) and its
   maintenance status.
6. **Riverside.** Whether Riverside documents an official API for listing
   and downloading a recording's separate tracks, and what plan it requires.
   Link the official page.
