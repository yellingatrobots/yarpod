# Brief: the microphone is remembered in a settings file

The current directory is a git worktree on the branch `bumper-audio-ui`,
which holds the joined work. You own `src/server/**`, `src/ui/**`,
`test/server/**` and `test/ui/**`. `src/core/**` and `docs/design/**` are
frozen: say what is wrong with them under "Contract" in your report.

Read first: `AGENTS.md`; "Settings" in `docs/design/api.md`; item 14 under
"Settled with the owner" in `docs/design/bumper-audio.md`; how
`src/ui/voice.ts` remembers the microphone today (in the browser), and the
tests that hold it.

Mode: changelord (see the me-engineering-mode skill).

The owner's decision: the microphone he picked is remembered in a settings
file on disk, not in the browser, so that every browser gets it.

## Build

1. **The server**: `GET /api/settings` and `PUT /api/settings` as `api.md`
   gives them. The file is written whole (`writeWhole` in
   `src/server/store.ts`). Where it is comes to `createApp` with its other
   folders, so that no test reads or writes the real one: `serve` in
   `src/server/main.ts` gives `$XDG_CONFIG_HOME/yarpod`, or
   `~/.config/yarpod` when that names no absolute path. What is read from
   the file is parsed, not trusted.
2. **The interface**: the picked microphone is read from and saved to the
   settings, not the browser's storage. Everything else about it stays: it
   is found again by name in a fresh list when Record is pressed; when the
   name is gone the owner is told and the default is used. A save that
   fails is said, and the pick still holds for this page.
3. The browser's storage no longer holds the microphone. Nothing reads the
   old key.

## Check

Each new test seen failing first. `nix develop -c pnpm check` passes on
your final commit; the complexity figures may not rise. No test touches
`~/.config`. In Firefox against a real server on a scratch copy of episode
29, started with `XDG_CONFIG_HOME` set to a scratch folder: pick a
microphone, see `settings.json` there, reload in a fresh profile and see it
picked. No paid or generative model call; nothing recorded. Stop your
server when done.

Time: 20 minutes. Report under 300 words: `## Done`, `## Evidence`,
`## Contract`, `## Not done`, `## For review`, `## Commits`.
