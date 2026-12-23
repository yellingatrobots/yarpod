# Review of the event log as the episode

Eight reviews of branch `event-sourced-episode`, by Codex (OpenAI), read-only,
with no knowledge of the session that wrote the code. The code is by Claude
Opus 5.6. Each review is as the reviewer wrote it. What was not changed, and
why, is at the end; every other finding was fixed.

## Review 1, of `d14445f` (the decisions replayed)

Blockers exist.

1. **blocker — `src/server/store.ts:268–275`, `src/core/events.ts:173–184`**  
   The old server accepts revision 1, appends revision 2, fails to replace `decisions.json`, and refuses revision 2. The owner stops the server without retrying. On upgrade, replay accepts revision 2 and `adopt()` overwrites the last accepted decisions.  
   **Fix:** Reconcile legacy logs against the last saved revision during migration. Record the confirmed state in a durable migration event before replacing the projection.

2. **blocker — `src/core/events.ts:173–181`**  
   The old server opens an episode with `decisions.json` at revision 7 and no log. It accepts revision 8 and writes its first `change` event. The new server expects revision 1 and refuses to open the episode. A revision-0 import with existing decisions can also silently lose those decisions on replay.  
   **Fix:** Import the validated legacy snapshot as a migration checkpoint. Support historical events before that checkpoint without assuming an empty revision-0 history.

3. **blocker — `src/server/store.ts:286–311`**  
   A change reaches the file in full. `sync()` fails. Truncation also fails. The server reports the change as refused and retains the rollback offset only in memory. Restart before another write. Replay accepts the refused change. The same failure occurs if the write stops immediately before the newline and startup supplies it.  
   **Fix:** Persist a recovery record containing the previous committed byte offset before appending. Make rollback durable before reporting refusal. Recover unresolved writes before replay.

4. **blocker — `src/server/store.ts:277–279,298,381–386`, `src/server/app.ts:417–423`**  
   Submit two valid, non-overlapping cuts whose IDs are the configured Comfy key and `<redacted>`. Validation accepts both. Redaction gives both logged puts the same ID. Memory contains two cuts. Replay replaces the first with the second. An accepted cut disappears after restart.  
   **Fix:** Reject commands whose redaction changes structural fields. Redact permitted text before validation and derive memory, events and the disk projection from the same accepted values.

5. **should fix — `src/core/events.ts:173–176`, `src/server/main.ts:217`**  
   The old server measures 1,000 frames. The owner adds a cut without changing the default show range. The saved show ends at frame 1,000. Replace the recording with one measuring 1,200 frames and upgrade. Replay constructs a new default show ending at 1,200 and publishes 200 additional frames without an edit or revision change.  
   **Fix:** Preserve the original show range during legacy migration. Record it in the migration checkpoint.

6. **should fix — `src/server/store.ts:230–243`, `src/assist/learn.ts:105–112`**  
   A completed log line contains an invalid UTF-8 byte inside a quoted prompt. Both readers replace the byte with `U+FFFD`. JSON parsing succeeds and replay changes the prompt silently. If an unfinished line follows, the replacement also changes the calculated truncation offset.  
   **Fix:** Read bytes, locate the final newline by byte offset, and decode completed lines with fatal UTF-8 validation. Report the offending line. Truncate using the original byte offset.

7. **should fix — `src/assist/learn.ts:130–134,174–185`**  
   A legacy proposal application puts every ID from proposal 3. Saving fails. A subsequent manual edit succeeds under the same revision. There is no `proposal-applied` event. Decision replay discards the refused application, but Learn includes it in `changes` and selects proposal 3 as the applied proposal.  
   **Fix:** Share the accepted-change selection logic between replay and Learn. Exclude superseded revisions before proposal matching.

8. **should fix — `src/assist/main.ts:94–95,117,206`**  
   Open a read-only episode. The server saves accepted edits in the hashed XDG state directory. Run Learn or setup. Both read `<episode>/yarpod` and either fail or use an older log.  
   **Fix:** Share the server’s state-directory resolution with both commands, including the hashed fallback path.

9. **minor — `test/server/store-writer.ts:17–20`, `test/server/store.test.ts:281–300`**  
   The helper commits `small`, refuses `large`, then commits `after` with a decision list that omits `small`. The log retains both accepted cuts. `decisions.json` contains only `after` and the show. The test passes despite that disagreement.  
   **Fix:** Retain all previously accepted decisions in the helper. Assert that the disk projection equals the reopened state before any repair.

10. **minor — `docs/design/event-log.md:80`, `src/server/store.ts:389–390`**  
    Record an enhancement before the first edit. The log starts with `enhanced`. The first edit then appends `episode-started` and `change`. The documentation says `episode-started` is the first event.  
    **Fix:** Describe `episode-started` as the first decision event in a new log.

## Review 2, of `2f61c45` (stills and videos)

Blockers exist.

1. **blocker — `src/server/app.ts:912–923,959–963,1034–1046`**  
   Video A is filed and placed. The owner selects video B while A’s still is being filed. The server stops before `video-ended` for A. Restart finds B’s path different from A’s and puts A back, creating another revision and undoing the owner’s choice. The same overwrite occurs when A finishes after B without a restart.  
   **Fix:** Record the slot’s video version at request time and the job ID in the placement change. Inside the serialized mutation, skip an already applied job and refuse to replace a video changed since the request.

2. **blocker — `src/server/app.ts:636,776–792,984–998,1773–1778`, `src/server/main.ts:202`**  
   Server A closes with a stills agent running. The episode lock is released. Server B starts and writes `stills-interrupted`. A’s agent finishes and A appends `still-made` and `stills-ended`. The next start fails because `openWork` rejects an event after interruption. A submitted video can likewise be collected and placed by both servers.  
   **Fix:** Give shutdown an awaited completion point. Stop accepting work, prevent old callbacks from starting writes, drain pending writes, and release the episode lock last. Test with an agent that resolves after A closes.

3. **blocker — `src/server/app.ts:943–957,987–994`, `src/server/lineage.ts:144–155`**  
   Comfy completes a paid job. The download fails temporarily, or the library is unavailable after download. `logged` writes `video-ended` with a failure. Restart skips the job even though its Comfy ID or downloaded file is available. A missing Comfy key during restart also permanently ends a submitted job.  
   **Fix:** Distinguish terminal provider outcomes from recoverable collection and filing failures. Record the failure without closing recoverable work. Resume from the last successful event with bounded retries.

4. **blocker — `src/server/app.ts:765–792`, `src/server/stills.ts:95–104`**  
   The first `still-made` write fails temporarily. Every subsequent callback chains onto the rejected `written` promise, so none of its events is attempted. The disk recovers before `stills-ended` is written. The set ends as failed with missing candidates. Restart skips it because it has ended, leaving complete pictures permanently absent from the projection.  
   **Fix:** Keep the write queue usable after an error. Reconcile missing candidates against the set’s folder before ending it. Leave the set recoverable if reconciliation cannot be recorded.

5. **blocker — `src/server/store.ts:284–287,405–409`, `src/server/fit.ts:174–177`, `src/server/app.ts:303–318`**  
   An older server saves two valid cuts whose IDs are the Comfy key and `<redacted>`. Its `decisions.json` contains both original IDs. Migration validates that snapshot, then redacts both IDs to `<redacted>` when writing `episode-started`. The running application retains the original IDs. Restart rejects the duplicate IDs. A legacy prompt containing the key also changes between the first and second start.  
   **Fix:** Redact and validate the migration snapshot before adopting it. Reject structural collisions before appending anything. Initialize the application from the exact adopted values.

6. **blocker — `src/server/store.ts:283–287`, `src/core/events.ts:198–207`**  
   On a new episode, the old server appends revision 1. Writing the first `decisions.json` fails. The server refuses the edit and stops. Upgrade finds no snapshot, replays revision 1 from defaults, and adopts the refused edit. The migration rule still fails for the first refused save.  
   **Fix:** Treat a legacy change history without a snapshot as ambiguous. Require explicit recovery of that history before recording it as accepted.

7. **should fix — `src/server/app.ts:766–792`, `src/core/generation.ts:123–125`**  
   A generator calls `started`, reports an alternate, then rejects while the first write is pending. The rejection bypasses `await written`. `stills-ended` can enter the store queue before the alternate. A callback arriving after rejection has the same effect. The next projection throws `EventError`, breaking `GET /api/stills` and startup.  
   **Fix:** Stop accepting callbacks when generation settles. Drain all accepted writes on both success and failure before appending the terminal event. Make the generator await all running agents before rejecting.

8. **should fix — `src/server/app.ts:1012–1020,899–904`**  
   A video request names a symbolic link to an allowed picture. `stillOf` resolves and checks it, but the result is discarded. The link changes while the job waits. Generation uploads a different file through the original path, without repeating the confinement check.  
   **Fix:** Record the validated real path. Resolve and check the recorded path again immediately before upload.

9. **should fix — `src/server/app.ts:951–957`, `src/generate/filing.ts:48–57`**  
   The library copy finishes. The process stops before `video-filed` is appended. Restart sees `video-made`, finds the original library name occupied, and files the same video again under `_2`. A stop during copying can also leave a partial library file under its final name.  
   **Fix:** Record the intended destination before copying. Publish a complete temporary copy atomically. On recovery, verify and reuse an existing matching destination.

10. **should fix — `src/server/jobs.ts:66–70`, `src/server/main.ts:245`, `src/core/generation.ts:188–190,278–281`**  
    Two application instances use the default `jobRun` on the same episode. Both allocate `stills-1` for their first set. The second request is appended successfully, then every stills projection rejects the duplicate. Repeated video IDs similarly break recovery. Production uses a wall-clock millisecond, which can repeat after a clock correction.  
    **Fix:** Allocate IDs against the existing log or use a unique run identifier by default. Check uniqueness before appending. Test two successive instances without supplying distinct run names.

11. **should fix — `src/core/events.ts:66–76`, `src/server/store.ts:253–258`**  
    A final JSON event lacks its newline and contains invalid UTF-8 inside a quoted prompt. The nonfatal decoder substitutes `U+FFFD`. `isWholeEvent` accepts the result and appends a newline to the original invalid bytes. The first start serves changed text. The next start rejects the completed line.  
    **Fix:** Decode the tail with fatal UTF-8 before accepting it as a complete event. Discard an incomplete tail using its original byte offset. Report the offending line number for invalid completed lines.

12. **should fix — `src/assist/learn.ts:115–121,138–145,185–196`**  
    The old server writes a proposal application at revision 8, fails to save it, and stops with `decisions.json` at revision 7. Migration records revision 7 as `episode-started`. Learn retains the refused revision 8 because no later change replaced it. Without an explicit application event, Learn can select the refused proposal.  
    **Fix:** Exclude pre-migration changes above the checkpoint revision before matching proposals. Share the accepted-history selection with migration.

13. **should fix — `src/ui/slots.ts:247–250,289–300`**  
    Request A returns and frees Generate. The owner starts request B. A finishes while B’s POST is outstanding. A’s completion handler deletes B’s `pending` entry. The next gallery redraw enables Generate and permits another request before B returns.  
    **Fix:** Handle stills completion before deleting `pending`. Only the corresponding POST completion should release the stills request.

14. **minor — `test/generate/video.test.ts:69–79,251–265`**  
    Replace the recovered Comfy ID passed to `status` or `outputsOf` with an unrelated ID. The successful recovery test still passes because the fake accepts every ID and records only the download.  
    **Fix:** Assert the exact job ID supplied to both methods and the save node supplied to `outputsOf`.

15. **minor — `docs/design/api.md:318–324`, `src/server/app.ts:833–837,1091–1098`**  
    Pick generated artwork or start a bake-off with a generated still. Both events retain the absolute request path. Moving the episode leaves those paths pointing at the old folder. The API documentation promises relative paths for files in the state folder.  
    **Fix:** Apply `inLog` to state-folder paths in these events, or document the remaining absolute-path fields explicitly.

## Review 3, of `ed04f1a` (blockers and should-fix only)

Blockers remain.

1. **Blocker — `src/core/generation.ts:354–361`, `src/server/app.ts:931–940`**

   Generate A and place it. Replace it with B. Request C. While C runs, the owner selects A again through `POST /api/decisions`. C finishes and replaces A.

   `placeOf` finds A’s original `video-filed` event and treats the owner’s selection as an automatic placement from an earlier request. The API accepts the previously filed library video.

   **Fix:** Record the generating job ID on each automatic placement change. Permit replacement only when the latest video change was an automatic placement from an earlier request. Protect every subsequent manual selection.

2. **Blocker — `src/generate/video.ts:108–115,131–158`, `src/server/app.ts:996–1014,1062–1064`**

   Comfy accepts a video. The server records `video-submitted`. Five status requests fail during a network outage. Cancellation fails too. Comfy completes and bills the job. The server records `video-ended`, and every restart skips it.

   `cancelled` converts cancellation failure into text. `waitForJob` throws `VideoOverError` regardless of cancellation success. The deadline path has the same defect.

   **Fix:** Record `video-stalled` when cancellation fails or the provider’s terminal state remains unknown. Resume collection by the recorded Comfy ID. End the job only after confirmed cancellation or another terminal provider outcome.

3. **Blocker — `src/server/store.ts:389–394,432–434`, `src/server/app.ts:1801–1809`, `src/server/main.ts:202`**

   Server A queues a `still-made` write behind another pending write. A closes and releases the episode lock. Server B opens the log before the queued write runs and appends `stills-interrupted`. A’s queued write then appends `still-made`. The next start rejects the event because the set has ended.

   `close()` rejects future calls to `inTurn`. Writes already chained onto `settled` still execute. Lock release does not wait for them.

   **Fix:** Make shutdown awaitable. Reject new writes, await the existing write queue, and release the episode lock last. Test with a write accepted before shutdown and delayed until another server attempts to open the episode.

4. **Blocker — `src/server/generation.ts:145–156,194–198`, `src/server/app.ts:916–917,1064–1069,1801–1809`, `src/generate/video.ts:252–261`**

   Five videos occupy the generation queue. A sixth records `video-requested` and waits. The application closes. A running job finishes, freeing a place. The sixth job uploads and submits to Comfy after closure. Its `video-submitted` write fails because the store is closed. Cancellation fails. Comfy bills the job, and restart ends the request without its Comfy ID.

   The generation queue continues starting work after application closure. Closing the store does not stop submission.

   **Fix:** Cancel queued work during shutdown. Check cancellation immediately before submission. Keep the store available until every submission already in flight has recorded its provider ID or confirmed cancellation.

5. **Should fix — `src/server/app.ts:1039–1048,912–914`, `src/server/generation.ts:194–198`**

   Request a video through a symbolic link to picture A. The server validates A but records the link. Change the link to another allowed picture B before `videoFromModel` resolves it. The paid job uses B.

   The second confinement check accepts B. Both paths are permitted, but the selected picture has changed. The generation queue also runs after the second check.

   **Fix:** Record the resolved path returned by the first `stillOf` call. Revalidate that recorded path inside the generation queue immediately before upload. Reject a changed target.

## Review 4, of `67e545c` and `6d8d965` (all other state as events)

Blockers exist.

1. **blocker — `src/generate/video.ts:263–272`, `src/server/app.ts:1175–1190,1269–1273`**

   Comfy accepts a submission. Writing `video-submitted` or `bakeoff-submitted` fails. Cancellation fails. The disk becomes writable again. The server records a terminal failure because the projection has no submission. Comfy completes and bills the job. No restart fetches it.

   **Fix:** Preserve the returned Comfy ID in a typed error. Retry recording the submission before recording a stall. Keep the job open until collection or confirmed cancellation.

2. **blocker — `src/generate/comfy.ts:311–314`, `src/generate/video.ts:113–115,137–142,159–166`**

   A submitted job finishes between the last status check and the cancellation request. The queue deletion endpoint returns successful JSON. The client discards the response and reports cancellation. The server treats the job as terminal without checking whether it completed. The paid output is never fetched.

   **Fix:** Verify the provider's terminal state after requesting cancellation. Fetch successful output. Keep an unconfirmed cancellation stalled.

3. **blocker — `src/server/app.ts:1971–1985,2243–2246`, `src/server/main.ts:263`, `src/server/jobs.ts:56–59`**

   Restart with unfinished stills. While `keepPictures` awaits filesystem operations, the server accepts a new video request. `resumeVideos` subsequently reads that new request from the live log. If submission is pending, recovery writes `video-ended`. The original worker then writes `video-submitted`. `projectVideos` throws `EventError` because the job has ended. `/api/jobs` and `/api/videos` fail. If submission was already recorded, recovery starts a second collector for the same job.

   The same race lets recovery start a newly requested render, Learn job or proposer twice.

   **Fix:** Keep the server in its starting state until recovery has registered all unfinished work. Take one immutable startup snapshot before the first await. Reject duplicate running job IDs in `jobs.start`.

4. **blocker — `src/core/editor.ts:134–160`, `src/ui/app.ts:99,277–280,328–346`, `src/ui/view.ts:134–144`**

   Edit a cover or thumbnail prompt. The resulting `change` makes `art` the selected decision in `projectPlace`. Refresh in Watch. Startup selects `art`, which `ordered` excludes. Watch creates no active inspector. `el(".editor")` throws and startup stops. The same selection survives a server restart.

   **Fix:** Exclude artwork from decision selection in both the projection and `POST /api/place`. Restore selection only from `ordered(state)`. Keep artwork selection in the panel state.

5. **blocker — `src/core/generation.ts:438–451`, `src/server/app.ts:1073–1075,1213–1229`**

   Apply a proposal that carries segment A to B. Apply another proposal that retains B and introduces a new, empty segment with ID A. Request a video for the new A. `videosNow` applies the historical A→B mapping to the new request. `runVideo` receives B and can replace B's video with the paid video requested for A. New stills and bake-offs also appear under B.

   Proposer IDs are derived from frame positions, so a later proposal can reuse them.

   **Fix:** Resolve each job through only the `carried` events after its request. Track slot identity independently of reusable decision IDs.

6. **should fix — `src/server/app.ts:1097–1117,1131–1157`**

   Request a video for A. Apply a proposal that carries A to B while Comfy runs. The worker retains its original `work.slot`. Collection and filing succeed. Placement looks for A, records a terminal failure when A is gone, and never places the video in B. Restarting before collection gives a different result because recovery recomputes the slot.

   **Fix:** Resolve the request's current slot inside the serialized placement mutation. Use that destination for placement checks and still filing.

7. **should fix — `src/server/credits.ts:53–61`, `src/generate/ledger.ts:134–166`**

   The first reservation fails to append. `ledger.release` restores the balance but leaves the reservation counter at 1. The next reservation succeeds as `2:model/name`. Restart. Replay counts one reservation. Request the same model and name again. The ledger generates `2:model/name` and throws `reserved twice` while the earlier reservation remains active.

   **Fix:** Allocate IDs independently of the count of persisted reservations, or advance the counter past the highest persisted sequence number. Test a failed append followed by a successful reservation, restart and repeat request.

8. **should fix — `src/generate/bakeoff.ts:52–69`, `src/server/app.ts:1288–1296`, `src/server/credits.ts:53–68`**

   Reserve the first model of a bake-off. Stop the process before reserving the second model or uploading the still. Restart. Recovery ends both models as unknown submissions. The first reservation remains counted permanently, although submission could not have started. The reservation event has no job or model association suitable for recovery.

   **Fix:** Associate reservations with the job and model. Persist a submission-intent event immediately before each external submission. Release abandoned reservations that have no submission intent. Retain reservations with an uncertain submission outcome.

9. **should fix — `src/server/app.ts:1279–1284`**

   A bake-off video downloads successfully. `bakeoff-made` is recorded and probing succeeds. Writing the successful `bakeoff-result` fails once. The catch block treats the write failure as a probe failure and writes a terminal failed result. The paid video disappears from comparison even though it was measured successfully.

   **Fix:** Catch only the probe failure. Let a failed result append leave the model open for recovery.

10. **should fix — `src/server/app.ts:1354–1359,1393–1399`, `src/ui/videos.ts:63–73`, `src/ui/slots.ts:171–186`**

    Model A completes. Paid model B stalls during download. `/api/jobs` reports failure, but `/api/videos` reports the bake-off as running. The page hides A's comparison, disables Bake-off and polls indefinitely. Refresh restores the same condition.

    **Fix:** Expose stalled models and distinguish active execution from work awaiting restart. Allow comparison of completed results and another bake-off while collection is stalled.

11. **should fix — `src/server/proposals.ts:131–138,187–196`**

    Pick a model and length on an otherwise empty slot. Apply a proposal. `isFilled` ignores both fields, so the slot receives the proposal's defaults. A changed `musicHeadFrames` alone is lost the same way.

    **Fix:** Include explicit model and length selections and nondefault music timing in the carry predicate. Test each field independently.

12. **should fix — `src/server/proposals.ts:194–216`, `src/server/app.ts:589–595`, `src/core/parse.ts:679–685`**

    Write a prompt in a segment at frame 100. Apply a valid proposal with no segments and a cut covering `[90,110)`. `carrySlots` retains the unmatched segment at frame 100. Parsing rejects the combined edit with 422. A proposal that shortens the show past the retained segment fails similarly. Before this range, a prompt alone did not prevent application.

    **Fix:** Resolve unmatched slots against the proposed show and cuts before applying. Preserve their contents at valid positions or present an explicit conflict-resolution choice.

13. **should fix — `src/ui/app.ts:260–264,382–395,688–700`, `src/ui/slots.ts:99–101`**

    Finish generating stills for A and pick one. Apply a proposal that carries A to B. The decisions update, but neither completed generation list refreshes. The cached stills remain under A. B shows no picked still and cannot generate video. Refreshing the page restores the pick and gallery.

    **Fix:** Refresh both generation lists after a proposal application or any revision that changes slot ownership. Update completed job destinations too.

14. **should fix — `src/core/editor.ts:183–205`**

    Write prompts P and Q in A. Apply a proposal carrying A to B. Undo for B has no previous prompt because history is keyed only by decision ID. If B previously held another slot, Undo can restore that slot's unrelated prompt.

    **Fix:** Transfer prompt histories simultaneously using `carried` before processing the proposal's puts. Clear histories for newly created slot identities.

15. **should fix — `src/server/app.ts:1520–1525,1954–1959`**

    Stop a recording. The server appends `voice-over-stopped`, prepares the recording and commits its placement with the job ID. The process stops before `voice-over-ended`. Restart prepares and places the same recording again. Recovery adds a second revision and resets the voice-over's range and offset. A newer take placed while recovery runs can also be overwritten.

    **Fix:** Check for an existing placement change with that job ID before preparing or placing. Complete an already placed job from its recorded result. Guard pending placement against a newer take.

16. **should fix — `src/server/app.ts:393–400,1533–1536`, `src/ui/voice.ts:232–236,258–270,450–458`**

    Start recording for A. Apply a proposal that carries A to B. Reload the page. `/api/jobs` reports B, so the adopted Stop control sends the request for B. `voiceStop` requires the original A and returns 409. The page clears its recording operation while the microphone remains occupied.

    **Fix:** Identify the recording by job ID when stopping it, or expose the original request slot separately from its current display destination.

17. **should fix — `src/server/app.ts:1971–1979,2243–2246`, `src/server/stills.ts:89–119`**

    An unfinished stills directory becomes unreadable. A submitted video and a paid bake-off also await recovery. `keepPictures` throws on `readdir`. The outer recovery catch logs the error and abandons every remaining job. Each restart encounters the same directory first. Neither paid job is fetched.

    **Fix:** Isolate recovery failures per job. Record or report the affected job's failure and continue registering independent work.

18. **should fix — `src/server/app.ts:589–599`, `src/server/learn.ts:165–181,240–248`, `src/assist/learn.ts:151–173`**

    Apply proposal 1, then proposal 2. Stop after the `change` for proposal 2 commits but before `proposal-applied` is appended. Restart. The edit contains proposal 2, but Learn compares it against proposal 1. Learn also fails if proposal 2's conversation file is missing, even when `proposal-made` contains its decisions.

    **Fix:** Read the applied proposal number from the committed `change`. Use `proposal-applied` for older history. Read proposal decisions and notes from `proposal-made`, with file fallback for older proposals only.

19. **should fix — `src/server/learn.ts:86–101,130–149`**

    Draft lesson 1. Remove its generated `.md` and `.json` copies while retaining the event log. Draft another lesson. File-based allocation reuses number 1. `findLast` now returns the second draft for both references. An older review page can accept different instructions from those it displayed.

    **Fix:** Allocate above the highest lesson number in both the log and the directory. Reject duplicate draft numbers during replay.

20. **should fix — `src/ui/app.ts:416–424`, `src/ui/place.ts:57–66`**

    Save an edit to A. Before the response arrives, select B. The selection waits in the 300 ms queue. A's response calls `at.changed(A)` and deletes B's pending selection. The page still shows B. Refresh returns to A.

    **Fix:** Capture the selection sequence when saving starts. Acknowledge the edit only if no later selection occurred.

21. **should fix — `src/ui/place.ts:27–51`**

    Change marks, selection and a preference within 300 ms. Reload before the timer fires. `pagehide` schedules the flush. Only the first request can start before its response is awaited. Destruction of the page prevents subsequent requests from starting. `keepalive` protects only requests already dispatched.

    **Fix:** Send pending steps in one ordered keepalive request. Apply the batch in order on the server.

22. **should fix — `src/ui/api.ts:142,169–175`, `src/ui/learn.ts:105–115`**

    Initial connection starts two job refreshes. Both can launch `GET /api/learn`. The first displays a waiting draft. Dismiss it successfully. The delayed second response calls `finished` and restores the dismissed draft. An older answer can likewise replace a newer Learn result.

    **Fix:** Give lesson reads a sequence number. Invalidate outstanding reads on start, completion, acceptance and dismissal. Apply only the latest valid response.

23. **minor — `src/ui/app.ts:679–682`, `src/ui/learn.ts:113–114`**

    Open a waiting lesson and refresh. The saved panel is `lesson`. Startup explicitly skips that panel, and adoption calls `finished(job, false)`. The draft returns with its panel closed.

    **Fix:** Restore the lesson panel after adoption confirms that its draft still waits for review.

24. **minor — `test/server/place.test.ts:217–238`**

    The import-once test empties `ledger.jsonl` before reopening. Remove the `credits-imported` guard from `openCredits`. The test still passes because the second read finds no entries.

    **Fix:** Leave the original ledger intact across multiple opens and assert one import and an unchanged balance. Replace the file with invalid JSON before another open to verify it is never read again.

## Review 5, of `2d89088` (the fixes for review 4)

Blockers remain.

1. **Blocker — `src/server/app.ts:1284–1295,1365–1375`, `src/core/generation.ts:257,375` — Duplicate paid submissions on upgrade.**

   Run the parent commit. Comfy accepts a video or bake-off entry. Stop before `-submitted` is written. Start this commit. The older writer sent jobs without `-submitting`. Replay initializes `sending` to false, so recovery submits the job again if the ceiling permits.

   **Fix** — Version the request events. Resubmit only requests written by a version that guarantees submission intent. Treat older requests without a recorded submission as unknown.

2. **Blocker — `src/core/generation.ts:435–438`, `src/server/app.ts:1426–1431,1466–1476`, `src/ui/slots.ts:172–180` — Bake-off remains disabled permanently.**

   Model A succeeds. Model B stalls during polling. Restart. Comfy now reports B failed or refused. `bakeoff-result` retains B's previous `stalled` value. `runBakeoff` throws before writing `bakeoff-ended`. The video list finds no unfinished entries, so it reports running. Every subsequent restart repeats this sequence without collecting anything. The page disables Bake-off and hides A's comparison.

   **Fix** — Clear `stalled` when recording a result. Count stalls only among entries without results. End a bake-off when every entry has a result.

3. **Blocker — `src/server/app.ts:2063–2082` — Recovery can overwrite a newer voice-over after a second restart.**

   Stop recording A. Kill the server after `voice-over-stopped`. Restart and let preparation of A run slowly. Record and place take B through another API client. Kill the server before A finishes. Restart again. Recovery captures B as `held`, so its comparison succeeds and A replaces B, including B's trim and offset.

   Recovery registers A without occupying the microphone. The guard checks what existed at the latest restart.

   **Fix** — Derive the expected recording from the log at A's request. Reject placement if a subsequent change replaced or removed that recording. Resolve the destination inside `mutate`.

4. **Blocker — `src/server/proposals.ts:133–143,179–185,232–234`, `src/core/generation.ts:472–478` — Applying a proposal can orphan generated stills.**

   Generate stills for A. Clear its prompt without picking a candidate. Leave all other slot fields at their defaults. Apply a proposal replacing A with B. `isFilled` returns false, so A receives no destination. Its completed sets remain under A and disappear from the available galleries. A later proposal reusing A exposes them in an unrelated slot.

   The generation history exists independently of the current slot fields. The same problem affects an otherwise empty slot with a recording in progress.

   **Fix** — Include slots with generation history or outstanding work in the carry calculation. Record their destinations even when all decision fields are empty.

5. **Blocker — `src/ui/app.ts:384–393`, `src/ui/slots.ts:99–101` — A proposal can move a picked still without refreshing its gallery.**

   Start with segments A and B in that order. Move A near B and pick a still in A. Leave B empty. Reapply a proposal containing the original A and B in the same order. Nearest-time matching carries A's contents to B. The ordered IDs remain unchanged, so `renamed` is false. B has the saved pick but its cached gallery lacks the picture. Video generation remains unavailable until refresh.

   **Fix** — Refresh the generation and job lists on every proposal application, including applications received through a revision notification. Use an explicit ownership revision if unnecessary reads matter.

6. **Blocker — `src/server/app.ts:1810–1831` — An older review page can dismiss or hide a newer lesson.**

   Open draft 1 in two tabs. Dismiss it in one tab and complete Learn again, producing draft 2. Click Dismiss in the older tab. The request names no job. `learnDismiss` dismisses draft 2. Accepting draft 1 instead also hides draft 2 because `lessonWaiting` treats any subsequent acceptance as closing the latest draft.

   **Fix** — Include the displayed job and draft identifiers in both commands. Reject stale commands with 409. Match acceptance and dismissal events to their own drafts during replay.

7. **Should fix — `src/ui/place.ts:32–49,59` — Leaving the page still loses pending steps when a request is outstanding.**

   Select A and let the timer dispatch its request. Before the response arrives, select B and change marks. Reload. `pagehide` queues the second batch behind `sending.then(said)`. Destruction of the page prevents that callback from dispatching its request. Only A was sent with `keepalive`.

   **Fix** — Dispatch the final batch immediately on `pagehide`. Give batches ordered sequence numbers so a delayed earlier request cannot overwrite the final one.

8. **Should fix — `src/server/app.ts:1848–1855` — A place batch can commit partially.**

   Submit valid selection, marks and preference steps. The first append succeeds and the second fails, or the process stops between appends. Replay restores only the selection. The API promises all-or-none application, but each step has a separate write.

   **Fix** — Validate and project the entire batch in order, then persist it as one event or one atomic store operation with recovery for incomplete batches.

9. **Should fix — `src/server/app.ts:1585–1606,1615–1619,2080`, `src/ui/voice.ts:258–273` — Recording ownership can become stale across two proposal applications.**

   Start recording under A. Apply a proposal carrying A to B. Reload and adopt the recording under B. Apply another proposal carrying B to C. Stop from the adopted control. The server accepts A or C only, returns 409 and the page clears its recording operation while the microphone remains occupied.

   **Fix** — Stop by recording job ID. Resolve the destination inside the serialized placement mutation so another proposal cannot invalidate the lookup before placement.

## Review 6, of `ca53276` (the fixes for review 5, blockers only)

Blockers remain.

1. **`src/server/app.ts:617–619,1546–1560` — Recording assigned to the wrong slot.**

   Start recording for empty A in one tab. While `mkdtemp` runs, apply a proposal in the other tab that replaces A with B and reuses A elsewhere. `slotsUsed()` sees no request yet. The recording request then enters the log after the proposal. Stop places the recording in the unrelated A. If A disappeared, placement fails.

   **Fix** — Serialize slot validation and request persistence with proposal application. Bind the request to the original slot and revision before asynchronous preparation. Apply the same protection to `askStills` at lines 936–939.

2. **`src/server/app.ts:2113–2126` — Recovery reverses an explicit recording removal.**

   Start with an empty slot. Stop take A and kill the server after `voice-over-stopped`. Restart with slow preparation. Through another API client, record B, place it, then remove it. Recovery sees `null` both before A's request and now. It places A despite the owner's removal.

   **Fix** — Replay recording changes since the request, following carried destinations. Refuse placement after any intervening recording replacement or removal, even when the final path equals the original path.

3. **`src/server/app.ts:1839–1843,1851–1861` — A stale acceptance invalidates the newer lesson.**

   Open draft 1 in two tabs. Dismiss it in one and generate draft 2. Accept draft 1 in the older tab. Both drafts have the same instruction base, so acceptance succeeds. Accepting draft 2 now returns 409 because its base has changed. Its proposed instructions can no longer be accepted through the page.

   **Fix** — Require the displayed job and draft identifiers on acceptance. Verify both against the waiting lesson before writing instructions. Serialize acceptance, dismissal and Learn completion. Return 409 for stale commands.

## Review 7, of `14af65f` (the fixes for review 6, blockers only)

Two blockers remain.

1. **`src/server/app.ts:528–531,1571–1588` — Recording goes to the wrong slot.**

   Start recording for empty A with no job history. While `mkdtemp` runs, apply a proposal in the second tab that puts B nearest the original A and reuses A elsewhere. Stop recording.

   `slotsUsed()` cannot see the pending request. The proposal records no carry for empty A. `slotNow()` therefore returns A, and the recording lands in the unrelated A. The new test gives A a prompt, which makes it eligible for carry.

   **Fix** — Serialize slot validation, asynchronous preparation and request persistence with proposal application. Alternatively, reserve the slot before preparation and include reservations in `slotsUsed()` until persistence completes.

2. **`src/server/app.ts:1870–1886,1891–1894` — Accepting a lesson invalidates a newer lesson in progress.**

   Open two tabs before starting Learn. Generate draft 1 in the first tab. Start Learn in the second tab. After Learn reads the standing instructions, accept draft 1 in the first tab while Learn is still generating draft 2.

   `lessonWaiting()` checks the last `learn-ended` event. Draft 1 still qualifies during the second run. Acceptance changes the instructions. Draft 2 finishes with the old base, so accepting it returns 409 permanently.

   **Fix** — Serialize Learn start, acceptance and dismissal. Reject acceptance while a newer Learn request is outstanding. Hold the serialization through the instructions write and acceptance event so a new Learn cannot read the old base during acceptance.

## Review 8, of `0e1e3de` (the fixes for review 7, blockers only)

One blocker remains.

**`src/server/app.ts:535–542` — Recording goes to the wrong slot.**

1. Tab 1 applies a proposal that moves empty A to nearby B and reuses A elsewhere.
2. `slotsUsed()` runs before any recording request. The proposal records no mapping for A.
3. While `store.commit()` awaits disk I/O, tab 2 starts recording for A. `current` still holds the old decisions.
4. `askFor()` registers its claim too late. Its queued write resolves A to A.
5. Stop recording. The take lands in the unrelated A.

One owner can trigger this with two tabs because `current` changes only after the asynchronous commit completes. The same race affects stills.

**Fix:** Capture the revision at slot validation. Inside `changeLast`, reject the request with 409 if an intervening proposal lacks a carry mapping for the original slot. Perform this check before recording or generation starts.

## Not changed

| Review | Finding | Why |
| --- | --- | --- |
| 1 | 3. A write that fails, whose removal fails too, then a restart | Two failures in a row. It is reported when it happens; under "Known faults" in `decisions.md` |
| 1 | 8. The `learn` and `setup` commands and an episode that cannot be written to | It was so before; under "Still open" in `decisions.md` |
| 2 | 6. An older log whose only change was refused, without `decisions.json` | Nothing on disk says that it was refused. The start says that it replayed the older changes |
| 2 | 9. A library copy that is interrupted | At worst a second copy or a partial one; under "Known faults" |
| 3 | 3, 4. Work that goes on after the app closed | Only tests close the app and live on. The real server ends with its process: nothing in `main.ts` calls `app.close()`. To be done when something does |
| 3 | 5. A symbolic link that is changed while a video waits | The page sends the paths the server gave it, and the target is confined to the episode's folders |
| 5 | 1. A video sent by an earlier commit of this branch, without `video-submitting` | No released yarpod wrote `video-requested`: the branch was never pushed before |

The fix for review 8 was not reviewed again.
