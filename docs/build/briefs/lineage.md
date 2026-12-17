# Brief: arrow keys, a cover at its own size, art prompts that are kept, and a log of what was generated

Mode: changelord (this replaces the mode line above).

The owner reviewed the decisions of the first night and asked for these
four changes. Do them in this order, each as its own commit or commits.

You own: everything under `src/` and `test/` except `src/render/**` and
`test/render/**` (another worker is in there), and `docs/design/api.md`. For
this brief `src/core/types.ts` is yours to change, exactly as stated in
part 3. Do not edit `docs/design/decisions.md`, `docs/adr/**`, `AGENTS.md`,
`GLOSSARY.md`, `README.md`, `package.json` or `.oxlintrc.json`: say under
"Contract" what they need.

A lint now holds every function to a cyclomatic complexity of 20
(`.oxlintrc.json`; eight files have a higher figure of their own, which may
not rise). The key handler in `src/ui/app.ts` stands at 19: restructure
rather than add conditions.

## 1. Keys

- `←` `→`: one frame back and forward, repeating while held, as `,` `.` do
  (which stay).
- `↑` `↓`: the previous and the next decision, as `[` `]` do (which stay).
- `V`: switch between the watch room and the review board, which is what
  `←` `→` did until now.
- Inside a text box, a select or a slider the keys keep their own meaning,
  as now.
- The help dialog and every key hint on screen say the same.

## 2. A cover at its own size

`POST /api/art/cover/pick` files the candidate as a PNG at the size it was
made: no scaling. The thumbnail stays a 1280x720 JPEG. `docs/design/api.md`
says so.

## 3. Art prompts are kept

A new decision kind in `src/core/types.ts`, added to the `Decision` union:

```ts
/**
 * The prompts for the episode's cover and thumbnail, as last written. At
 * most one. It places nothing in the show.
 */
export type ArtDecision = DecisionBase & {
  readonly kind: "art";
  readonly coverPrompt: string;
  readonly thumbnailPrompt: string;
};
```

- Its id is `art`. `parseDecisions` takes at most one. `derive` gives it no
  shot, no sound and no marker.
- The Art panel reads its prompts from it and writes them as a slot's
  prompts are written; it is created on first use. A reload shows them
  again. Enhance and Undo work as before.
- It is not listed among the decisions in the watch room, the review board
  or the timeline, and `↑` `↓` skip it.
- Applying a proposal keeps it, as a filled slot is kept. Learn does not
  count it as a correction. The proposer never makes one.
- Wherever the type checker asks what to do with the new kind, that is the
  answer: it places nothing in the show.

## 4. A log of what was generated

The owner wants every episode to have a traceable lineage: prompts,
re-prompts, decisions. `events.jsonl` already has every change to the
decisions and every proposer run. Add one line, through the store's
`record`, when each of these ends, well or badly:

- a stills job: `{ type: "stills", job, for, prompt, candidates }`, where
  `for` is `{ slot: <decision id> }` or `{ art: "cover" | "thumbnail" }` and
  `candidates` is as in the job's result; `error` in its place when the job
  failed;
- a video job: `{ type: "video", job, slot, model, seconds, still, prompt, outcome }`,
  where `outcome` is `{ file, credits }`, `{ refused }` or `{ failed }`;
- a bake-off: `{ type: "bakeoff", job, still, prompt, seconds, results }`;
- Enhance: `{ type: "enhanced", target, before, after }`;
- an art pick: `{ type: "art-filed", kind, still, file }`;
- a voice-over placed: `{ type: "voice-over", slot, file }`;
- a final render: `{ type: "rendered", revision, mov, mastered? }`.

A failure to write the log fails the request or the job loudly, as
elsewhere. Nothing secret reaches the log: log what the job already hands
to the browser, which `src/generate` has redacted, and nothing else.
Document the event types in `docs/design/api.md` under a short section,
"The event log".

## Check

`nix develop -c pnpm check` passes on each commit. A test first for each
change, each seen failing:

- the key map;
- a cover filed at the candidate's own size;
- an art decision parsed, derived to nothing, kept across a proposal and
  ignored by Learn; a property that the derived timeline is the same with
  and without an art decision;
- one event line per generation, with the stated fields.

In headless Chromium, against a real server on your own scratch copy of an
episode and your own scratch library (`docs/build/reports/art.md` says how
the last worker did it; `~/.cache/yarpod/research/ui2/ep29` and
`rawtest/ep30` are open in other servers): type a cover prompt, reload, see
it still there; press `→` and see the clock advance one frame; press `V`.
One screenshot, looked at. No model calls and nothing paid. Stop your server
when done.

Budget: 40 minutes. If time runs short, finish the parts in the order given
and say what is missing.
