## Done

All three fixes are in, each reproduced as a failing test first and committed separately.

1. **Finding 4**: `isInside` now counts the folder itself as inside. A recording directly in the state folder finalizes; a sibling folder with the root's name as a prefix is still outside.
2. **Finding 2**: a browser change is refused with 400 when a voice-over's `finalized` resolves (`realpath`) to the same file as its `recorded`. Message: `"seg" has a voice-over whose finalized, P, is the same file as its recorded, Q`. The check runs beside slot-media confinement in `requireSlotMediaConfined`.
3. **Stat errors**: only `ENOENT` gives "is gone"; `ENOTDIR` gives "cannot be read: ENOTDIR…".

## Evidence

- `nix develop -c pnpm check` passed on each commit: 866, 867, then 868 tests passed, 6 skipped, 87 files.
- Each new test failed before its fix:
  - Fix 1: 409 "the recording's folder … is outside the episode's state folder".
  - Fix 2: 200 for the `./` spelling.
  - Fix 3: "is gone" where "cannot be read" was expected.

## Not done

- Findings 1 and 3, as instructed.
- A hard link to the recording still passes as `finalized`; `realpath` cannot see it, and a `dev`/`ino` comparison would.
- State loaded from disk is not checked until the first browser change.
- `ENOTDIR` still means "missing" in `realOrNull` and the `lstat` of `kept`.

For review:

- The same-file check runs on every voice-over in a browser change, not only new ones. If a held finalized file is later replaced by a link to its recording, every browser change gets 400 until the voice-over is removed. Files that are gone are skipped.
- A slot media path equal to a root itself now gets 422 "not a file" instead of 403.

## Commits

```
23c1435 server: a microphone's file under something that is no folder is not "gone"
7265bbe server: refuse a voice-over whose finalized leads to its recorded
0900630 server: a recording directly in the state folder can be finalized
```
