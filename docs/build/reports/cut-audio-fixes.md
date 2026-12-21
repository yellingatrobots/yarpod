## Done

1. **Finding 2**: a bumper is beside a join only for a stretch of the show, so the cold open's last cut keeps its early entry. New property (the show's bumpers change no cold-open sound) and the review's example. The sync oracle in the tests had the same global lookup and is corrected.
2. **Finding 1**: `segmentTurns` reads each host's sounds from `derive`, between the segment's mark and the next on the output clock. Words left out are gone; words brought back are kept.
3. **Finding 3**: `trimToEpisode` pulls a shortened cut's audio inside core's bounds (new `cutAudioInside` in core). The log line and the `decisions-trimmed` event name each value.
4. **Design finding**: an empty range returns before any part is scanned; own audio uses `stretch.part`.

## Evidence

- `nix develop -c pnpm check`: baseline 910 passed, 6 skipped; final tree 918 passed, 6 skipped.
- Each new test failed before its fix, for the finding's reason.
- Scratch comparisons, not committed: setup turns at audio 0 equal the old ones (1497 generated segments); `derive` equals its previous version (2000 scenarios).

## Not done

- No render on real media; no model call.
- One full run during step 3 had one failure, at the existing "at a lone cut" property. I did not capture the cause; five later runs passed. That test takes 3.6 s alone.

## For review

1. Setup turns now come in heard order, on the output clock. A word run on past a join that carries a segment mark goes to the later segment.
2. `segmentTurns` now asserts on invalid decisions, through `derive`.
3. Only `in` above the cut's length and `out` below minus it are pulled: `{in:-10,out:-10}` at 9 frames becomes `{in:-10,out:-9}`.
4. `Trim` gained a required `audio` list; proposals read trimmed get the same repair.
5. `cutAudioInside` is new core API; `src/ui/trim.ts` could use it.

## Commits

```
c0654f1 derive looks up no part for an empty range, and uses a stretch's own part
3fbaf86 An episode measured shorter still opens when a trimmed cut has audio of its own
098c1e4 A segment's setup is told what each host is heard saying
c40f099 A bumper of the show does not touch the cold open's audio
```
