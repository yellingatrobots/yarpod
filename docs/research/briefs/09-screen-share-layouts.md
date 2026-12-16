# Brief 09: the picture when a screen is being shared

## Context

yarpod is a custom editor for the *Yelling at Robots* video podcast: two
hosts, Josh and Ian, recorded remotely on Riverside. The finished picture is
1280x720 at 24 fps (kept at 720p on purpose, for cost).

For 95% of an episode the picture is a "two-up": each host's 1280x720 camera
is centre-cropped to 640x720 and the two halves sit side by side with no
gutter, border or background. Josh is on the left. Now and then one host is
shown alone, full frame.

No finished episode has a screen-share layout yet. Episode 30 has a lot of
screen sharing. The owner's instruction: "that layout will be standard
podcast. Just make it work! There are MANY examples on the web." So this is
yours to decide well; he will look at your stills and say yes or no.

Viewers watch on YouTube, often on a phone, at 720p. What is on the shared
screen is mostly terminals, a browser, a file manager and a video editor, so
text legibility is the hard constraint.

## Material

Under `/home/jshlyd/sbox/yellingatrobots/ep30/pt1/` (read-only):

- `josh.mp4`, `foz.mp4` (`foz` is Ian): cameras, 1280x720, 24 fps.
- `screenshare2.mp4`, 1920x970: black until 728 s, then a split terminal.
- `screenshare1.mp4`, 1920x970: black until 883 s, then the Riverside
  dashboard in a browser.

All files of a part share one clock: second 740 of each file is the same
moment. `pt2/` holds more shares (terminal, file manager, Kdenlive) at
1840x1078, 1470x1078 and 1920x970, with Josh's camera only.

`ffmpeg`, `ffprobe`, `python3` are on PATH. Each still must be 1280x720; keep
images you look at with the read tool at or under 2000 px.

## Task

1. Find how established video podcasts and recording tools lay out a shared
   screen with two speakers. Network access is allowed for this, reading
   only. Prefer product documentation and the tools' own layout pages
   (Riverside, StreamYard, Zoom, OBS scene conventions, Descript) and cite
   the URL for each convention you rely on.
2. Design three or four layouts for "a share is active", structurally
   different from each other. For each, decide: where the share goes and at
   what scale, what happens to the aspect mismatch (pad, blurred fill, crop),
   where the hosts go, how their tiles are cropped and shaped, whether they
   overlap the share, the background, and any border, corner radius or
   shadow.
3. Render each layout for real, into the output directory:
   - a still at 740 s (terminal) and at 900 s (dashboard),
   - a 10 s clip starting at 740 s, H.264 with the two hosts' audio mixed,
   - one still using a `pt2` share with Josh alone, to show how the layout
     degrades when only one camera exists.
4. For each layout, state the share's scale factor against its source and the
   pixel height of a typical terminal text line in the output, measured on
   your still.
5. Say how the picture should change between the two-up and the share layout
   (hard cut, or a short move), and whether a share that is visible for only
   a few seconds should trigger the layout at all.
6. Write `filters.md` in the output directory: for each layout, the pixel
   rectangles at 1280x720 and the exact `ffmpeg` filter graph that produced
   your stills, written so the rectangles are parameters and not buried in
   the graph.

Output directory: `/home/jshlyd/tech/yarpod/docs/design/screen-share-layouts/`

Budget: about 25 minutes. Other jobs share this machine's CPU.
