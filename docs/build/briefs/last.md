# Brief: bleeps on the screen, and decisions that no longer fit

You own: `src/server/**`, `test/server/**`, `src/ui/**`, `test/ui/**`.

Two small things, both through the whole stack. Keep each as small as it can
be; this is the last change of the night and it must leave everything else
as it is.

## 1. Bleeps without a file picker

The owner is trying podio's new stem bleeping "for the first time and not
sure it works well". He needs to hear each bleep in the watch-down.

- The server's `EpisodeView` (see `docs/design/api.md`, "State") gains, per
  part, `bleeps: { host: HostId; range: Range; term: string }[]`, with the
  range on the source clock in frames (a bleep's seconds from the start of
  its part, rounded outwards to whole frames, plus the part's offset).
- The interface already draws bleeps in the script and on the waveform, but
  only after "Script → Load bleeps" reads a local file. Make it read them
  from the state on load and whenever the state changes, and remove the
  file picker and what only it used.
- Clicking a bleep marker plays from one second before it.

## 2. Decisions that no longer fit the recording

When the stored decisions do not fit the episode as it now measures (a take
was re-measured a frame shorter, a file was replaced), the server today
stops with `the decisions saved in … do not fit the episode: …`. Instead:

- ranges that reach past the end of the episode are trimmed to it, and a
  decision left with nothing is dropped;
- if the result is valid it is used, saved as a new revision, logged in the
  event log with what was trimmed and dropped, and the terminal says the
  same in one line per decision;
- if it is still not valid, the server stops as it does now.

## Check

`nix develop -c pnpm check` passes. Tests: the state carries bleeps on the
source clock for a two-part episode; a show that reaches three frames past
the end is trimmed and the server starts; a set that cannot be repaired
still stops it. In headless Chromium, against the real server on
`~/.cache/yarpod/research/ui2/ep29` (`--no-open --no-propose`, a free port
other than 4940, 4941 and 4943; one server per episode is enforced, and a
server is already running on that folder on port 4943, so stop yours when
you are done and expect to be refused: make your own copy of the folder's
`yarpod/decisions.json` and links in a scratch folder first), take one
screenshot of the script pane with bleep markers and look at it.

Budget: 25 minutes.
