# Scout brief 05: the raw recordings for ep29 and ep30, and this machine

You are a fact-finding scout. Your report feeds the design of **yarpod**, a
custom editor for producing the *Yelling at Robots* podcast (two hosts, Josh
and Ian, recorded on Riverside, until now edited by hand in Kdenlive from a
template project). The reader of your report is another agent that has NOT
seen anything you read and will make design decisions from your report alone.

The open design questions your facts decide: what the ingest step must cope
with (naming, multi-part recordings, screen-share tracks, sync, variable
frame rate), and what preview and render speed this machine can give.

## Rules

- Read-only. Never modify, move, or delete an existing file. Write scratch
  files only under `SCRATCH` (below); create it if missing.
- No paid or generative calls: do not run `codex`, `claude`, `pi`. No
  network access.
- Every claim carries its evidence: the exact command with the relevant
  output. Mark anything inferred or unchecked as `UNVERIFIED`. Say "not
  measured" instead of estimating silently.
- Report facts. Give an opinion only where a section asks for an
  "assessment", and label it.
- Your final message is the report, captured verbatim from stdout. Do not
  write the report to a file. Markdown, at most ~1900 words. Open with
  `## Summary`: the 5-10 facts most likely to change a design decision.
- Budget: about 20 minutes of wall time. If something blocks you, state what
  and why in the report and continue with the rest.

SCRATCH=/tmp/yarpod-scouts/05-raw-inputs-machine

## Inputs

- `/home/jshlyd/sbox/yellingatrobots/ep29/` : a typical episode, raw
- `/home/jshlyd/sbox/yellingatrobots/ep30/pt1/` and `ep30/pt2/` : an episode
  with a lot of screen sharing, whose recording was stopped and restarted,
  hence two parts
- `ffmpeg`, `ffprobe`, `python3`, `sha256sum` on PATH. The read tool
  displays images; keep each at or under 2000 px on its long side.

## What the user says the inputs should look like (context)

Per episode folder `epNN`: `josh.mp4` (raw video) and `josh.wav` (raw
audio), and the same for `ian`. Files are downloaded by hand from Riverside
and renamed by hand. Screen-share recordings come as extra files.

## Questions

1. **Inventory.** For every file: container, duration to the millisecond,
   size; video codec, resolution, `avg_frame_rate` and `r_frame_rate`
   (constant or variable frame rate?), pixel format, bit rate; each audio
   stream (codec, sample rate, channels, bit depth); `start_time` of each
   stream. One table per folder.
2. **Sync within a set.** Do the durations of a host's `.mp4` and `.wav`
   agree, and do the two hosts' files agree with each other? Give the
   differences in milliseconds. If cheap, estimate the offset between an
   `.mp4`'s own audio and the matching `.wav` over the first 60 s (for
   example by cross-correlating downsampled mono envelopes in `python3`);
   otherwise report "not measured".
3. **ep30 anomalies.** `pt1` has `foz.mp4` and `ian.wav` but no `ian.mp4`:
   extract three frames from `foz.mp4` into `SCRATCH`, look at them, and say
   what the file shows (a second person on camera? compare with frames from
   `josh.mp4`). `pt2` appears to have no second host at all: confirm by
   listing, and check whether any `pt2` file carries a second voice (number
   of audio streams, channels). Identify exact duplicate files by SHA-256.
4. **Screen shares.** For each screen-share file: duration against the host
   tracks of the same part (a full-session track, or a short clip?),
   resolution, frame rate, audio or none. Sample a few frames and say in one
   line what kind of content it is and whether text is legible at 1080p. For
   `pt2`, the relationship between the small `screenshareN.mp4` files and
   the large `screenshare-<uuid>-2-CFR.mp4` files (same content at different
   encodes, or different recordings? compare durations and a few frames).
   Is there any timing information (metadata, file names, start times) that
   says where on the session timeline each screen share belongs?
5. **Parts.** Total duration of `pt1` and of `pt2`; anything that shows how
   they relate (gap, overlap).
6. **Embedded metadata.** Tags in the files that reveal Riverside's original
   names, track types, participant names, or recording start times
   (`ffprobe -show_format -show_streams`, `creation_time`).
7. **Machine.** CPU model and core count, RAM, GPU(s), free space on the
   volumes holding `/home/jshlyd/sbox` and `/home/jshlyd/tech`, `ffmpeg`
   version with the hardware encoders, decoders and hwaccels it lists
   (`nvenc`, `vaapi`, `qsv`, `vulkan`), whether a hardware encode actually
   works (encode 5 s of `ep29/josh.mp4` to `SCRATCH` with each candidate and
   report speed against `libx264 -preset veryfast`), the session type
   (Wayland or X11), and the Python and Node versions on PATH.
