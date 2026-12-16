## Summary

- **20 files, 19 distinct SHA-256 hashes.** One duplicate screen share in ep30/pt2. Inventory and hashes below.
- All 15 MP4s are **24 fps CFR**, H.264 Main, 8-bit `yuv420p`. All 743,333 successive video timestamp differences are exactly 3,750 ticks at 90 kHz.
- All five camera/WAV pairs agree in duration; first-minute audio correlation peaks at **0 ms**. Host durations differ by 125 ms in ep29 and 41.667 ms in ep30/pt1.
- `foz.mp4` is the second camera; its audio matches `ian.wav` (correlation 0.9975). **ep30/pt2 has no separate second-host recording.**
- Screen shares contain substantial **leading black padding**, not just captured content. One 175.083-second file contains only 8.042 seconds after the initial black.
- The numbered and UUID-named pt2 shares contain different material. Their visible intervals, in file time, form a non-overlapping sequence.
- No recording timestamps or participant identifiers in probed tags. One shared Riverside preview matches Josh’s camera approximately **3.8 seconds earlier**; exact session alignment is UNVERIFIED.
- Apple M1 Max, 10 CPU cores, 62.6 GiB RAM. All five tested hardware H.264 encoders failed. Software `libx264 -preset veryfast` achieved **27.6×** on one 720p camera and **12.8–15.8×** on a two-camera 1080p composite.

## 1. Inventory

Commands below use:

```bash
cd /home/jshlyd/sbox/yellingatrobots
S=/tmp/yarpod-scouts/05-raw-inputs-machine
find ep29 ep30 -printf '%y %p %s\n' | sort
for f in ep29/* ep30/pt{1,2}/*; do
  ffprobe -v error -show_format -show_streams -of json "$f"
done
```

Relevant output tabulated below. Durations in seconds, sizes in bytes, video bitrates in bits/s. Extensions identify containers: MP4 (`major_brand=isom`) or WAV.

**Common stream fields:**

- Every video: `h264`, Main, `yuv420p`, 8-bit, `avg_frame_rate=24/1`, `r_frame_rate=24/1`, `start_time=0.000000`.
- **A:** one AAC-LC stream, 48,000 Hz, mono, `bits_per_sample=0` (no fixed PCM depth reported), `start_time=0.000000`, initial padding 1,024 samples.
- **W:** one `pcm_s16le` stream, 48,000 Hz, mono, 16-bit, `start_time=N/A`.
- **—:** no corresponding stream.

### ep29/

| File | Seconds | Bytes | Resolution | Video b/s | Audio |
|---|---:|---:|---|---:|---|
| ian.mp4 | 3580.875 | 693782082 | 1280×720 | 1475180 | A |
| ian.wav | 3580.875 | 343764078 | — | — | W |
| josh.mp4 | 3581.000 | 954859773 | 1280×720 | 2058878 | A |
| josh.wav | 3581.000 | 343776078 | — | — | W |

### ep30/pt1/

| File | Seconds | Bytes | Resolution | Video b/s | Audio |
|---|---:|---:|---|---:|---|
| foz.mp4 | 1039.125 | 196036822 | 1280×720 | 1434679 | A |
| ian.wav | 1039.125 | 99756078 | — | — | W |
| josh.mp4 | 1039.083 | 347570264 | 1280×720 | 2601612 | A |
| josh.wav | 1039.083 | 99752078 | — | — | W |
| screenshare1.mp4 | 1038.042 | 19757901 | 1920×970 | 151485 | — |
| screenshare2.mp4 | 870.667 | 4115337 | 1920×970 | 37028 | — |

### ep30/pt2/

UUID aliases below expand to `screenshare-<ID>-2-CFR.mp4`; `(1)` precedes `.mp4`.

| File | Seconds | Bytes | Resolution | Video b/s | Audio |
|---|---:|---:|---|---:|---|
| josh.mp4 | 4360.333 | 1393178445 | 1280×720 | 2481721 | A |
| josh.wav | 4360.333 | 418592078 | — | — | W |
| screenshare1.mp4 | 74.042 | 5198340 | 1920×970 | 560763 | — |
| screenshare2.mp4 | 153.167 | 6441203 | 1372×1078 | 335594 | — |
| screenshare3.mp4 | 175.083 | 2468213 | 1918×1058 | 111965 | — |
| 537abd87-aee4-4c64-a679 | 3368.042 | 370017500 | 1920×970 | 878092 | — |
| 69e75276-4d6d-4d47-8b6a | 2191.333 | 23638434 | 1840×1078 | 85519 | — |
| ace14bf5-4d7e-4065-bb28 | 1970.375 | 415396337 | 1920×970 | 1685737 | — |
| b9101267-3540-48e6-b917 | 3765.833 | 96757883 | 1470×1078 | 204769 | — |
| b9101267-3540-48e6-b917 (1) | 3765.833 | 96757883 | 1470×1078 | 204769 | — |

**CFR verification**, presentation timestamps sorted to account for packet reordering:

```bash
for f in ep29/*.mp4 ep30/pt{1,2}/*.mp4; do
  ffprobe -v error -select_streams v -show_entries packet=pts \
    -of csv=p=0 "$f" | sort -n |
    awk 'NR>1 {print $1-p} {p=$1}'
done | sort -n | uniq -c
```

Output: `743333 3750`. Every video's `time_base=1/90000`. No variable presentation intervals.

## 2. Sync and participant mapping

From unrounded ffprobe durations, differences in milliseconds:

| Set | Josh MP4−WAV | Ian/Foz MP4−WAV | Josh−Ian, both formats |
|---|---:|---:|---:|
| ep29 | 0 | 0 | +125 |
| pt1 | 0 | 0 | −41.667 |
| pt2 | 0 | — | — |

Josh’s embedded AAC in both ep30 parts ends 0.333 ms before video; other camera AAC durations equal video.

`python3 -B "$S/sync.py"` decoded each file using:

```bash
ffmpeg -v error -i "$f" -map 0:a:0 -t 60 -ac 1 -ar 8000 -f s16le -
```

Normalized correlation of 10 ms energy envelopes over ±5 s, then waveform refinement ±10 ms at 8 kHz:

| MP4 / WAV stem | Peak offset | Waveform correlation |
|---|---:|---:|
| ep29 ian/ian | 0 ms | 0.99649 |
| ep29 josh/josh | 0 ms | 0.99701 |
| pt1 foz/ian | 0 ms | 0.99753 |
| pt1 josh/josh | 0 ms | 0.99701 |
| pt2 josh/josh | 0 ms | 0.99758 |

Later audio alignment and inter-host conversational alignment: not measured.

```bash
for h in foz josh; do for t in 30 500 1000; do
  ffmpeg -n -v error -ss "$t" -i "ep30/pt1/$h.mp4" \
    -frames:v 1 -vf scale=480:-2 "$S/$h$t.png"
done; done
```

Visual inspection: Foz wears a black beanie, clear glasses and red shirt, guitars behind him; Josh wears white headphones and dark glasses in a different room. Three frames each show distinct camera feeds. Pt2 share 3 visibly labels the participants `Foz` and `josh`.

The complete pt2 listing above contains only Josh's MP4 and WAV with audio, each mono. No separate second voice channel or stream. Whether another voice is audible within that mono signal: **UNVERIFIED**.

```bash
sha256sum ep29/* ep30/pt{1,2}/* | sort
```

Only repeated digest, both `b9101267` files:

`c0a0850e17b87872afd3617bcc010d98eda57719dcb3227f13bb3330aca3a164`

## 3. Screen shares and timing

Full-file scans, excluding the byte-identical copy:

```bash
for f in ep30/pt1/s*.mp4 ep30/pt2/screenshare[123].mp4 \
         ep30/pt2/screenshare-*-CFR.mp4; do
  ffmpeg -hide_banner -i "$f" \
    -vf blackdetect=d=0.1:pix_th=0.03 -an -f null -
done
```

Output: each detected black interval started at zero; `black_end` below. No additional reported black intervals. Default picture threshold 98%.

| Share | Black ends (s) | File ends (s) | Remaining (s) | Content; 1080p legibility |
|---|---:|---:|---:|---|
| pt1 #2 | 728.000 | 870.667 | 142.667 | Split terminal; prompt readable |
| pt1 #1 | 883.125 | 1038.042 | 154.917 | Riverside dashboard/episode29; labels readable, small |
| pt2 #1 | None | 74.042 | 74.042 | Riverside episode29 project; labels readable, small |
| pt2 #2 | 85.458 | 153.167 | 67.708 | Screenshot of Riverside call; outer controls clear, nested text tiny |
| pt2 #3 | 167.042 | 175.083 | 8.042 | Recursive Riverside studio; timer and names readable |
| pt2 ace | 187.000 | 1970.375 | 1783.375 | Terminal, podcast CLI, file browser; readable |
| pt2 69e | 2037.125 | 2191.333 | 154.208 | Finder asset folders; filenames readable |
| pt2 537 | 2244.042 | 3368.042 | 1124.000 | Terminal prompts and thumbnail artwork; readable |
| pt2 b91, both | 3424.125 | 3765.833 | 341.708 | Kdenlive project/timeline; bin labels readable, fine controls small |

Native-resolution frame extraction and visual inspection:

```bash
bash "$S/sample.sh" '1 1 890 960 1035' '1 2 732 800 867' \
 '2 1 2 37 71' '2 2 88 120 150' '2 3 168 171 174'
bash "$S/sample.sh" '2 -ace 190 1000 1963' \
 '2 -69e 2040 2110 2188' '2 -537 2250 2800 3360' \
 '2 -b91 3430 3590 3758'
```

Script uses `ffmpeg -n -v error -ss "$t" -i "$f" -frames:v 1 "$p"`. Legibility observations at native pixel scale; rendered 1080p playback not measured.

No share covers its entire host session. Pt1 #1 ends 1.083 s before the longest host; pt2’s latest share ends 594.500 s before Josh. Numbered versus UUID files have different durations and sampled content, not equivalent whole-file encodes.

**Timing evidence:** Leading black produces sequential visible intervals within each part. Common session-zero placement remains **UNVERIFIED**. Pt2 #3 at file seconds 168/171/174 displays `00:02:43`/`00:02:46`/`00:02:49`, respectively, plus `josh & Foz — Take 02`.

`python3 -B "$S/mirror.py"` compared the embedded Josh tile against horizontally flipped Josh camera frames over ±6 seconds, using temporally centered grayscale pixels. Output: peak correlation `0.85243`, camera minus share `−91 frames` (−3.792 s); same-time correlation `−0.16680`. Separate two-second windows (`mirror168.py`, `mirror170.py`, `mirror172.py`) peaked at −91/−92/−95 frames. Preview latency versus export offset: **UNVERIFIED**.

## 4. Parts and embedded metadata

Longest host durations: **pt1 17:19.125**, **pt2 1:12:40.333**; arithmetic sum **1:29:59.458**, excluding any gap or overlap.

`ffmpeg -n -v error -ss "$t" -i "ep30/pt$p/josh.mp4" -frames:v 1 -vf scale=400:-2 "$S/$name.png"` at pt1 1038/1039 s and pt2 0/1 s shows the same setting, changed expression. Boundary gap/overlap: not measured.

```bash
for f in ep29/* ep30/pt{1,2}/*; do
  ffprobe -v error -show_entries format_tags:stream_tags \
    -of compact "$f"
done | sort | uniq -c
```

Only format tags: MP4 brands/version and encoder; WAV encoder. `Lavf61.7.100` (ep29), `Lavf61.7.103` (ep30 except pt2 #1), `Lavf60.16.101` (pt2 #1). Stream tags: `language=und`, `VideoHandler`, `SoundHandler`, nine shares additionally `Lavc61.19.101 libx264`. No `creation_time`, original filenames, participant names, recording starts or share offsets.

## 5. Machine and throughput

| Command | Relevant output |
|---|---|
| `lscpu` | 10 CPUs; Icestorm-M1-Max ×2, Firestorm-M1-Max ×8; one thread/core |
| `grep MemTotal /proc/meminfo` | 65663760 kB |
| `df -h /home/jshlyd/{sbox,tech} /tmp` | All `/dev/mapper/vg-root`, 726G total, 535G available |
| `printenv XDG_SESSION_TYPE WAYLAND_DISPLAY DISPLAY` | `wayland`, `wayland-1`, `:0` |
| `python3 --version; node --version` | Python 3.14.10; Node v24.22.3 |
| `ffmpeg -version` | 9.0.2, aarch64 Linux |
| `ffmpeg -v verbose -init_hw_device vulkan=g:0 -i ep29/josh.mp4 -t 0.1 -an -f null -` | Apple M1 Max (G13C C0) integrated; llvmpipe software |

`ffmpeg -hide_banner -hwaccels`: `vdpau cuda vaapi qsv drm opencl vulkan`.

`ffmpeg -hide_banner -encoders` / `-decoders`, hardware wrappers:

| Backend | Encoders | Decoders |
|---|---|---|
| NVENC/CUVID | AV1,H264,HEVC | AV1,H264,HEVC,MJPEG,MPEG1/2/4,VC1,VP8/9 |
| QSV | AV1,H264,HEVC,MJPEG,MPEG2,VP9 | AV1,H264,HEVC,MJPEG,MPEG2,VC1,VP8/9,VVC |
| VAAPI | AV1,H264,HEVC,MJPEG,MPEG2,VP8/9 | No named wrapper |
| Vulkan | AV1,H264,HEVC | No named wrapper |
| V4L2M2M | H263,H264,HEVC,MPEG4,VP8 | H263,H264,HEVC,MPEG1/2/4,VC1,VP8/9 |

### Actual H.264 encoding

```bash
ffmpeg -n -hide_banner -i ep29/josh.mp4 -t 5 -an \
  -c:v "$c" "${options[@]}" "$S/$c.mp4"
```

| Encoder | Additional options | Output |
|---|---|---|
| libx264 | `-preset veryfast` | 120 frames, 5.000 s, **27.6×** |
| h264_nvenc | — | Cannot load libcuda.so.1 |
| h264_qsv | — | Error creating MFX session: −9 |
| h264_vaapi | `-vaapi_device /dev/dri/renderD128 -vf format=nv12,hwupload` | VAAPI initialization failed |
| h264_vulkan | `-init_hw_device vulkan=g:0 -filter_hw_device g -vf format=nv12,hwupload` | Missing VK_KHR_video_encode_queue |
| h264_v4l2m2m | — | Could not find a valid device |

### Software preview/render proxies

```bash
ffmpeg -hide_banner -i ep29/josh.mp4 -t 60 -an -f null -
F='[0:v]scale=960:540[a];[1:v]scale=960:540[b];[a][b]hstack,pad=1920:1080:0:270'
ffmpeg -hide_banner -i ep29/josh.mp4 -i ep29/ian.mp4 \
  -filter_complex "$F" -t 60 -an -f null -
ffmpeg -n -hide_banner -i ep29/josh.mp4 -i ep29/ian.mp4 \
  -filter_complex "$F" -t 60 -an -c:v libx264 \
  -preset veryfast "$S/pair.mp4"
```

Single-camera decode: **95.2×**. Composite to null, three runs: **6.90×, 5.41×, 24.2×**. Composite encode, separate output filenames: **12.8×, 15.8×, 14.8×**; verified 1920×1080, 1,440 frames, 60 s. Interactive playback, seeking, hardware decoding and full-episode rendering: not measured.
