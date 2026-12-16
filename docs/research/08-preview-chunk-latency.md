# 08: how fast one preview chunk renders

Measured by the orchestrating session on 2026-12-16. Question: if the
watch-down preview is made of short chunks rendered on demand by the same
engine as the final render, how long does one chunk take from a cold start,
anywhere in an hour-long recording?

## Result

One fresh `ffmpeg` process per chunk, 1280x720 at 24 fps, `libx264 veryfast`,
AAC, fragmented MP4, on this machine (M1 Max, software encode), idle.

| Chunk | Seek into source | Wall time |
| --- | --- | --- |
| Two-up, 2 s | 10 s | 386 ms |
| Two-up, 2 s | 1800 s | 313 ms |
| Two-up, 2 s | 3500 s | 330 ms |
| Two-up, 4 s | 10 s | 536 ms |
| Two-up, 4 s | 1800 s | 411 ms |
| Two-up, 4 s | 3500 s | 459 ms |
| Screen share + two host tiles, 4 s | 900 s | 1300 ms, 1516 ms |

- Seek depth does not matter, although the camera files have a keyframe only
  every 9.5 to 10.4 s.
- The screen-share composite is three times slower because it decodes and
  scales the raw 1920x970 share. A share proxy made at ingest, already at
  tile size and with short keyframe spacing, removes that cost (not measured).
- Whole-episode figure from report 07: the same two-up at 20x real time in
  one process.

Not checked: playback of independently rendered chunks without a gap at the
boundaries (brief 14), and behaviour under load from other jobs.

## Commands

```bash
L=/home/jshlyd/sbox/yellingatrobots
ffmpeg -v error -y -ss "$SEEK" -t "$DUR" -i "$L/ep29/josh.mp4" \
  -ss "$SEEK" -t "$DUR" -i "$L/ep29/ian.mp4" \
  -filter_complex "[0:v]crop=640:720:320:0[l];[1:v]crop=640:720:320:0[r];[l][r]hstack[v];[0:a][1:a]amix=inputs=2:normalize=0[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -preset veryfast -crf 23 -g 48 \
  -pix_fmt yuv420p -c:a aac -b:a 160k -f mp4 \
  -movflags +frag_keyframe+empty_moov+default_base_moof chunk.mp4

ffmpeg -v error -y -ss 900 -t 4 -i "$L/ep30/pt1/screenshare1.mp4" \
  -ss 900 -t 4 -i "$L/ep30/pt1/josh.mp4" -ss 900 -t 4 -i "$L/ep30/pt1/foz.mp4" \
  -filter_complex "color=c=black:s=1280x720:r=24:d=4[bg];[0:v]scale=960:540:force_original_aspect_ratio=decrease,pad=960:540:(ow-iw)/2:(oh-ih)/2[s];[1:v]crop=640:720:320:0,scale=320:360[a];[2:v]crop=640:720:320:0,scale=320:360[b];[bg][s]overlay=0:90[x];[x][a]overlay=960:0[y];[y][b]overlay=960:360[v];[1:a][2:a]amix=inputs=2:normalize=0[au]" \
  -map "[v]" -map "[au]" -c:v libx264 -preset veryfast -crf 23 -g 48 \
  -pix_fmt yuv420p -c:a aac -b:a 160k -f mp4 \
  -movflags +frag_keyframe+empty_moov+default_base_moof pres.mp4
```

Wall time is the difference of `date +%s%N` around each command.
