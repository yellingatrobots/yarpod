# 0007: Build the editor in Blood, native and WebAssembly

This supersedes ADR 0003. The server and the page need the same rules for
replay, time and editing. Compile one Blood core into a native executable
and a WebAssembly page so that the installed editor needs neither Node nor
a second implementation of those rules.

## Considered options

- **Run TypeScript as written (0003).** Node 24 ran the server and stripped
  types for the browser. That avoided a build step, but tied both halves of
  the installed editor to Node's loader. Keep the original program and its
  tests in Git at `22b8daa`, not as a second implementation to maintain.
- **Replace only the server.** Keeping the original page would leave the
  rules in two languages, or require a separate binding for each operation
  the page uses. Instead, the page calls the core directly. JavaScript owns
  browser handles such as DOM nodes, media buffers and event streams.

## Consequences

Nix pins Blood 0.0.26, builds both targets and runs the Blood tests. A
checkout now needs a rebuild after a Blood change. The episode log, media,
HTTP commands and projections are still the contract: an existing episode
requires no migration. The same Wasm page is served at `/` in a checkout
and in the package. There is no source-file server or alternative page.
`blood/judge/run` caches the original Git archive and gives each comparison
a private copy. This keeps the reference fixed even if the Blood sources,
assets or judges change. The flake needs neither Git history nor Node.

The one wanted behaviour change is HTTP byte ranges. Node ignored `Range`
and returned the whole movie (200). Blood serves the requested bytes (206)
or rejects an unsatisfiable range (416). Chromium can now request a movie
in pieces or reuse a piece it has already read. The browser comparison
requires the same movie addresses, including their queries, at every step
so far, not the same number of partial GETs. Other reads, ordered writes
and the page itself still have to match. The HTTP judges check the status,
headers and bytes independently.
