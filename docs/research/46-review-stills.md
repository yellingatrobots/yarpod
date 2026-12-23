# Review of the stills work: count, agents at work, stills that outlast a reload

Four reviews of branch `stills-count-and-status`, each by Codex (OpenAI),
read-only, with no knowledge of the session that wrote the code. The code is
by Claude Fable 5.2. Each review is as the reviewer wrote it. What was done
about each finding is at the end.

The owner's two reports (2026-12-23): the page let him ask for three stills
and no other number; and he saw neither the stills nor the agents making
them. Evidence for the second: his set for ep29 ended with three pictures in
`generated/` and a `stills` line in the event log, and the page showed none.
The page kept a set only in its own memory and learned of it from one job
event.

## Review 1, of `cc3d466`

**Two blockers.** Both can leave Generate disabled indefinitely in an open page. No server-side permanent 409 or legitimate registry assertion failure found.

1. **Blocker — `src/ui/art.ts:108–122, 150–153, 227–251`**  
   Start cover generation, then restart the server before completion. The new server has no completion event for the old job. The refreshed list has no running set, but `part.pending` still contains `"stills"`. Generate remains disabled across reconnects.  
   **Fix:** Limit the pending mark to saving and submitting the request. Release it after the initial refresh, as slots do. Use the registry for subsequent busy state. Test restart during generation.

2. **Blocker — `src/ui/stills.ts:105–125`, `src/ui/app.ts:647–655`**  
   A running set is displayed. Completion triggers overlapping refreshes. The latest GET fails, and `mine !== asked` discards an earlier successful response containing the finished set. No further event is required. Both Generate and the clock can remain active in their previous state indefinitely. A single failed terminal refresh has the same effect.  
   **Fix:** Track the newest successfully applied response. Retry failed refreshes with a bound and expose a manual retry on exhaustion. Test reversed responses, terminal GET failure and recovery.

3. **Should fix — `src/ui/art.ts:236–251`**  
   Select six covers and click Generate. While the prompt save is pending, change the thumbnail count to one. The cover POST reads the shared count after the save and requests one cover.  
   **Fix:** Capture the validated count alongside the prompt before awaiting `startStillsOnce`. Test with a deferred save.

4. **Should fix — `src/ui/slots.ts:303–305`, `src/ui/inspector.ts:247–254`**  
   Click a candidate while a field save is pending. Before that save resolves, another page replaces the set and supplies a picture at the same index. The delayed click selects the replacement picture. A subsequent video request can use a picture the owner never selected.  
   **Fix:** Bind the originating job ID and file to the button. Reject the delayed action if either no longer matches.

5. **Should fix — `src/server/app.ts:768–784`, `src/server/lineage.ts:126–133`**  
   Generation succeeds, then the event-log write fails. The registry reports `done`, Jobs reports `failed`, and a restart loses the set. The status line can show no error.  
   **Fix:** Finalize the registry after `logged()` resolves. On logging failure, retain the candidates and mark the set failed with the logging error. Test a rejected `store.record`.

6. **Should fix — `src/server/stills.ts:112–135`, `docs/design/api.md:191–200`, `test/server/stills.test.ts:281–303`**  
   A successful set followed by a failed set shows the failure until restart. After restart the older set reappears. The test explicitly requires this result. The contract promises the newest set and includes `failed` in its states.  
   **Fix:** Persist and restore failed sets, including their count and completed candidates. If restoring the latest successful set is intentional, specify that exception in the contract.

7. **Should fix — `test/server/generation.test.ts:142–144`, `test/server/stills.test.ts:179–203`**  
   **The existing test is weakened.** It now accepts arbitrarily many intermediate running events, including unrelated jobs. Both new event-reading loops lack an iteration bound. The two-second timeout applies to each read individually. The progress test also accepts zero progress until completion.  
   **Fix:** Assert the single waiting event emitted with the existing stub, then the terminal event. In the watcher test, read the expected number of events and assert job identity, messages and exact progress values.

8. **Minor — `src/server/app.ts:760–763`, `test/server/stills.test.ts:185–203`**  
   Each alternate emits two events. The first pairs the new finished count with the previous percentage. Both trigger full-list GETs. The test requires these duplicate messages.  
   **Fix:** Publish message and progress atomically. Assert one consistent update per alternate.

9. **Minor — `src/generate/stills.ts:346–348`**  
   The extracted reference validator converts every `stat` error into “reference image not found,” including permission and I/O failures. This existing behavior violates the error-handling rule.  
   **Fix:** Handle `ENOENT` and `ENOTDIR` explicitly. Propagate other errors.

10. **Minor — `test/ui/stills.test.ts:43–144`, `test/ui/art.test.ts:25–50`, `test/generate/stills.test.ts:230–259`**  
    The tests exercise markup and callback results but omit several integration risks.  
    **Fix:** Add coverage for count persistence and invalid storage, inspector change propagation, preserving a pick during sibling completion, clearing it on replacement, clock creation and cancellation, and a real watcher delivering one result while another agent remains unfinished. Exercise the queue through `openGeneration`.

11. **Minor — `docs/design/api.md:183–190, 210–215`**  
    The contract omits the explicit 400 for invalid counts and the same-target 409 for Art.  
    **Fix:** Specify both responses for both routes, including the integer requirement.

**Other checks:** No UI import-boundary or core-purity violation found. The count handler stops propagation before validation. Tile replacement by index is consistent with the generated single-element markup.

**Verification:** Confirmed branch tip `cc3d466`. `git diff --check` passed. Static review only. No server, tests or formatters run. The engineering skill was unavailable within the permitted repository boundary.

## Review 2, of `d998456`

**One blocker remains.**

1. **Blocker — `src/ui/stills.ts:135–158,172`**  
   A GET captures a running set. The job ends. A later GET exhausts all three attempts and marks the list stale. The earlier GET then returns. Its answer passes `mine < shown`, clears `stale`, and disables Generate again. The manual retry disappears. No further event is required. Reproduced in memory.  
   **Fix:** Record the request number that exhausted its retries. An older success may update the displayed list but must preserve that failure's stale flag. Add a test that delivers the older answer after exhaustion.

2. **Should fix — `src/ui/inspector.ts:247–254`, `src/ui/slots.ts:267–272`**  
   Select six slot stills, edit the prompt and click Generate. While the inspector awaits the prompt save, change the count to one. The delayed action reads the current input and requests one still. The Art fix leaves the equivalent slot race open.  
   **Fix:** Validate and capture the count in the inspector click handler before awaiting `fieldSave`. Pass the captured value to `generate`. Test with a deferred save.

3. **Should fix — `src/ui/stills.ts:138–153`, `test/ui/stills.test.ts:275–287`**  
   GET A fails and enters its retry delay. GET B starts and succeeds during that delay. A wakes and sends another GET because the supersession check runs only before sleeping. Reproduced one extra request. The test starts B before A fails, so it misses this ordering.  
   **Fix:** Check `mine < asked` immediately before every retry. Test supersession during the delay and assert the exact request count.

4. **Should fix — `src/ui/art.ts:110–119,237–248`, `src/ui/slots.ts:283–291`, `src/ui/api.ts:86–96`**  
   The POST succeeds. The initial list GET stalls. A completion event triggers another GET that returns the finished set. Art still holds its local pending mark until the initial GET settles. With a missed completion event, both panels can hold that mark through three 90-second request deadlines and two retry delays.  
   **Fix:** Release the submission mark when the POST succeeds. Start the list refresh independently. Test a stalled initial GET followed by a successful terminal refresh.

5. **Should fix — `src/ui/art.ts:194–199,267–272,308–311`**  
   Open Art with candidates already available from the shared list. The request for previously filed artwork remains pending. File a candidate. Its POST completes and displays the newly filed picture. The older GET then overwrites `part.filed` with the previous picture or `null`.  
   **Fix:** Track a version per artwork kind. Discard a load response if a successful filing or newer load superseded it. Test reversed GET and POST completion.

6. **Minor — `src/ui/stills.ts:139–158`**  
   A successful GET updates `shown` and `sets`. A redraw listener throws. The catch treats the rendering error as a failed HTTP read, repeats the GET and eventually reports a stale list. A superseding request can suppress the error entirely.  
   **Fix:** Limit the retry catch to fetching and decoding the response. Apply the result and notify listeners outside it.

7. **Minor — `test/ui/art.test.ts:39–79,159–206`, `test/ui/stills.test.ts:86–148`**  
   Removing the Art count capture or either candidate job-ID comparison leaves these tests green. They inspect markup and the submission helper without exercising the handlers. Removing the slot pick-clearing logic or count change propagation guard also escapes detection.  
   **Fix:** Exercise the handlers with deferred saves, replacement sets containing a different file at the same index, sibling completion and inspector count changes. Assert the POST body, selected file, absence of unintended filing and absence of a decision save.

8. **Minor — `test/generate/stills.test.ts:136–146,334–336`, `test/server/generation.test.ts:418–428`**  
   Restoring the catch-all reference validator passes the missing-file test. The queue test submits only one set, so bypassing the queue while forwarding the watcher also passes. The slow-agent fixture swallows every `mkdirSync` error.  
   **Fix:** Test a reference that produces `ELOOP` and assert that the original error survives. Occupy both stills queue positions and assert that a third watcher starts only after release. Catch only `EEXIST` in the fixture.

## Review 3, of `e923a11`

**One blocker remains.**

1. **Blocker — `src/ui/api.ts:135,162–169`, `src/ui/stills.ts:134–141,221`**  
   The initial GET returns a running set. The server restarts before the first event stream opens. The new server has no job to replay. The first successful connection skips `refreshJobs()` because the connection was never marked `retrying`. The clock runs and Generate stays disabled indefinitely. No retry button appears.  
   **Fix:** Refresh the stills list on every stream opening, including the first. Provide a manual refresh while a set is busy so a missed terminal event cannot permanently disable Generate.

2. **Should fix — `src/ui/stills.ts:180–195`**  
   `readAll()` finishes its last iteration. Before `.finally()` clears `reading`, a microtask calls `refresh()`. It sets `again` and receives the finishing promise. No further read starts. Reproduced in memory with one GET, `making === true` and no stale notice.  
   **Fix:** Clear `reading` in a `finally` inside `readAll()`, in the same execution turn as the final loop check. Test a listener that queues one refresh with `queueMicrotask()`.

3. **Should fix — `src/ui/stills.ts:146,173–180,192–194,245–247`**  
   A refresh arrives during a read. The first answer shows a running set. A redraw listener throws. The promise rejects and `reading` clears, but `again` remains true with no read outstanding. The queued terminal refresh is lost. Reproduced in memory. A throwing listener in `expect()` also prevents its refresh from starting.  
   **Fix:** Preserve and service queued demand on rejection while propagating the listener error. Start the `expect()` refresh before notifying listeners. Test both paths with a listener that throws once.

4. **Should fix — `src/ui/stills.ts:142–146,236–247`**  
   A GET starts before the POST. The POST succeeds and `expect()` displays the new waiting set. The older GET returns the previous completed set. `show()` restores its candidates and enables Generate until the next GET succeeds. If that GET exhausts its retries, the previous candidates remain available for picking or filing.  
   **Fix:** Track accepted jobs per target. Preserve each placeholder against responses from reads started before its POST succeeded. Test the older response followed by three failures.

5. **Should fix — `src/ui/slots.ts:275–278`, `src/ui/inspector.ts:257–261`**  
   Click Generate with six stills while a prompt save is pending. Change the count to one before the save completes. The request correctly sends six, but `choose(asked.count)` overwrites the newer shared count and its saved preference with six.  
   **Fix:** Validate the captured count without changing the shared preference. Send `asked.count` directly. Test that the POST contains six and the next generation defaults to one.

6. **Minor — `test/ui/stills.test.ts:321–367`, `test/ui/art.test.ts:172–206`**  
   Removing the cleanup of `reading` after rejection leaves the throwing-listener test green. Removing the inspector’s click-time count capture or bypassing `pickedFile()` in either panel also leaves the helper tests green.  
   **Fix:** Issue another refresh after rejection and assert a new GET. Exercise both panels through their click handlers with deferred saves and replacement sets. Assert the POST body, selected file and absence of unintended filing.

## Review 4, of `157d01e`

**Two blockers remain.**

1. **Blocker — `src/ui/stills.ts:157,196–199,206–217,229–235`**  
   A set is running. The server stops answering. Each GET reaches its 90-second deadline. During each GET, the ten-second poll sets `again`. The failure returns `undefined`, and `readAll()` starts another pass with a fresh retry budget. Reads remain serialized. No external call is needed. The list never becomes stale, and Generate stays disabled indefinitely.  
   Reproduced in memory. Four consecutive simulated timeouts started a fifth GET with `stale === undefined` and `making === true`.  
   **Fix:** Skip clock-initiated refreshes while `reading !== undefined`. Preserve queued demand from external calls. Test three consecutive timeouts with the clock ticking throughout.

2. **Blocker — `src/ui/inspector.ts:252–261`, `src/ui/slots.ts:282–290,315–324`**  
   Select picture A. Edit the motion prompt. Click picture B, which waits for the field save. Before the save completes, click Generate video while A is still marked Selected. Both handlers await the same promise. The first selects B. The second reads `work.still` and submits B. The set can already be complete, so neither serialized reads nor polling prevents this sequence.  
   **Fix:** Capture the selected file, model and duration at the video click. Reject the submission if any changed during the save. Test both clicks against one deferred save.

3. **Should fix — `src/ui/stills.ts:274–287`, `src/ui/slots.ts:135–136,299–302`**  
   The server accepts a job. Its event reaches the page before the POST response. A list GET shows the first completed candidate. The owner picks it. The delayed POST response calls `expect()` for that same job, replacing the candidate with `null` and clearing the pick. The next successful GET restores the picture but loses the selection.  
   **Fix:** When the displayed job already matches the accepted job, retain its state and candidates. Request a refresh without installing a waiting placeholder.

4. **Should fix — `src/ui/art.ts:195–201,261–264`**  
   Open Art with candidates already available. The GET for filed artwork captures the previous picture and remains pending. File a candidate. Its POST completes and displays the new picture. The older GET then overwrites `part.filed` with the previous picture or `null`. This finding from review2 remains open.  
   **Fix:** Track a version per artwork kind. Discard GET results superseded by a successful filing or a newer load.

## What was done

| Review | Finding | Done |
| --- | --- | --- |
| 1 | 1. Art's mark held Generate after a restart | Fixed: the mark is taken off when the job was asked for |
| 1 | 2. A failed later read discarded a good earlier one | Fixed, then replaced: the list is read once at a time |
| 1 | 3. Art's count read after the save | Fixed: captured at the click |
| 1 | 4. A delayed click picked from a replaced set | Fixed: a button carries its set's job (`pickedFile`) |
| 1 | 5. Set marked done before its line was written | Fixed: done after the log; failed with its candidates when the log cannot be written |
| 1 | 6. A failed set is not restored after a restart | Not changed; `docs/design/api.md` says so |
| 1 | 7. A test was weakened | Fixed: exact events, no open loops |
| 1 | 8. Two events for each agent | Fixed: `JobReport.update` |
| 1 | 9. Every `stat` error read as "not found" | Fixed |
| 1 | 10, 11. Test gaps; the contract's 400 and 409 | Tests added; contract completed |
| 2 | 1, 3, 6. Orderings in `refresh` | Fixed by the one-read-at-a-time reader |
| 2 | 2. The slot's count read after the save | Fixed: read at the click in the inspector |
| 2 | 4. The mark held while a read stalled | Fixed: the mark goes when the POST succeeds; `expect()` shows the set |
| 2 | 5. Art's read of filed pictures races a pick | Not changed: it predates this work. Under "Known faults" in `decisions.md` |
| 2 | 7, 8. Test gaps | `pickedFile`, ELOOP and the queue are tested; the slot panel's click handler is tested in `test/ui/slots.test.ts`. The Art panel's and the inspector's handlers are not driven by a test |
| 3 | 1. A page that never hears a set's end | Fixed: the list is read again every ten seconds while a set is being made |
| 3 | 2, 3. A request lost as a read ends, or when a listener throws | Fixed |
| 3 | 4. An answer already on its way replaced a set just taken | Fixed: `taken` |
| 3 | 5. Generate overwrote the remembered count | Fixed |
| 4 | 1. The clock reset the retry bound against a server that hangs | Fixed: the clock asks only when no read is out; a question adds no try |
| 4 | 2. Two clicks waiting on one field save act in click order | Not changed: it predates this work, and the video is made from the still clicked last |
| 4 | 3. `expect()` replaced a set the list already had | Fixed |
| 4 | 4. As review 2, finding 5 | Not changed |

The fixes for review 4 were not reviewed again. Checks after them:
`nix develop -c pnpm check`, 1006 passed, 19 skipped. In Chromium against a
scratch copy of ep29 with a stand-in Codex: the three stills of the owner's
own set shown after a fresh start; five asked for and five places shown; each
agent's picture, refusal or failure in its place as it ended; the same after
a reload part way; Generate free again after the server was stopped and
started during a set; a pick; the Art panel.
