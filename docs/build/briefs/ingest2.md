# Brief: ingest, fixes from an independent review

You own: `src/ingest/**` and `test/ingest/**`.

The review is `docs/research/23-review-ingest.md`. Fix these findings, each
reproduced as a failing test first; leave the others and say which.

1. **Temporary files never follow a link** (finding 1): every
   write-then-rename uses a fresh, unpredictable name created exclusively in
   the same folder. An owner's recording must never be opened for writing.
2. **The cache knows which folder it describes** (finding 3): the key
   includes the episode folder's absolute path.
3. **A deadline stops podio and its workers** (finding 5): start it in its
   own process group and stop the group.
4. **The length of a take** (findings 7 and 8), in `probe.ts`. The rule that
   a recording is only as long as it has both picture and sound for applies
   to a host's take, not to a screen share or any other file, which are as
   long as their picture. And the sound's length in frames is computed
   exactly, from the stream's `duration_ts` and `time_base` (or its sample
   count and rate), not from a rounded decimal: 52,000 samples at 48 kHz are
   26 frames. The real takes must still measure as they do now: ep29's
   prepared Josh take 85942 frames, its part 85941; ep30 part 1 as a raw
   episode 24937.

Budget: 30 minutes.
