# Brief: fine peaks, fixes from an independent review

Mode: changelord (this replaces the mode line above).

You own: `src/ingest/**`, `test/ingest/**`, `src/server/**`,
`test/server/**`. Leave `src/ui/**` alone (another worker is in there).

The review is `docs/research/32-review-variant.md`. The fine peaks are drawn
under a cut's in and out so that it can be placed by ear: a value a frame
out of place defeats them. Every real take measured so far has picture and
sound starting at the file's time 0, so findings 1 and 2 have not happened
yet; they are fixed all the same. Each fix is reproduced as a failing test
first and is its own commit.

1. **Sound is drawn where it is heard** (findings 1 and 2). A take whose
   sound starts later than its picture, or whose streams do not start at
   time 0, gives peaks, fine and coarse, at the frames where the renderer
   plays that sound. Make the files with ffmpeg in a scratch folder
   (`test/render/audio.test.ts` makes one with a late track) and compare
   with where the renderer puts the sound, not with your own arithmetic.
2. **A bounded number of decodes** (finding 3). At most two windows are
   decoded at once; the others wait their turn. Two requests for the same
   window share one decode. The last few windows asked for are kept, so
   drawing the same stretch again costs nothing. A window nobody is waiting
   for any more is not started.
3. **A decode that comes up short is an error** (finding 4), not silence:
   where the take says there are frames and the file gives none, the
   request fails and names the file.
4. **`.` and `..` are not decisions** (finding 6): the routes under
   `/api/without/` answer 404 for them, whatever the decisions hold.

Left alone: finding 5 (raw AAC takes, only with `--no-prep`).

`nix develop -c pnpm check` passes on each commit. A lint holds every
function to a cyclomatic complexity of 20; `src/server/app.ts` has a figure
of its own, 47, that may not rise. No model calls.

Budget: 20 minutes.
