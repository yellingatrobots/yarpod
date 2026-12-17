# 0003: TypeScript run as written: no build step, no framework

## Context

yarpod is a local server with a browser interface, built mostly by coding
agents working in parallel. `src/core`, which derives the timeline, is
needed on both sides.

## Decision

All of yarpod is TypeScript that Node 24 runs directly. The server strips
the types from `src/ui` and `src/core` as it serves them to the browser.
There is no bundler, no interface framework and no compile step; the type
checker only checks. The only packages are for development (the test runner
and the property-test library). Python stays inside podio; ADR 0005 says how
yarpod uses it.

## Alternatives rejected

- **A Python server**, to share a language with podio. Two toolchains, and
  the timeline rules written twice or kept away from the browser.
- **A framework and a bundler.** The prototype of the interface was built in
  plain modules in half an hour and the owner chose from it; nothing yet
  needs more.

## Consequences

- Only syntax that can be erased is allowed: no enums, namespaces or
  parameter properties; imports name `.ts` files.
- `src/core` may not import anything from Node.
- If the interface outgrows plain modules, a framework is a change to
  `src/ui` alone; this decision is the one to replace then.
