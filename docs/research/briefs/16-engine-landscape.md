# Brief 16: which engine previews and renders the show

## Context

yarpod is a custom editor for one show, the *Yelling at Robots* video
podcast. The owner's instruction for its architecture: "Think bigger. Be
ambitious. I want an editor SPECIFIC to this [show]. If it's helpful to use
kdenlive to offload some logic good. otherwise, we roll our own."

The editing model is a list of decisions (cuts, layout changes, inserted
clips, audio beds) from which a timeline is derived. The owner edits while
watching the show "as currently decided", in a browser, on a local machine.

What an episode is made of:

- Two camera files, each about an hour of H.264 at 1280x720, 24 fps constant,
  with a keyframe roughly every 10 s, plus one audio file per host.
- Sometimes several screen-share files, up to 1920x1080, an hour long.
- About 10 short inserted clips (8 to 22 s), a few music beds and recorded
  voice-overs.
- Layouts: two cameras side by side (each centre-cropped), one camera full
  frame, a screen share with two camera tiles. Mostly hard cuts.
- Output: 25 to 40 minutes at 1280x720, 24 fps, H.264 with PCM audio.

Likely later: animated moves between layouts, a slow punch-in on one camera,
lower thirds and captions, audio ducking under a voice-over.

The machine: Linux on aarch64 (Apple M1 Max, 10 cores, 62 GB), NixOS, no
working hardware video encoder, Chromium and Firefox installed.

Measured here already (reports 07 and 08 in
`/home/jshlyd/tech/yarpod/docs/research/`): `ffmpeg` renders the two-camera
layout at 20x real time and a 2 s chunk from a cold start in about 0.35 s;
MLT's `melt` renders the same picture at 5x.

Network access is allowed for reading. Primary sources only: the project's
documentation, repository, release notes, licence file, issue tracker. Cite
the URL and fetch date for every claim.

## Candidates

1. `ffmpeg` filter graphs written by our own compiler.
2. MLT (the engine under Kdenlive and Shotcut), through `melt` or bindings.
3. GStreamer Editing Services (the engine under Pitivi).
4. Remotion, and its open relatives Revideo and Motion Canvas.
5. Browser-side engines built on WebCodecs or `<video>` elements, for example
   Mediabunny, Diffusion Studio's core, Etro, Omniclip, Twick. Add any other
   you find that is maintained.
6. `libmpv` or `mpv` with an edit decision list, for preview only.
7. OpenTimelineIO, as an interchange layer and not as an engine.

Add a candidate if you find one that fits better than these.

## Questions

For each candidate:

1. What it is, its licence, any commercial or company-size terms, and the
   date of its last release.
2. How a live preview works with it: where compositing happens, whether a
   browser can show it, how frame-accurate it is at a cut, and how quickly an
   edit shows up.
3. How the final render works, and any render speed its own documentation
   states.
4. Whether its own documentation or issue tracker reports limits with long
   compositions (40 minutes and more) or with hour-long sources that have
   sparse keyframes.
5. Mixing several audio tracks, gain changes over time, and audio that runs
   on under a later picture.
6. Text and graphics overlays, and animating a layout change.
7. Whether it runs on Linux aarch64, whether nixpkgs packages it, and
   whether it runs with no display.

Then:

8. **Prior art.** Open-source editors that are driven by a transcript or
   built for podcasts and have a browser interface. For each: what engine it
   previews with, what it renders with, and whether the two are the same
   code.
9. **Serving a preview from a server-side render.** How projects that
   transcode on demand (Jellyfin, for one) keep audio and video continuous
   across segments, from their documentation or source. What the Media
   Source Extensions specification says about `appendWindowStart`,
   `appendWindowEnd` and `timestampOffset` for trimming appended segments.
10. **Assessment.** Which candidates can meet all three of these, and what
    each one that cannot is missing: (a) preview a 40-minute, two-camera show
    in a browser on this machine, with an edit visible in under a second;
    (b) render the final at 5x real time or better with software encoding;
    (c) one implementation of the look, used by both preview and render.

Budget: about 25 minutes.
