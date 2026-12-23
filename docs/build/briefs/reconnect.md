# Brief: the page gets its connection to the server back, and says what was lost

The current directory is a git worktree on the branch `reconnect`, from
`main`. You own `src/ui/**` and `test/ui/**`. Everything else is frozen:
say what is wrong with it under "Contract" in your report.

Read first: `AGENTS.md`; `GLOSSARY.md`; `listen` in `src/ui/api.ts` and its
caller in `src/ui/app.ts`; `events` in `src/server/app.ts` and
`answerStarting` in `src/server/main.ts` (read only).

Mode: changelord (see the me-engineering-mode skill).

## What the owner said

> I see the message "connection lost... reconnecting" in this application
> a lot. no idea where it is coming from.

## What was measured, on 2026-12-22

- The message is the page's, shown when its event stream
  (`GET /api/events`, an `EventSource`) reports an error.
- An idle stream to the real server stayed open for 400 s: the server does
  not drop it.
- Firefox, a stream whose connection is cut: it asks again every 5 s.
- Firefox, a stream answered with 503: it asks once and never again. The
  server answers 503 while it starts ("yarpod is starting"), while it
  closes, and past 32 streams. The page then says "reconnecting…" for good
  and gets no more changes or jobs until it is loaded again.

## Build

1. **The stream comes back from every failure.** When the browser has
   given the stream up (`readyState` is `CLOSED`), the page opens a new one
   itself, after a pause. Its tries are spaced and have a bound in time;
   past it the page stops, says that the server is not answering and what
   to do (start yarpod again; this page then picks up by itself, or reload),
   and one click or key tries again. No two streams are ever open at once,
   and a stream that is replaced delivers nothing more.
2. **The message says what it is.** It names what was lost in the owner's
   terms: the yarpod server for this episode, at the address the page was
   loaded from, and that edits cannot be saved until it is back. Not
   "Connection lost".
3. **Coming back is said too**, briefly, and what the page missed is read
   again, as it is today (state and jobs).

## Tests

Each seen failing first, with a stand-in for `EventSource` and for the
clock:

- A stream that ends `CLOSED` is opened again; one that is `CONNECTING` is
  left to the browser.
- The tries stop at the bound, and the manual try starts them again.
- No message of a replaced stream reaches the page.
- After coming back, state and jobs are read once.

`nix develop -c pnpm check` passes on your final commit; the complexity
figures may not rise. In Firefox against a real server on a scratch copy of
episode 29: stop the server, see the message; start it again on the same
port and see the page come back without a reload, including when its try
meets the 503 of a starting server (hold the server in that state with a
stand-in that answers `/api/events` with 503 and then gives way to the
real one, if you cannot hit the window otherwise). No paid or generative
model call. Stop your servers when done.

Time: 30 minutes. Report under 300 words: `## Done`, `## Evidence`,
`## Contract`, `## Not done`, `## For review`, `## Commits`.
