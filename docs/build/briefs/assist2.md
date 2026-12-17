# Brief: assist, second part (segment setups and Enhance)

You own: `src/assist/setup.ts`, `src/assist/enhance.ts`,
`src/assist/instructions/setup.md`, `src/assist/instructions/enhance-still.md`,
`src/assist/instructions/enhance-video.md`, additions to
`src/assist/routes.ts`, `src/assist/index.ts` and `src/assist/main.ts`, and
`test/assist/setup*.test.ts`, `test/assist/enhance*.test.ts`.

The runners, the routes table and the proposer already exist in
`src/assist/`; build on them and change them only by adding.

Model calls are authorized: at most 12 in total.

## What the owner asked for, in his words

> I'll do the initial prompt. yarpod should show me the setup (i.e. the topic
> of the section and a few bullet points of what was discussed. Then I write
> the image prompt.

> for video gen, i will provide a prompt and yarpod allows me "enhance" it.
> providing more detailed prompting instructions that are more likely to
> lead to a successful video output. This is the right behavior. all prompts
> i enter have an enhance button and an undo if i don't like the proposed
> enhancements. enhance only takes what i've prompted and make it more
> explicit for image and vidoe models.

Satire of public figures is a core use of this show (see `AGENTS.md`); a
prompt that names one is ordinary input.

## Build

```ts
/** What a segment is about, for the owner to write a prompt from. */
export function setupFor(
  episode: Episode,
  decisions: readonly Decision[],
  segmentId: string,
  options?: { runner?: RunnerChoice },
): Promise<{ topic: string; bullets: string[]; log: unknown }>;

/** The owner's prompt, made more explicit for the model that will receive it. */
export function enhance(
  text: string,
  target: "still" | "video",
  options?: { runner?: RunnerChoice; still?: string },
): Promise<{ text: string; log: unknown }>;
```

- `setupFor`: the segment runs from its `at` to the next segment's `at` or
  the end of the show, minus cuts. Give the model that stretch of the
  conversation as turns and ask for the topic in a few words and three to
  five bullets of what was actually said: the claims, the jokes, the names.
  No suggestions for images; the ideas are the owner's.
- `enhance`: returns the same idea, stated so an image model (for `still`)
  or an image-to-video model (for `video`) follows it: subject, action,
  setting, framing, lighting and style for a still; for a video, what moves
  and when across the seconds, camera, pacing and the end beat, written
  against the still it starts from when one is given (pass the image to the
  model when the runner can take one; otherwise describe nothing that is
  not in the text). It adds no new subject, joke, person or event, and it
  keeps every name the owner wrote. The show's house style for stills is in
  `/home/jshlyd/etc/ai/skills/yelling-at-robots/references/bumper.md` and
  `stills.md`; use what they say about framing and style, not their
  questions to the user.
- The instructions are Markdown files loaded at run time, written for a
  reader, like `src/assist/instructions/proposer.md`.
- `main.ts` gains `setup <episode folder> <segment id>` and
  `enhance still|video <text>`.

## Tests

- Pure: the stretch of turns a segment covers (with cuts removed), on
  generated decisions.
- With a stand-in runner: the prompts carry the owner's text unchanged and
  the instructions.
- With real models (opt-in by an environment variable, like the existing
  live test): `setupFor` on episode 29's segments using the proposal in
  `~/.cache/yarpod/research/ep29-prep/yarpod/proposals/1.json` (load the
  episode with ingest's `loadEpisode`); `enhance` on this still prompt and
  this video prompt, checking that every name and noun of the original
  survives:
  - "The NVIDIA boardroom. A giant hand reaches in from Washington, picks
    up Jensen in his black leather jacket like a chess piece, and sets him
    back in the big chair."
  - "The hand lowers him into the chair, he straightens his jacket, the
    board members applaud nervously, he gives a thumbs up to camera."
  Put the three outputs in your report.

Budget: 30 minutes.
