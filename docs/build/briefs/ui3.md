# Brief: the interface, third part (voice-over and Learn)

You own: `src/ui/**` and `test/ui/**`.

Two things the server can now do have no place on the screen. Add them,
using `docs/design/api.md`, sections "Voice-over" and "Learn". Work against
the real server on your own copy of episode 29:
`nix develop -c node src/server/main.ts ~/.cache/yarpod/research/ui2/ep29 --no-open --no-propose --port <a free port other than 4940, 4941, 4942>`.

- **Voice-over**, in a segment's slot and the closing's: a microphone picker
  fed by `/api/devices`, a Record button that turns into Stop with a running
  clock, and after Stop the take in the slot with its length, a way to play
  it in place, and a way to remove it. The owner records a one-line joke per
  transition, often several takes in a row, so Record again replaces the
  take without a dialog.
- **Learn**, in the header beside Starting point: it starts the job and says
  it is running without blocking the screen; when it is done it shows what
  the owner changed (the corrections, as sentences), the proposed edit to
  the proposer's instructions as a diff with the reasons, and the replay's
  before and after when there is one; Accept and Dismiss. When there is
  nothing to learn it says so.

Do not start a recording or a Learn run against the real server yourself:
drive the page with canned responses for those routes, as the second part
did.

## Check your work

`pnpm check` passes. Screenshots in headless Chromium and headless Firefox
of a slot while recording and after, and of a Learn result with a diff; look
at each with the read tool and fix what is broken. Confirm playback still
advances.

Budget: 30 minutes.
