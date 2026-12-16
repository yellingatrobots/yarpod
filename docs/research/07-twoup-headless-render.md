# 07: headless two-up render of a generated project

Checked by the orchestrating session on 2026-12-16, after reports 01-06 left
it open. Question: does MLT render the real two-up (two host clips, `qtcrop`
plus `qtblend`) from a generated `.kdenlive` with no display, and how fast?

## Result

- `yar_assemble.py` built `ep29.kdenlive` from the raw `ep29/josh.mp4` and
  `ep29/ian.mp4`: exit 0, 157083 bytes.
- `melt` 7.42.0 rendered frames 2400-3839 (60 s) of it with no display: exit
  0, empty stderr, H.264 1280x720 at 24/1, 1440 frames, AAC stereo 48 kHz.
- The frame at 30 s of that render shows both hosts side by side, each a
  centred 640x720 slice, Josh left and Ian right, split at x=640, no gutter.
  Looked at with the read tool.
- Speed at 720p24 with `libx264 veryfast` on this machine (M1 Max, software
  encode), 60 s of timeline, two runs each:

  | Path                                  | Wall time          | Speed |
  | ------------------------------------- | ------------------ | ----- |
  | `melt` on the generated project       | 11781 ms, 11868 ms | 5.1x  |
  | `ffmpeg` `crop` + `hstack` + `amix`   | 2987 ms, 2975 ms   | 20x   |

Not checked: a full-length render, a timeline with cuts and blanks, audio
level parity between the two paths, and the Kdenlive GUI opening the
generated file.

## Commands

```bash
S=/tmp/yarpod-scouts/07-twoup-render; L=/home/jshlyd/sbox/yellingatrobots
mkdir -p "$S/ep" "$S/run"
python3 ~/etc/ai/skills/yelling-at-robots/scripts/yar_assemble.py \
  --episode 29 --dir "$S/ep" \
  --josh "$L/ep29/josh.mp4" --ian "$L/ep29/ian.mp4" \
  --effects-dir ~/etc/dotfiles/kdenlive/effects

cd "$S/run"
export HOME=$PWD TMPDIR=$PWD XDG_CACHE_HOME=$PWD/cache \
  XDG_CONFIG_HOME=$PWD/config XDG_DATA_HOME=$PWD/data \
  XDG_STATE_HOME=$PWD/state XDG_RUNTIME_DIR=$PWD/runtime \
  QT_QPA_PLATFORM=offscreen
unset DISPLAY WAYLAND_DISPLAY QT_QPA_PLATFORMTHEME QT_STYLE_OVERRIDE \
  XDG_CURRENT_DESKTOP FREI0R_PATH
K=/run/current-system/sw/bin/kdenlive
export QT_PLUGIN_PATH=$(awk -F"\047" \
  '/--prefix .*QT_PLUGIN_PATH/{p=$6 (p?":"p:"")} END{print p}' "$K")
M=/nix/store/xzhm8m0ql0gvqdnkqvlba5rd3gf1bxw2-mlt-7.42.0/bin/melt

"$M" -silent -profile atsc_720p_24 "xml:$S/ep/ep29.kdenlive" \
  in=2400 out=3839 -consumer avformat:twoup.mp4 \
  vcodec=libx264 preset=veryfast crf=23 pix_fmt=yuv420p \
  acodec=aac ab=160k frequency=48000 real_time=-2

ffmpeg -ss 100 -t 60 -i "$L/ep29/josh.mp4" -ss 100 -t 60 -i "$L/ep29/ian.mp4" \
  -filter_complex "[0:v]crop=640:720:320:0[l];[1:v]crop=640:720:320:0[r];[l][r]hstack[v];[0:a][1:a]amix=inputs=2:normalize=0[a]" \
  -map "[v]" -map "[a]" -c:v libx264 -preset veryfast -crf 23 \
  -pix_fmt yuv420p -c:a aac -b:a 160k f.mp4
```

The Qt environment follows report 01: with the desktop's
`QT_QPA_PLATFORMTHEME=gtk3` still set, `melt` fails with
`Gtk-WARNING: cannot open display`.
