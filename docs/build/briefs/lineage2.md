# Brief: the event log, fixes from an independent review

Mode: changelord (this replaces the mode line above).

You own: `src/server/**`, `test/server/**`, `src/ui/art.ts`,
`test/ui/art*.test.ts`, and "The event log" in `docs/design/api.md`. Leave
`src/render/**` alone (another worker is in there).

The review is `docs/research/28-review-lineage.md`. The log is the episode's
lineage (`docs/adr/0004-an-episode-carries-its-lineage.md`): every prompt as
it was sent, what came back, every file filed. Fix these, each reproduced
as a failing test first, each its own commit; leave the others and say
which.

1. **No key in the log** (finding 1). Every string of every line written to
   `events.jsonl` passes the redactor `src/generate` already has for the
   Comfy key, at the one place lines are written, whatever produced the
   string. A property: for generated keys placed anywhere in any field of a
   line, including nested ones, the written file does not contain the key.
2. **Lines never interleave** (finding 2). The store writes its lines one
   after another: a change and a recorded line that end at the same moment
   are two whole lines, whatever their length. Test with lines longer than
   one megabyte written at once.
3. **A still that is filed is logged** (finding 6): `{ type: "still-filed",
   slot, still, file }` when a chosen still goes to the library, so a name
   that became `_2` can be traced to its candidate.
4. **A bake-off's line always says what was asked** (finding 7): the models
   are in the line on failure too, and results that exist are not dropped
   because one of them could not be measured.
5. **One click, one job** (finding 8): "Generate 3" in the Art panel cannot
   start two jobs while the prompt is being saved.
6. **The prompt as it was sent** (design finding 2): a `stills` line also
   carries `sent`, the whole text handed to the image model (what
   `scaffold` in `src/generate` makes of the owner's prompt), since that is
   what ADR 0004 asks for. If the server cannot get that text without
   changing `src/generate`, say so under "Contract" and leave it.
7. **The line types are types** (design finding 1): one union type of the
   lines the server writes, so a line with a wrong or missing field does
   not compile. Keep it small.
8. **The first starting point survives an art prompt** (finding 5): when
   the proposer started on first open ends, and the only thing that changed
   meanwhile is the art decision, its proposal is still applied, with the
   art decision kept.

Not to do: finding 3 (no stored episode has a decision with the id `art`)
and finding 4.

`nix develop -c pnpm check` passes on each commit. A lint holds every
function to a cyclomatic complexity of 20; `src/server/app.ts` has a higher
figure of its own that may not rise. No model calls, nothing paid.

Budget: 25 minutes. If time runs short, finish in the order given and say
what is missing.
