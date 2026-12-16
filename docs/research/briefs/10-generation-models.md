# Brief 10: what to generate stills and video with

## Context

yarpod is a custom editor for the *Yelling at Robots* video podcast, a comedy
show about technology. Each episode needs generated media, all at 1280x720:

- a seed still for each segment's intro, then an 8 second video made from it;
- a still for the closing, then a 12 second video made from it;
- a square podcast cover and a 16:9 video thumbnail with the episode title.

Today stills come from Codex's built-in image generation, driven with
`codex exec`, and videos from Comfy Cloud through a hand-made workflow that
offers Seedance 2, MiniMax H3 and Flux 3. The owner says that workflow was
"the best I could" and has "LOTS of room to improve": "we can (and should)
create anything in comfy that meets our needs to generate video from a
starting picture." A Comfy Cloud API key exists on this machine. Do not read
it, print it, or make any authenticated or paid call.

The show regularly does satire of public figures in technology, in scenes
that are plainly comic and absurd. Models differ in whether their published
terms allow depicting real people. The design will route such a request to a
model whose terms permit it. It will not disguise a subject to get past a
filter, so what is needed is what each provider's policy says.

Local material, read-only:
`/home/jshlyd/etc/ai/skills/comfy-cloud/` (the current runner, its
`resources/*.json` workflows, and `SKILL.md`), and
`/home/jshlyd/etc/ai/skills/yelling-at-robots/` (`scripts/codex_image.py`,
`references/`).

## Questions

1. **Comfy Cloud API today.** The official documentation for submitting an
   API-format workflow, uploading an input image, polling a job and fetching
   outputs. Its stated stability, rate limits, and how usage is billed
   (credits, per-node prices, GPU time). Whether `partial_execution_targets`
   is still how one branch of a larger graph is run. Compare with the
   endpoints the current runner uses and list anything that has changed.
2. **Image-to-video models reachable from Comfy Cloud today**, as partner or
   API nodes and as open-weight models. For each: exact name and version,
   supported durations (is 8 s possible? 12 s?), resolutions (720p), frame
   rate, whether it generates audio, first-frame and last-frame control,
   character or reference-image consistency features, and the price of one
   8 s and one 12 s 720p clip where published.
3. **Image models** reachable from Comfy Cloud today, same treatment: name,
   sizes, reference-image support for keeping a character on model, text
   rendering quality where the provider documents it, price per image.
4. **Real people.** For every model in 2 and 3, and for image generation in
   Codex and ChatGPT, what the provider's published usage policy says about
   depicting real, named public figures, including any stated allowance for
   satire or parody and any documented automatic blocking. Quote the
   sentence and give the URL. A model with no published statement is
   "not found", not "allowed".
5. **Building workflows in a repository.** What Comfy documents for writing
   and checking API-format workflows without the graphical editor: the
   workflow JSON format, an endpoint that lists node types and their input
   schemas, any validation or dry-run facility.
6. **Codex image generation from the command line.** What OpenAI documents
   about image generation inside `codex exec`: how to request it, where the
   image is written, limits on a ChatGPT plan, non-interactive use.
7. **Disclosure.** What YouTube, Apple Podcasts and Spotify currently require
   of a creator who publishes realistic generated or altered footage of a
   real person. Official pages only.

Budget: about 25 minutes.
