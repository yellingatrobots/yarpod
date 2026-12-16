## Summary

- **The main sequence is empty.** `yar_XX` has seven named tracks, no clips and a one-frame project output. All reusable edits are in a separate six-track sequence, `transitions`. The latter is not nested in the former. [T:1386–1440,1529–1767,3053–3059]
- **Opening credits are already an asymmetric A/V edit:** 417 video frames versus 529 audio frames at 24 fps. The following picture can start 417 frames after the opening starts; the audio extends another **112 frames (4.667 s)**. [T:1132–1142,1370–1376,1413–1430]
- The actual opening soundtrack falls below FFmpeg's default silence threshold approximately **2.54 s after the picture cut**. The remaining audio clip includes silence. [§6 measurements]
- **Headless rendering works.** MLT 7.42.0 rendered both requested windows without a display, missing media or missing modules. The untouched template rendered one black frame; changing only the output tractor in a scratch copy exposed the populated sequence. [§6]
- All **23 distinct media files exist**, with matching stored sizes and reproducible hashes. All resources are relative to the XML root, not necessarily the project file's directory. [T:2; S/audit.txt:3–32; S/hashcheck.txt:1–30]
- The two-up presets are ordinary `qtcrop` and `qtblend` filters, both available locally. Neither preset is applied in the template. [L:1–16; R:1–16; S/audit.txt:50–57; §6]
- **A successful Kdenlive verification is insufficient evidence of round-trip correctness.** `--verify-file` returned 0 even for scratch projects with a nonexistent timeline producer or incorrect group position. [§5]
- The document contains independent MLT IDs, Kdenlive IDs, UUIDs, group coordinates and duration fields. Some stored sequence durations differ by one frame from the actual content. [T:1386–1430,1725–1759,3053–3059]

Evidence shorthand:

- `D` = `/home/jshlyd/sbox/yellingatrobots`
- `T` = `D/yar_template.kdenlive`; `B0`, `B1` = `D/yar_template_backup0.kdenlive`, `D/yar_template_backup1.kdenlive`
- `L`, `R` = `/home/jshlyd/etc/dotfiles/kdenlive/effects/two-up-frame-{left,right}.xml`
- `E` = `/home/jshlyd/etc/dotfiles/kdenlive/export/customprofiles.xml`
- `S` = `/tmp/yarpod-scouts/01-kdenlive-template`

## 1. Document identity

| Property | Value |
|---|---|
| Root | `<mlt LC_NUMERIC="C" producer="main_bin" root="/home/jshlyd/sbox/yellingatrobots" version="7.40.0">` |
| Saved by | Kdenlive 26.08.1; document version 1.1, patchversion 1 |
| Profile | `atsc_720p_24`, HD 720p 24 fps |
| Picture | 1280×720, 24/1 fps, progressive, colorspace 709 |
| Aspect | Display 16:9, sample 1:1 |
| Audio | Two channels; no explicit project sample rate |

[T:2–3,1864–1865,1923–1928,1955–1956; S/audit.py:16]

Sources include 48,000 Hz and 44,100 Hz audio [T:12,835]. `melt -query consumer=avformat` reports `frequency` default `48000` Hz.

Saved render profile: `MP4-H264/AAC` [T:1943], **not** the custom `Yar H264 / AAC`. The latter specifies MP4, libx264, AAC, 1280×720, 24/1, GOP 240, faststart, `real_time=-2`, default CRF 23, audio 160k, speed index 6 (`veryfast`). [E:1–3]

## 2. Structure map

XML inventory: 30 chains, two producers, 27 playlists, 16 tractors, 33 entries, six blanks, 30 filters, 13 transitions. [S/audit.txt:2]

### Sequences and output

| Sequence | Tractor ID | Kdenlive UUID | Bin ID/folder |
|---|---|---|---|
| `yar_XX` | `tractor13` | `{fb8c6f3a-36e4-4b4d-8443-a65b7ddbc8de}` | 3/2 |
| `transitions` | UUID itself | `{0990063c-1994-4532-8f90-91fe83a0c069}` | 24/27 |

`tractor14` is the project output (`kdenlive:projectTractor=1`), referencing `tractor13`. `activetimeline` is `yar_XX`; both sequences appear in `opensequences`. [T:1386–1402,1725–1742,1864,1924,3053–3059]

### Tracks in XML order

Numbers below abbreviate `tractorN` and `playlistN`. Each logical track has **two playlists**. Audio pairs hide video; video pairs hide audio. All have `timeline_active=1`; no explicit lock property or whole-track hide found. GUI default lock interpretation **UNVERIFIED**. [S/audit.txt:33–49]

| Sequence | Tractor | Playlists | Kind | Name/content |
|---|---:|---|---|---|
| transitions | 0 | 0/1 | A | unnamed; music/stinger |
| | 1 | 2/3 | A | unnamed; bumper |
| | 2 | 4/5 | A | unnamed; credits |
| | 3 | 6/7 | A | unnamed; empty |
| | 4 | 8/9 | V | unnamed; bumper |
| | 5 | 10/11 | V | unnamed; opening |
| yar_XX | 6 | 12/13 | A | MUSIC |
| | 7 | 14/15 | A | VO |
| | 8 | 16/17 | A | IAN AUDIO |
| | 9 | 18/19 | A | JOSH AUDIO |
| | 10 | 20/21 | V | JOSH VIDEO |
| | 11 | 22/23 | V | IAN VIDEO |
| | 12 | 24/25 | V | PRODUCTION VIDEO |

[T:851–1385,1434–1440,1529–1724,1760–1767]

Each sequence begins with a separate background `color` producer: `producer0`, resource `0`, YUV422 for transitions; `producer1`, resource `black`, RGBA for main. Both have `playlistid=black_track`, length 2147483647, `eof=continue`. [T:775–784,1519–1528]

### Bin and media

`main_bin` contains 23 media entries and both sequences. Folders: 2 Sequences, 7 MX, 26 VIDEO, 27 LIBRARY, 25 nested under MX named `31 70S COP SHOW UNUSED`. [T:1857–1863,3029–3055]

**Every path below exists**, relative to `D`. `C` is chain number. File sizes checked using `python3 audit.py "$T"` [S/audit.py:5–13; S/audit.txt:3–32].

For the first 16 rows prepend `MX/31 70S COP SHOW/`.

| C | Clip ID | Folder | Resource |
|---:|---:|---:|---|
|12|4|25|COPSHOP.AIF|
|13|5|25|DRUNKENSTEIN.AIF|
|18|6|7|GO ON AND GO D AND B.aif|
|0|8|25|GO ON AND GO LESS.aif|
|1|9|25|GO ON AND GO.aif|
|2|10|25|JAZZ JUICE.AIF|
|3|11|25|LITTLE PECKER.AIF|
|4|12|25|MR MIXER.AIF|
|5|13|25|POOL PARTY.aif|
|6|14|25|SNATCH 2.AIF|
|7|15|25|SNATCH 3.AIF|
|8|16|25|SNATCH B & D.AIF|
|9|17|25|SNATCH.AIF|
|10|18|25|SNATCHED.AIF|
|11|19|25|SNIFFIN GLUE.AIF|
|19|23|7|POOR BUT HONEST s.AIF|
|14|20|27|closing_credits.mp4|
|15|21|27|opening_sequence.mp4|
|16|22|27|hackers_opening_sequence.mp4|
|44|28|7|bleep_1k_5s.wav|
|37|29|7|MX/91 91 Musical Scene Change Or Stinger.aif|
|38|30|26|VIDEO/bumpers/yar_follow_up.mp4|
|42|31|7|bumper.wav|

[T:4–774]

Seven additional `avformat-novalidate` chains instantiate timeline media: C17→19, C20→37, C21→42, C22→15 audio, C23→14 audio, C24→38 video, C25→15 video. Bin audio chains use `avformat`; bin MP4 chains use `avformat-novalidate`. [S/audit.txt:3–32]

## 3. Timeline content

**Main:** all 14 playlists empty. No cold open, hosts, credits, bumpers or closing placements. [T:1529–1724]

**Transitions:** complete ledger below. Format `frame (MM:SS:FF)`, zero-based, inclusive endpoints. XML millisecond clocks converted by rounding seconds × 24; entry duration = out − in + 1. Blanks have length, not source coordinates.

| Playlist/content | Source in–out | Timeline start–end |
|---|---|---|
|0 POOR BUT HONEST, first excerpt|7 (00:00:07)–155 (00:06:11)|0 (00:00:00)–148 (00:06:04)|
|0 same, ending excerpt|5322 (03:41:18)–5449 (03:47:01)|149 (00:06:05)–276 (00:11:12)|
|0 blank|1603 frames|277 (00:11:13)–1879 (01:18:07)|
|0 scene-change stinger|0 (00:00:00)–216 (00:09:00)|1880 (01:18:08)–2096 (01:27:08)|
|2 blank|1890 frames|0–1889 (01:18:17)|
|2 bumper.wav|31 (00:01:07)–152 (00:06:08)|1890 (01:18:18)–2011 (01:23:19)|
|4 blank|979 frames|0–978 (00:40:18)|
|4 opening audio|0–528 (00:22:00)|979 (00:40:19)–1507 (01:02:19)|
|4 blank|902 frames|1508 (01:02:20)–2409 (01:40:09)|
|4 closing audio|0–294 (00:12:06)|2410 (01:40:10)–2704 (01:52:16)|
|8 blank|1890 frames|0–1889 (01:18:17)|
|8 follow-up video|238 (00:09:22)–359 (00:14:23)|1890 (01:18:18)–2011 (01:23:19)|
|10 blank|979 frames|0–978 (00:40:18)|
|10 opening video|0–416 (00:17:08)|979 (00:40:19)–1395 (00:58:03)|

[T:851–871,941–955,1132–1142,1284–1289,1370–1375; S/frames.txt:1–14]

All second playlists and playlists 6/7 are empty. Bumper picture and music are **122 frames (5.083 s)**, not eight seconds. Closing is audio-only, 295 frames (12.292 s).

### Opening precisely

`ffprobe -v error -show_entries stream=codec_name,avg_frame_rate,duration,sample_rate,nb_frames,width,height,channels "$R/opening_sequence.mp4"` returned H.264 1920×1080, 24000/1001, 528 native frames, 22.022 s; stereo AAC 48000 Hz, 22.022 s.

MLT represents that as 529 project frames [T:463–470]. Video ends exclusively at 1396 (00:58:04); audio ends exclusively at 1508 (01:02:20). Difference 112 frames (00:04:16). **No following host clip exists here**; actual overlap with subsequent programme material is UNVERIFIED.

## 4. Effects and transitions

Complete filter inventory [S/audit.txt:50–57]:

- Clip filters 0 and 4: `volume`, window 75, max_gain 20dB, channel_mask −1. Stinger `00:00:00.000=-19`; bumper `31=6`. `melt -query filter=volume` describes `level` as animated gain in dB. [T:862–869,946–953]
- Every audio track: disabled `volume` and `panner` (`channel=-1`, `start=0.5`), plus `audiolevel` (`iec_scale=0`, `dbpeak=1`, prefix `meta.media.audio_level.`). Meter enabled on transitions, disabled on main.
- Both sequence masters: disabled volume/panner pairs, filters 17/18 and 97/98. Internal filters marked `internal_added=237`. [T:884–906,1503–1518,1545–1567,1841–1856]
- Transitions 0–3 and 6–9: `mix`, background track 0 to audio tracks 1–4, `accepts_blanks=1`, `sum=1`.
- Transitions 4–5 and 10–12: `qtblend`, background 0 to video tracks 5–6/5–7, `compositing=distort=rotate_center=0`. All 13 transitions `always_active=1`, `internal_added=237`. No additional compositions or explicit fades. [T:1441–1502,1768–1840]

**Two-up presets** [L:1–16; R:1–16]:

1. `qtcrop`: rectangle `320 0 640 720`, transparent `0x00000000`, radius/circle 0.
2. `qtblend`: left `-320 0 1280 720 1.000000`; right `320 0 1280 720 1.000000`. Rotation 0, rotate_center 1, distort/compositing 0.

Keyframes and `parentIn` are 2560 left, 2559 right. Automatic rebasing on application **UNVERIFIED**.

## 5. Kdenlive bookkeeping

Observed consistency relationships, **not a proven minimum GUI schema**:

- Preserve distinct XML IDs and shared clip identity. Opening C15/C22/C25 share `kdenlive:id=21`, `folderid=27`, `control_uuid={d413baa7-bcf1-4cf0-9099-c541fe165e77}`, size 45013396 and hash `9d018c39c8803b6eff52ddc75ee46df0`. Timeline entries repeat ID 21. Audio instance `set.test_audio/image=0/1`; video `1/0`. [T:519–525,1002–1008,1059–1060,1310–1316,1367–1373]
- All 30 media chains satisfy `length=out_frame+1`; all 23 bin media entries match their chain out. [S/consistency.txt:3]
- Stored media hashes match MD5 of whole files for the three smaller assets, otherwise MD5 of first 1,000,000 bytes concatenated with last 1,000,000 bytes. Exact cutoff **UNVERIFIED**. [S/hashcheck.txt:1–30]
- Both `sequenceproperties.documentuuid` values equal document UUID. Main control UUID equals document UUID; transitions control UUID differs (`{ccfa7ffb-f023-4c0b-8a64-e936f69de9ac}`). Both `producer_type=17`. `tracksCount` is 7/6; separate `tracks` property is 4/5. [T:1386–1412,1725–1753]
- `main_bin` stores document ID `1786166767430`, active/open UUIDs, profile, versions, proxy/render settings, session UUID, layout, `xml_retain=1`. [T:1857–1962,3028–3029]
- Groups JSON: `AVSplit` with `Leaf` clips `"5:979:-1"` and `"2:979:-1"`, matching zero-based video/audio track indexes excluding background and opening start frame. Main groups and both guides arrays empty; nine guide categories; no marker properties found. [T:1413–1433,1754–1759,1875–1922; S/audit.txt:49]
- Preserve paired playlists, background-relative mix/composition indexes, bin sequence entries and project-output references (§§2,4).
- Duration exception: last content frame 2704, `maxduration=2705`, sequence/bin out 2705, `duration=00:01:52:18` (2706 frames). Main `maxduration=0`, duration one frame; stored zone 8128–12190 despite empty content. [T:1146,1386–1389,1725–1728,1751–1752,3053–3058]

`kdenlive --verify-file "$PWD/check.kdenlive"` returned 0, empty log, byte-identical copy. Changing T:1372 `chain25`→`missing_chain` or T:1417 `5:979:-1`→`5:975:-1` independently still returned 0; malformed `<mlt>` returned 1. [S/bad-ref.kdenlive:1372; S/bad-group.kdenlive:1417; S/malformed.kdenlive:1]

GUI reopening, repair and save round-trip **UNVERIFIED**.

## 6. Headless rendering — assessment

**Feasible for the tested graph using direct MLT.** Full episode, two-up rendering and GUI-equivalent export remain UNVERIFIED.

`ldd "$(dirname "$(readlink -f /run/current-system/sw/bin/kdenlive)")/.kdenlive-wrapped" | rg mlt` identified:

```sh
M=/nix/store/xzhm8m0ql0gvqdnkqvlba5rd3gf1bxw2-mlt-7.42.0/bin/melt
```

`"$M" -version` → `melt-7 7.42.0`. Wrapper inspection found `FREI0R_PATH` and Qt plugin prefixes, no `MLT_REPOSITORY`/`MLT_DATA` assignments. Explicit Frei0r path caused duplicate registration warnings; removing it eliminated them. Offscreen alone with inherited `QT_QPA_PLATFORMTHEME=gtk3` failed `Gtk-WARNING: cannot open display`.

Exact successful setup and render commands [S/env.sh:1–7; S/render.sh:1–12]:

```sh
cd /tmp/yarpod-scouts/01-kdenlive-template
source env.sh
unset QT_QPA_PLATFORMTHEME QT_STYLE_OVERRIDE XDG_CURRENT_DESKTOP FREI0R_PATH
M=/nix/store/xzhm8m0ql0gvqdnkqvlba5rd3gf1bxw2-mlt-7.42.0/bin/melt
```

`env.sh` isolates HOME/XDG/temp under scratch, unsets DISPLAY/WAYLAND_DISPLAY, exports `QT_QPA_PLATFORM=offscreen`, reconstructs `QT_PLUGIN_PATH` from launcher prefixes, sets `R=D`, `T=R/yar_template.kdenlive`.

`"$M" -query filters` → audiolevel, volume, panner, qtblend, qtcrop; `-query transitions` → mix, qtblend; `-query consumers` → xml, avformat; `-query producers` → xml, color, avformat, avformat-novalidate.

```sh
awk 'NR==3056||NR==3058{sub(/out="00:00:00.000"/,"out=\"00:01:52.708\"");sub(/tractor13/,"{0990063c-1994-4532-8f90-91fe83a0c069}")}1' "$T" > lib.kdenlive
render(){
  name=$1; input=$2; shift 2
  time timeout 90 "$M" -silent -profile atsc_720p_24 "xml:$input" "$@" \
    -consumer "avformat:$name.mp4" width=640 height=360 \
    vcodec=libx264 pix_fmt=yuv420p acodec=aac frequency=48000 \
    real_time=-2 2>"$name.log"
}
render main "$T"
render first "$PWD/lib.kdenlive" in=0 out=359
render cut "$PWD/lib.kdenlive" in=1296 out=1535
```

| Output | Wall time | Video | Audio |
|---|---:|---|---|
| main | 0.236 s | 1 black frame | silent |
| first | 1.277 s | 360 frames, black | music then silence |
| cut | 2.138 s | 240 frames, robots then black | opening soundtrack continues |

All exit 0, empty stderr logs. `ffprobe -v error -show_entries stream=codec_name,avg_frame_rate,duration,sample_rate,nb_frames,width,height,channels "$f.mp4"` confirmed H.264 640×360 24/1, stereo AAC 48000 Hz.

```sh
ffmpeg -n -v error -ss 2 -i first.mp4 -frames:v 1 first.png
ffmpeg -n -v error -ss 2 -i cut.mp4 -frames:v 1 cut.png
ffmpeg -n -v error -ss 4.125 -i cut.mp4 -frames:v 1 before.png
ffmpeg -n -v error -ss 4.167 -i cut.mp4 -frames:v 1 after.png
```

Read-tool inspection: black, robots, robots, black respectively. Matches timeline.

```sh
ffmpeg -hide_banner -i cut.mp4 -vf blackdetect=d=0.01 \
  -af silencedetect=d=0.02 -f null -
```

`black_start:4.166667`, `silence_start:6.705188`. Same command on `first.mp4`: black from zero; silence starts 11.524208 s.

`python3 compare.py "$R"` measured normalized PCM similarity against source excerpts: 0.998466/0.967526 music, 0.996441 opening before cut, 0.999881 afterward. [S/compare.py:1–13; S/compare.txt:1–4]

**CLI help:** `kdenlive --help` exposes `--render` (“Directly render the project and exit”), positional input/output, `--render-preset` default `MP4-H264/AAC`, `--render-async`, `--mlt-path`, `--verify-file`. `kdenlive_render --help` exposes positional mode `delivery` or `preview-chunks`, no direct project/output syntax. Neither Kdenlive rendering path tested.

## 7. Template evolution

- **Backup0:** Kdenlive 26.04.2, MLT 7.39.0, macOS absolute paths, seven main tracks, one-track `audio transitions` containing only two music excerpts. [B0:2,7,845,1000–1005,1039–1057,1167]
- **Backup1:** 26.08.0, MLT 7.41.0; expands library to six tracks, adds bleep, stinger, bumper WAV and follow-up video. Opening filename changes from space to underscore; same hash and control UUID. [B0:466,519–525; B1:2,466,519–525,625–684,1328,1820,1948]
- **Current:** 26.08.1, MLT 7.40.0, Linux root, all-relative resources. Backup1 and current have identical non-bin entry/blank attributes and media hashes, but different sequence/bin out values. Document version remains 1.1 throughout. [S/consistency.txt:1–3; B0:1182; B1:1306,1981,3077–3078; T:2,1386,1956,3053–3054]
