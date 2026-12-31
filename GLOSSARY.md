# Glossary

Words as yarpod uses them. podio's own glossary (`CONTEXT.md` in its
repository) holds the audio terms: take, rig, prep, span, manifest, master.

| Term             | Meaning                                                                                                                                               |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Episode          | One show's recording and everything decided about it.                                                                                                 |
| Part             | One uninterrupted recording. A recording stopped and restarted has several.                                                                           |
| Take             | One host's picture and sound for one part.                                                                                                            |
| Away             | When a host was not recorded inside a part, because his take is joined from two files. The other host is shown alone.                                 |
| Source clock     | The parts laid end to end: one frame number names one moment of the recording.                                                                        |
| Output clock     | The finished show: frame 0 is its first frame.                                                                                                        |
| Decision         | One editorial choice about the episode. The only thing a person or the proposer edits.                                                                |
| Event log        | `events.jsonl` in the episode's folder: every event of the episode, in order, only appended to. The only truth of the episode.                        |
| Event            | A fact about the episode, named in the past tense, with all that is needed to know what happened.                                                     |
| Command          | What the owner, the proposer or a job asks the server to do. The server appends events for it, or refuses.                                            |
| Aggregate        | The state of the episode, rebuilt by replaying its events. Commands are checked against it.                                                           |
| Projection       | State made from the events for reading: the decisions, the timeline, the stills of a slot, the jobs.                                                  |
| Replay           | Applying the events in order, from the first, to rebuild the aggregate or a projection.                                                               |
| Show             | The decision naming the stretch of the recording that is the show proper.                                                                             |
| Cold open        | The performed introduction that plays before the opening credits, ending on "action" and a clap.                                                      |
| Segment          | A decision marking where a topic starts. It owns a slot.                                                                                              |
| Cut              | A decision removing a stretch: the show stops at its Stop and starts again at its Start. Certain cuts need no review; judgment cuts are shown for it. |
| Cover            | The two single shots that hide a cut: one host before it, the other after.                                                                            |
| Picture override | A decision fixing the layout for a stretch, whatever the rules would choose. It can leave the covers of its cuts on.                                  |
| Clip             | What plays without a break between one cut, bumper or segment and the next. A share is placed for one clip at a time.                                 |
| View             | Where a screen share lies in the frame and how large it is: its zoom and its position. A picture override holds it.                                   |
| Opening          | The credits after the cold open: the show's own, or the coding credits. A decision chooses.                                                           |
| Coding credits   | The opening of a coding episode. They end on the sign.                                                                                                |
| Sign             | The dark billboard at the end of the coding credits, with the episode's name on it.                                                                   |
| Mute             | A decision silencing one host's microphone for a stretch: a breath, a noise. It moves nothing.                                                        |
| Slot             | A place for a generated video with its voice-over and music: a bumper at a segment, or the closing.                                                   |
| Bumper           | The video in a segment's slot, about 8 seconds.                                                                                                       |
| Transition       | A bumper with its voice-over and music, as heard and seen.                                                                                            |
| Layout           | What the picture shows while the hosts are on: two-up, one host, or a screen share.                                                                   |
| Two-up           | Both hosts side by side, each a centred half-width slice of his camera.                                                                               |
| Timeline         | What `derive` makes from an episode and its decisions: shots, sounds and markers on the output clock.                                                 |
| Shot             | One stretch of picture on the timeline.                                                                                                               |
| Preview          | The edited show as played in the editor, made from the same **Timeline** as the final render.                                                         |
| Chunk            | Up to two seconds of picture or sound rendered and cached for the **Preview**.                                                                        |
| Movie            | A complete video file, such as a candidate for a **Slot**. Playing part of it does not make that part a **Chunk**.                                    |
| Starting point   | A full set of decisions made by the proposer at ingest, each with a reason.                                                                           |
| Proposer         | The model-driven step that makes a starting point.                                                                                                    |
| Watch-down       | Watching the show as currently decided, changing decisions on the way.                                                                                |
| Watch room       | The view built around the player.                                                                                                                     |
| Review board     | The view that steps through decisions one at a time.                                                                                                  |
| Enhance          | Carrying out a prompt the owner typed: what it asks for and leaves open is decided and written down, in a finished prompt that takes its place.       |
| Gate             | A provider's refusal to depict something, most often a real person.                                                                                   |
| Learn            | Turning the owner's corrections into reviewed edits to the proposer's instructions.                                                                   |
| Clap             | The clapperboard closing. It marks a beat of the performance, not a segment.                                                                          |
| Track            | One row of the timeline showing one source of picture or sound. It is for seeing; only a mute is made on it.                                          |
| Voice-over       | The line Josh records over a bumper or the closing. It has an In, an Out and a position in its slot.                                                  |
| Sting            | The second part of the music under a bumper: its ending. The first part runs up to it.                                                                |
| Trim to speech   | Setting a voice-over's In and Out to where podio finds its speech starts and ends. The recording is not changed, and the position stays.              |
| Save             | Copying what the finished episode uses from its folder to its places in the library. Done again, it changes nothing that is there already.            |
| Finalize         | Sending a voice-over through podio's full pass, bleeps included. Its output then plays in its place.                                                  |
| Show notes       | The summary and the chapters that are published with an episode.                                                                                      |
| Chapter          | A subject of the show and the time it starts at, in the show notes.                                                                                   |
