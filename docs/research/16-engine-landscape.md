## Summary

- **Assessment: use native FFmpeg, with one timeline-to-filter-graph compiler for preview and export.** It is the only candidate with local evidence covering all three requirements.
- A new **40-minute render with changing layouts** took 207.5 s (**11.6×**), including H.264 software encoding and stereo 24-bit PCM.
- The corresponding segmented preview rendered at **10.2×**. Chromium accepted all 1,200 segments without a buffered-range gap. Three sampled joins played without dropped frames.
- Replacing a two-second picture segment took **683–812 ms** through presentation in Chromium at idle. Under concurrent rendering, one of three replacements exceeded one second.
- **Keep audio and video in separate MSE buffers.** Independently encoded AAC segments do not reproduce the packet boundaries of a continuous encode.
- GES deserves a second look: **9.7×** in a short local test, but produced an extra video frame. MLT missed both speed targets in the new tests.
- **VisualFries** is the closest additional architectural reference: transcript-defined programs, cached render chunks, short-GOP preview proxies and a shared audio mix.
- No browser-native renderer found with primary-source evidence of ≥5× software export for this workload.

All web sources below were fetched **2026-12-16 UTC**. Local measurements were made on that date. Local command and output references are detailed in §§2–3 and 9–10. All new test files are confined to `/tmp/tmp.sCmCXlbFxC/`. No repository files changed.

## 1. Candidates, licences and releases

Latest stable release means the upstream release page or npm `dist-tags.latest` and its publication timestamp, not the most recent repository commit. Where these differ, both are noted where material.

| Candidate | What it is | Licence and commercial terms | Latest stable release |
|---|---|---|---|
| **FFmpeg** | Native media processing libraries and CLI. | LGPL-2.1+ by default; enabling GPL components, including libx264, makes the combined FFmpeg build GPL. No company-size condition. [Licence](https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md) | [9.1, 2026-11-20](https://ffmpeg.org/download.html) |
| **MLT** | Multitrack multimedia framework, XML projects, bindings and `melt`. | LGPL-2.1 core; configurable GPL modules. Notably the `volume` filter is GPLv2, `qtblend` LGPL-2.1. [Features](https://www.mltframework.org/features/), [volume](https://github.com/mltframework/mlt/blob/master/src/modules/normalize/filter_volume.yml), [qtblend](https://github.com/mltframework/mlt/blob/master/src/modules/qt/transition_qtblend.yml) | [7.42.0, 2026-10-03](https://github.com/mltframework/mlt/releases/tag/v7.42.0) |
| **GES** | GStreamer Editing Services: timeline, clips, layers and rendering pipelines. | [LGPL-2.1](https://github.com/GStreamer/gstreamer/blob/main/subprojects/gst-editing-services/COPYING); check selected codecs separately. | [1.28.10, 2026-12-10](https://gstreamer.freedesktop.org/src/gst-editing-services/) |
| **Remotion** | React compositions rendered by frame. | Custom licence. Free for individuals, nonprofits, for-profit organizations with **up to three employees**, and noncommercial evaluation. Otherwise company licence required. Restrictions on selling derivatives. [Licence](https://github.com/remotion-dev/remotion/blob/main/LICENSE.md) | [4.0.550, 2026-12-14](https://registry.npmjs.org/remotion) |
| **Revideo** | Motion Canvas fork with headless rendering and React player. | [MIT](https://github.com/midrender/revideo/blob/HEAD/LICENSE) | [0.11.0, 2026-07-10](https://registry.npmjs.org/@revideo/core) |
| **Motion Canvas** | TypeScript animation framework and browser-based animation editor. | [MIT](https://github.com/motion-canvas/motion-canvas/blob/HEAD/LICENSE) | [3.17.2, 2024-12-14](https://github.com/motion-canvas/motion-canvas/releases/tag/v3.17.2); [alpha published 2025-02-16](https://registry.npmjs.org/@motion-canvas/core) |
| **Mediabunny** | JavaScript demuxing, decoding, encoding, muxing and conversion toolkit, not an NLE. | [MPL-2.0](https://github.com/Vanilagy/mediabunny/blob/HEAD/LICENSE); server extension also MPL-2.0. | [1.66.8, 2026-12-15](https://registry.npmjs.org/mediabunny) |
| **Diffusion Studio Core** | Browser composition engine using Canvas 2D and WebCodecs. | [MPL-2.0 licence file](https://github.com/diffusionstudio/core/blob/HEAD/LICENSE). [README](https://github.com/diffusionstudio/core#pricing) separately stipulates a watermark for free use and a perpetual purchased key for removal, restricted to one organization. | [4.0.3, 2025-11-30](https://registry.npmjs.org/@diffusionstudio/core) |
| **Etro** | Browser audiovisual layers and GLSL effects. | [GPL-3.0](https://github.com/etro-js/etro#license) | [0.14.1, 2026-08-12](https://github.com/etro-js/etro/releases/tag/v0.14.1) |
| **Omniclip** | Embeddable browser editor with a compositor and export controller. | [MIT licence file](https://github.com/omni-media/omniclip/blob/v1.1.3/LICENSE), but [package manifest says ISC](https://github.com/omni-media/omniclip/blob/v1.1.3/package.json). | [@omnimedia/omniclip 1.1.3, 2025-08-07](https://registry.npmjs.org/@omnimedia/omniclip) |
| **Twick** | Modular React editor, timeline, player, visualizer and export packages. | [Sustainable Use License](https://github.com/ncounterspecialist/twick/blob/HEAD/LICENSE.md). Commercial applications permitted subject to restrictions; separate agreement for hosted provision, competing commercial products or substantial revenue from the functionality. Not conventional open source. | [0.15.31, 2026-05-07 on npm](https://registry.npmjs.org/@twick/live-player); [GitHub release 2026-03-18](https://github.com/ncounterspecialist/twick/releases/tag/v0.15.31) |
| **WebAV** — additional | WebCodecs clip processing, interactive canvas and offline combinator. | [MIT](https://github.com/WebAV-Tech/WebAV/blob/HEAD/LICENSE); commercial Pro product separate. | [1.2.8, 2026-01-10](https://registry.npmjs.org/@webav/av-cliper) |
| **Velocut** — additional | Rust/WASM editing engine with reusable WebGPU/WebCodecs render SDK. | [MIT](https://github.com/open-ribbi/velocut/blob/HEAD/LICENSE) | [0.0.2, 2026-09-17](https://registry.npmjs.org/@velocut/render-sdk); [repository activity 2026-10-13](https://api.github.com/repos/open-ribbi/velocut) |
| **VisualFries** — additional | Transcript-addressed video programs and Svelte scenes, browser player and headless rendering. | [MIT](https://github.com/ContentFries/visualfries/blob/HEAD/LICENSE) | [0.17.1, 2026-12-14](https://registry.npmjs.org/visualfries) |
| **mpv/libmpv** | Native media player, embedding API and virtual-file EDL format. | [GPL-2.0+ by default; LGPL build possible](https://github.com/mpv-player/mpv/blob/master/Copyright). | [0.42.0, 2026-11-05](https://github.com/mpv-player/mpv/releases/tag/v0.42.0) |
| **OpenTimelineIO** | Interchange schema and library for editorial decisions and media references. | [Apache-2.0](https://github.com/AcademySoftwareFoundation/OpenTimelineIO/blob/main/LICENSE.txt) | [0.18.1, 2025-11-09](https://pypi.org/pypi/opentimelineio/json) |

The listed standard MIT, ISC, GPL, LGPL, MPL and Apache licences do not impose an employee-count threshold. Licence obligations on redistribution remain distinct from the ability to make commercial videos. The Diffusion Studio licence/README discrepancy warrants clarification before relying on unwatermarked output.

## 2. Live preview, browser integration and cut accuracy

| Engine | Preview and edit path | Cut accuracy and latency |
|---|---|---|
| **FFmpeg** | Server renders the requested interval using the final filter graph. Browser consumes fMP4 via MSE; paused preview can use individual rendered frames. | Input `-ss` with transcoding and default accurate seeking decodes and discards from the preceding seek point. `trim`, `atrim`, timestamp expressions and frame selection permit explicit boundaries. Measured browser timings below. [CLI](https://ffmpeg.org/ffmpeg.html), [filters](https://ffmpeg.org/ffmpeg-filters.html) |
| **MLT** | Native producers, playlists and tractors feed a preview or encoding consumer. Bindings can keep the graph alive; `melt` can render intervals. Browser needs an encoded stream or frame bridge. | Frame-indexed, inclusive in/out points. MLT documents frame-accurate seeking for many formats; realtime consumers may drop frames. [Framework](https://www.mltframework.org/docs/framework/), [XML](https://www.mltframework.org/docs/mltxml/), [consumer](https://github.com/mltframework/mlt/blob/master/src/modules/avformat/consumer_avformat.yml) |
| **GES** | A `GESTimeline` is itself a GStreamer element. `GESPipeline` switches between preview sinks and `encodebin`. Edits become active on timeline commit. Browser needs a stream/frame bridge. | Frame/time conversion APIs; accurate seek is separate from key-unit seeking. Local export exhibited an extra end frame. [Pipeline](https://gstreamer.freedesktop.org/documentation/gst-editing-services/gespipeline.html), [timeline](https://gstreamer.freedesktop.org/documentation/gst-editing-services/gestimeline.html), [seeking](https://gstreamer.freedesktop.org/documentation/additional/design/seeking.html) |
| **Remotion** | React `<Player>` receives the same composition and changing props. Recommended `<Video>` uses Mediabunny and Canvas, with buffering support and alternative decoding paths. | Frame-indexed composition; exact extraction documented for render, not a guarantee of uninterrupted realtime presentation. [Player](https://www.remotion.dev/docs/player/player), [Video](https://www.remotion.dev/docs/media/video) |
| **Revideo** | React player renders the same TypeScript scene used for export. Playing uses HTML video; export can use WebCodecs or FFmpeg. | Playing code explicitly corrects video time when discrepancy exceeds **1 s**; paused/render paths differ. Not a frame-locked realtime guarantee. [Player architecture](https://github.com/midrender/revideo), [Video implementation](https://github.com/midrender/revideo/blob/HEAD/packages/2d/src/lib/components/Video.ts) |
| **Motion Canvas** | Browser player executes the animation scene and draws Canvas frames. | Frame-indexed scene, but playing HTML video uses a **0.2 s** correction threshold; paused/render paths seek explicitly. [Released video implementation](https://github.com/motion-canvas/motion-canvas/blob/v3.17.2/packages/2d/src/lib/components/Video.ts) |
| **Mediabunny** | Application supplies composition, scheduling and audio clock. Video sample sinks supply decoded frames to Canvas/WebGL. | `getSample(t)` returns the last presented sample at or before `t`. Accurate selection is possible; timely delivery is the application's responsibility. [Media sinks](https://mediabunny.dev/guide/media-sinks) |
| **Diffusion Core** | Mount a composition; `play()`, `pause()`, `seek()` and `screenshot()` operate on the browser compositor. | Explicit seeking; no verified realtime cut error bound. [Composition](https://docs.diffusion.studio/docs/composition), [architecture](https://github.com/diffusionstudio/core) |
| **Etro** | Browser movie, canvas layers and media elements. Updates occur during playback. | Layer-relative timestamps and seeks; no verified source-frame guarantee during playback. [Movie source](https://github.com/etro-js/etro/blob/HEAD/src/movie/movie.ts) |
| **Omniclip** | Interactive compositor controls video/audio elements. Export calls the same `compose_effects` method with explicit timestamps. | Shared visual composition, different media supply and timing paths. [Compositor](https://github.com/omni-media/omniclip/blob/HEAD/s/context/controllers/compositor/controller.ts), [export](https://github.com/omni-media/omniclip/blob/HEAD/s/context/controllers/video-export/controller.ts) |
| **Twick** | React `LivePlayer` supports changing project data and loads the visualizer project. Browser export uses that visualizer too. | Real-time updates documented; frame accuracy and edit-to-presentation latency not found. [Live player](https://github.com/ncounterspecialist/twick/tree/HEAD/packages/live-player), [browser renderer](https://github.com/ncounterspecialist/twick/blob/HEAD/packages/browser-render/src/browser-renderer.ts) |
| **WebAV** | Interactive `AVCanvas`, timestamped `previewFrame()`, Web Audio and sprites. `createCombinator()` builds export from the displayed scene. | Timestamp-addressed preview and decoding; no documented realtime accuracy bound. [Canvas source](https://github.com/WebAV-Tech/WebAV/blob/HEAD/packages/av-canvas/src/av-canvas.ts) |
| **Velocut** | WebGPU renderer consumes frame graphs. Preview follows an audio clock and can use low-resolution proxies. | Export source explicitly describes preview as **best-effort, nearest decoded frame**, export as exact. [SDK](https://github.com/open-ribbi/velocut/tree/HEAD/web/packages/render-sdk), [exporter](https://github.com/open-ribbi/velocut/blob/HEAD/web/packages/render-sdk/src/exporter.ts) |
| **VisualFries** | Browser player draws the program from cached 960-pixel-long-edge proxies, keyframes every 12 frames, with the program’s own mixed audio as clock. | Same scene definitions, but approximations to certain effects and no motion blur in preview. Seek API rejects after 5 s without the requested frame. [Live preview](https://github.com/ContentFries/visualfries/blob/HEAD/docs/MOTION.md#live-preview), [player](https://github.com/ContentFries/visualfries/blob/HEAD/src/lib/motion/live-player.ts) |
| **mpv** | EDL concatenates source ranges; `!new_stream` adds parallel tracks. libmpv exposes OpenGL and software rendering. Native display, not a browser component. | High-resolution seeking decodes from the previous keyframe. Browser requires another transport. [EDL](https://github.com/mpv-player/mpv/blob/master/DOCS/edl-mpv.rst), [seeking](https://github.com/mpv-player/mpv/blob/master/DOCS/man/options.rst), [render API](https://github.com/mpv-player/mpv/blob/master/include/mpv/render.h) |
| **OTIO** | No player or decoder. | Rational frame/time representation, not a presentation implementation. [Timeline structure](https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-timeline-structure.html) |

### Local browser measurements

New test: headless Chromium 159, warm browser, fresh FFmpeg process per edit. Existing frames were removed and replaced at episode times 38, 1,198 and 2,398 seconds. Browser reads were local files, not HTTP. Timer ran through `requestVideoFrameCallback` and a small canvas pixel check. The changed image was confirmed at the same media timestamp.

| Replacement | No competing render | Concurrent software export |
|---|---:|---:|
| Two-second multiplexed H.264/AAC | 879, 982, 865 ms | 1,070, 1,003, 971 ms |
| Two-second H.264, audio untouched | **812, 788, 683 ms** | 1,102, 927, 955 ms |
| Single JPEG, four source positions | **400–558 ms** | **521–629 ms** |

Commands: `source paths; node pre_replace.cjs`, `node pre_split.cjs`, `node pre_still2.cjs`; concurrent job `bash pre_layouts 100 180 load.mov -c:a pcm_s24le` returned `30866 ms`. JPEG measurement included browser decode and two animation callbacks, not video playback readiness.

The initial harness repeated a Nix store plugin search on every edit. `execFileSync('bash',['-c','source paths'])` alone measured 393 ms; moving setup outside the timer produced the results above. Initial loaded multiplexed tests ranged from 984 to 1,098 ms.

The browser API signals presentation for composition, not physical monitor scanout. [Video frame callback specification](https://wicg.github.io/video-rvfc/).

## 3. Final rendering and speed

### Local native-engine measurements

Same episode-29 camera inputs, software H.264, 1280×720 at 24 fps. FFmpeg and GES used separate host WAVs. MLT used the existing generated project from report 07.

| Engine and workload | Output duration | Wall time | Speed |
|---|---:|---:|---:|
| FFmpeg, constant two-up, PCM MOV | 40 min | 132.350 s | **18.1×** |
| FFmpeg, repeated layout changes, PCM MOV | 40 min | 207.499 s | **11.6×** |
| FFmpeg, same changing layouts, AAC fMP4 HLS | 40 min | 235.876 s | **10.2×** |
| GES, two-up, PCM MOV | 60 s requested | 6.165 s | **9.7×**, extra frame |
| MLT, two-up, PCM MOV | 60 s | 16.343 s | **3.7×** |
| MLT, original report 07, AAC MP4 | 60 s | 11.781–11.868 s | **5.1×** |

Evidence:

- `bash runf 100 2400 full.mov -c:a pcm_s24le` → `132350 ms`.
- `bash layouts 100 2400 changing.mov -c:a pcm_s24le` → `207499 ms`. Every minute: 20 s centre-cropped two-up, 20 s Josh, 20 s Ian. Graph used `split`, `crop`, `hstack`, timed `overlay`, and independent `amix`. `libx264`, `veryfast`, CRF 23, `yuv420p`.
- Same `layouts` script with `-c:a aac -b:a 160k -g 48 -bf 0 -sc_threshold 0 -f hls -hls_time 2 -hls_segment_type fmp4 -hls_playlist_type vod` → `235876 ms`.
- `ffprobe -count_packets -show_entries stream=codec_name,avg_frame_rate,duration,nb_read_packets,sample_rate,channels ... changing.mov` → H.264 `24/1`, `2400.000000`, `57600`; PCM s24le `48000`, stereo, `2400.000000`.
- `ffmpeg` frame selection of frames 479, 480, 959 and 960 from both outputs, stacked into `visual.jpg` and inspected: identical layout changes at both boundaries.
- `bash rung2 1729.0 60.0 gfix60.mov` → `6165 ms`; `ffprobe` → **1,441 frames, 60.041667 s video, 60.000000 s audio**. Two seconds produced 49 frames in 951 ms. GES 1.28.9, `qtmux:x264enc|element-properties,speed-preset=3,pass=5,quantizer=23:audio/x-raw,format=S24LE,rate=48000,channels=2`. `gst-inspect-1.0 x264enc` confirms 3 = veryfast, 5 = constant quality. [Profile syntax](https://gstreamer.freedesktop.org/documentation/pbutils/encoding-profile.html).
- `bash runm 1729 60 mstereo.mov acodec=pcm_s24le` → `16343 ms`, 1,440 frames. Three two-second AAC/fMP4 runs took 1,669, 1,827 and 1,542 ms. Same offscreen Qt setup and `real_time=-2` as [local report 07](file:///home/jshlyd/tech/yarpod/docs/research/07-twoup-headless-render.md).

These are workload measurements, not controlled cross-engine benchmarks. The original AAC measurements remain useful; they do not establish the performance of PCM output or more complex graphs.

### Other renderers

| Engine | Final-output path | Published speed evidence |
|---|---|---|
| Remotion | Chromium frame rendering, parallel workers and FFmpeg encoding; H.264/MOV with PCM-16 supported. [Renderer](https://www.remotion.dev/docs/renderer/render-media), [formats](https://www.remotion.dev/docs/encoding) | Recommends benchmarking concurrency and avoiding expensive effects. No matching numeric throughput found. [Performance](https://www.remotion.dev/docs/performance) |
| Revideo | Headless `renderVideo()`, FFmpeg or WASM exporter, configurable workers and range renders. | Video elements are expensive; MP4 WebCodecs path recommended. No matching speed found. [API](https://github.com/midrender/revideo/blob/HEAD/packages/docs/src/content/api-reference/renderer/renderVideo.mdx), [performance](https://github.com/midrender/revideo/blob/HEAD/packages/docs/src/content/common-issues/slow-rendering.mdx) |
| Motion Canvas | Image sequence or FFmpeg plugin consuming frames from the browser. | No matching speed found. [Documentation](https://motioncanvas.io/docs/rendering/), [released exporter](https://github.com/motion-canvas/motion-canvas/blob/v3.17.2/packages/ffmpeg/server/FFmpegExporterServer.ts) |
| Mediabunny | Application renders frames to Canvas or supplies samples; library encodes and muxes. Node extension wraps native FFmpeg through NodeAV. | No composition benchmark found. [Writing media](https://mediabunny.dev/guide/writing-media-files), [server extension](https://github.com/Vanilagy/mediabunny/tree/HEAD/packages/server) |
| Diffusion Core | Client-side WebCodecs encoder; defaults include AVC and AAC. | No matching speed found. [Rendering](https://docs.diffusion.studio/docs/rendering) |
| Etro | Canvas/audio capture with MediaRecorder. | **Realtime** recording; offline rendering listed as forthcoming. [README](https://github.com/etro-js/etro) |
| Omniclip | Frame-by-frame browser composition and video encoding; FFmpeg-based audio mixing/muxing. | No matching speed found. [Export controller](https://github.com/omni-media/omniclip/blob/HEAD/s/context/controllers/video-export/controller.ts), [audio muxer](https://github.com/omni-media/omniclip/blob/HEAD/s/context/controllers/video-export/helpers/FFmpegHelper/helper.ts) |
| Twick | Browser WebCodecs/WASM or Node render-server with FFmpeg. | No matching speed found. Upstream directs long videos to server rendering. [Export decision tree](https://github.com/ncounterspecialist/twick#export-decision-tree-when-to-use-which-path) |
| WebAV | Offline `Combinator`, WebCodecs encoders, streamed MP4 output. | Claims **20× faster than ffmpeg.wasm**, not 20× realtime or 20× native FFmpeg. [README](https://github.com/WebAV-Tech/WebAV), [implementation](https://github.com/WebAV-Tech/WebAV/blob/HEAD/packages/av-cliper/src/combinator.ts) |
| Velocut | Exact original-source frames, offscreen WebGPU renderer, VideoEncoder, AAC AudioEncoder and MP4 muxing. | No matching speed found. [Exporter](https://github.com/open-ribbi/velocut/blob/HEAD/web/packages/render-sdk/src/exporter.ts) |
| VisualFries | Playwright/Chromium renders scenes from extracted frames, pipes captures to FFmpeg, caches encoded chunks and mixes audio separately. | No matching speed found. [Motion renderer](https://github.com/ContentFries/visualfries/blob/HEAD/docs/MOTION.md#how-frames-are-made), [chunk implementation](https://github.com/ContentFries/visualfries/blob/HEAD/src/lib/motion/chunks.ts) |
| mpv / OTIO | Preview-only candidate / interchange-only candidate. | No applicable final-render benchmark. |

## 4. Long compositions and sparse keyframes

**The relevant distinction is sequential playback versus random access.** An hour-long recording does not itself require decoding an hour for every edit. Accurate random access can require decoding from the previous keyframe. With the supplied ten-second GOP and 24 fps, that is approximately 240 source frames per camera in the worst position.

| Candidate | Primary-source evidence |
|---|---|
| **FFmpeg** | [Accurate seeking](https://ffmpeg.org/ffmpeg.html#Main-options) explicitly decodes the excess interval. Local [report 08](file:///home/jshlyd/tech/yarpod/docs/research/08-preview-chunk-latency.md) found 313–386 ms for two seconds at source positions 10, 1,800 and 3,500 s. The new 40-minute runs completed. |
| **MLT** | Its FFmpeg producer exposes `seek_threshold`, explicitly citing seeking problems with missing I-frames. [Producer metadata](https://github.com/mltframework/mlt/blob/master/src/modules/avformat/producer_avformat.yml). No 40-minute ceiling found. |
| **GES** | GStreamer documents exact versus key-unit seeking, including formats requiring a complete scan and streams with few keyframes. [Seeking design](https://gstreamer.freedesktop.org/documentation/additional/design/seeking.html). No applicable duration ceiling found. |
| **Remotion** | [Issue #3088](https://github.com/remotion-dev/remotion/issues/3088) describes almost the exact workload: two side-by-side 40-minute videos, slowing to approximately 5 fps after 20–30% of the render. A maintainer marked it **fixed** by [#3106](https://github.com/remotion-dev/remotion/pull/3106). It concerned the older OffthreadVideo path. Not evidence of a current defect. |
| **Revideo** | [Slow-rendering guide](https://github.com/midrender/revideo/blob/HEAD/packages/docs/src/content/common-issues/slow-rendering.mdx) documents video decoding and oversized media costs. No explicit 40-minute limit found. |
| **Motion Canvas** | No matching duration/GOP limit found in the inspected documentation or repository issue search. HTML-video synchronization behavior remains relevant (§2). |
| **Mediabunny** | [Lazy reads](https://mediabunny.dev/guide/reading-media-files) avoid loading whole inputs. Its [sink implementation](https://github.com/Vanilagy/mediabunny/blob/HEAD/src/media-sink.ts) restarts decoding at a key packet when needed. [Writing guide](https://mediabunny.dev/guide/writing-media-files) recommends streaming rather than an in-memory target for large files. |
| **Diffusion Core** | [Rendering guide](https://docs.diffusion.studio/docs/rendering) supports direct-to-disk chunks for outputs larger than available RAM. No specific sparse-GOP or duration limit found. |
| **Etro / Omniclip** | No matching explicit duration/GOP limit found. Etro's realtime recording limitation applies independently of duration. |
| **Twick** | [README](https://github.com/ncounterspecialist/twick) recommends browser export only for approximately **2–3 minutes of HD** and warns about OOM/tab crashes. [Issue #117](https://github.com/ncounterspecialist/twick/issues/117) reports long-video timeline navigation problems, subsequently addressed through configurable zoom. |
| **WebAV** | [MP4Clip source](https://github.com/WebAV-Tech/WebAV/blob/HEAD/packages/av-cliper/src/clips/mp4-clip.ts) explicitly locates GOP/IDR boundaries. No applicable duration guarantee found. |
| **Velocut** | [Media worker](https://github.com/open-ribbi/velocut/blob/HEAD/web/packages/render-sdk/src/media.worker.ts) explicitly handles long-GOP catch-up by surfacing intermediate previews roughly every 150 ms, and may begin decoding an earlier GOP for open-GOP material. |
| **VisualFries** | [Motion docs](https://github.com/ContentFries/visualfries/blob/HEAD/docs/MOTION.md) use frequent-keyframe preview proxies. Efficient source seeking requires zero-start CFR MP4/MOV; other inputs may decode from the beginning. |
| **mpv** | [High-resolution seek options](https://github.com/mpv-player/mpv/blob/master/DOCS/man/options.rst) document precisely the preceding-keyframe decoding cost. |
| **OTIO** | No decode workload; timeline duration is represented as rational time. [Time model](https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-timeline-structure.html) |

Two newer Remotion reports should **not** be counted as established defects: the reporters withdrew their performance conclusions in [#10215](https://github.com/remotion-dev/remotion/issues/10215) and [#10908](https://github.com/remotion-dev/remotion/issues/10908).

## 5. Audio: mixing, automation and L-cuts

An L-cut requires picture and sound to have independently timed source intervals. It does not require a transition effect if the engine already supports independently positioned audio.

| Engine | Multitrack mixing, time-varying gain and independent audio |
|---|---|
| **FFmpeg** | `amix`, `atrim`, `adelay`, `asetpts`, `afade`, `volume` expressions evaluated per frame, `sidechaincompress` for ducking. Independent audio graph supports L-cuts. [Filter reference](https://ffmpeg.org/ffmpeg-filters.html) |
| **MLT** | Independent playlists, [mix transition](https://github.com/mltframework/mlt/blob/master/src/modules/core/transition_mix.yml) and [animated dB volume](https://github.com/mltframework/mlt/blob/master/src/modules/normalize/filter_volume.yml). |
| **GES** | Overlapping layers with audio/video track selection, per-clip volume and timed control bindings. [CLI](https://gstreamer.freedesktop.org/documentation/tools/ges-launch.html), [track elements](https://gstreamer.freedesktop.org/documentation/gst-editing-services/gestrackelement.html), [interpolation](https://gstreamer.freedesktop.org/documentation/application-development/advanced/dparams.html) |
| **Remotion** | Independently timed [sequences](https://www.remotion.dev/docs/sequence) and [audio](https://www.remotion.dev/docs/media/audio), with frame-based [volume interpolation](https://www.remotion.dev/docs/media/video#volume). |
| **Revideo** | Separate media nodes and FFmpeg `amix`. Export [collects one volume per asset key](https://github.com/midrender/revideo/blob/HEAD/packages/ffmpeg/src/generate-audio.ts); continuous gain automation parity not established. |
| **Motion Canvas** | Released [3.17.2 exporter](https://github.com/motion-canvas/motion-canvas/blob/v3.17.2/packages/ffmpeg/server/FFmpegExporterServer.ts) accepts one project audio file and offset. [Repository HEAD](https://github.com/motion-canvas/motion-canvas/blob/HEAD/packages/ffmpeg/server/FFmpegExporterServer.ts) has multiple sounds, trim, delay, gain and mixing. Do not assume HEAD capabilities in stable npm. |
| **Mediabunny** | Supplies audio samples, PCM support and AudioBuffer ingestion. Application supplies timeline mixing and automation, e.g. Web Audio gain nodes. [Sources](https://mediabunny.dev/guide/media-sources), [Web Audio specification](https://www.w3.org/TR/webaudio-1.1/) |
| **Diffusion Core** | Independent audio clips with trimming and offsets, layering and audio ramps. [Audio guide](https://docs.diffusion.studio/docs/clips/audio), [features](https://github.com/diffusionstudio/core) |
| **Etro** | Web Audio layers, independent start times and dynamically evaluated volume. [Audio implementation](https://github.com/etro-js/etro/blob/HEAD/src/layer/audio-source.ts) |
| **Omniclip** | Separate audio and video sources mixed via FFmpeg `amix`; [README](https://github.com/omni-media/omniclip) still lists volume editing as future work. [Muxer](https://github.com/omni-media/omniclip/blob/HEAD/s/context/controllers/video-export/helpers/FFmpegHelper/helper.ts) |
| **Twick** | Independent audio elements with start/end/trim and volume. Browser [audio processor](https://github.com/ncounterspecialist/twick/blob/HEAD/packages/browser-render/src/audio/audio-processor.ts) sums buffers with per-asset volume. Continuous gain automation parity not established. |
| **WebAV** | Independent audio sprites and PCM mixing in the [combinator](https://github.com/WebAV-Tech/WebAV/blob/HEAD/packages/av-cliper/src/combinator.ts); clip-level volume. Automation would require additional processing. |
| **Velocut** | [Editor](https://github.com/open-ribbi/velocut) documents mixed playback and volume keyframes. [Export](https://github.com/open-ribbi/velocut/blob/HEAD/web/packages/render-sdk/src/exporter.ts) mixes small windows rather than allocating the entire episode's audio. |
| **VisualFries** | Separate speech, music and effects stems, equal-power speech edits, music gain keys and fades, loudness normalization and true-peak limiting. The mix is independent of visual chunks. [Audio source](https://github.com/ContentFries/visualfries/blob/HEAD/src/lib/motion/audio.ts). Automatic level changes during speech pauses explicitly not provided; use gain keys. [Program docs](https://github.com/ContentFries/visualfries/blob/HEAD/docs/MOTION.md) |
| **mpv** | Parallel EDL tracks and `--lavfi-complex` with `amix` and FFmpeg filters. [Options](https://github.com/mpv-player/mpv/blob/master/DOCS/man/options.rst) |
| **OTIO** | Models independent audio tracks and recommends additive mixing; actual effects remain application-specific. [Rendering semantics](https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-timeline-structure.html#rendering) |

## 6. Text, graphics and animated layouts

| Engine | Facilities |
|---|---|
| **FFmpeg** | `drawtext`, subtitles, image overlays, `crop`, `scale`, animated overlay coordinates, `zoompan`, `xfade` and expressions. [Filters](https://ffmpeg.org/ffmpeg-filters.html) |
| **MLT** | [Dynamic text](https://github.com/mltframework/mlt/blob/master/src/modules/plus/filter_dynamictext.yml), [keyframable qtblend rectangles](https://github.com/mltframework/mlt/blob/master/src/modules/qt/transition_qtblend.yml), easing and vector animation support. [Features](https://www.mltframework.org/features/) |
| **GES** | Title clips, effects, transitions, alpha, position and size with controllable properties. [Timeline description](https://gstreamer.freedesktop.org/documentation/tools/ges-launch.html), [control bindings](https://gstreamer.freedesktop.org/documentation/gst-editing-services/gestrackelement.html) |
| **Remotion** | React, CSS, SVG and frame-based interpolation. Upstream recommends `useCurrentFrame()` rather than CSS animations. [Animation guide](https://www.remotion.dev/docs/animating-properties) |
| **Revideo / Motion Canvas** | Programmable scene nodes, text, shapes and animation. [Revideo](https://github.com/midrender/revideo), [Motion Canvas](https://github.com/motion-canvas/motion-canvas), [node implementation](https://github.com/motion-canvas/motion-canvas/blob/v3.17.2/packages/2d/src/lib/components/Node.ts) |
| **Mediabunny** | Canvas and video sample ingestion; graphics, transforms and keyframe evaluation are application code. [Media sources](https://mediabunny.dev/guide/media-sources) |
| **Diffusion Core** | Rich text, shapes, captions, masks, transitions and keyframe animation. [Documentation](https://docs.diffusion.studio/docs/keyframe-animations) |
| **Etro** | Text/image layers, keyframes, custom functions and GLSL effects. [README](https://github.com/etro-js/etro) |
| **Omniclip** | Text styling, transforms, images, transitions and filters. General keyframes listed as future work. [README](https://github.com/omni-media/omniclip) |
| **Twick** | Captioning, text and media elements, keyframe animation through its visualizer. [Visualizer](https://github.com/ncounterspecialist/twick/tree/HEAD/packages/visualizer) |
| **WebAV** | Text-to-bitmap, images, sprites and [keyframe-based sprite animation](https://github.com/WebAV-Tech/WebAV/blob/HEAD/packages/av-cliper/src/sprite/base-sprite.ts). |
| **Velocut** | Titles, captions, transform keyframes, effects and declarative motion graphics. [README](https://github.com/open-ribbi/velocut) |
| **VisualFries** | Svelte motion blocks, transcript-driven captions, placement keys, transitions, punch-ins and inserts. [Motion documentation](https://github.com/ContentFries/visualfries/blob/HEAD/docs/MOTION.md) |
| **mpv** | Subtitle/OSD overlays and FFmpeg complex filters; animation through filter expressions or application control. [Commands](https://github.com/mpv-player/mpv/blob/master/DOCS/man/input.rst), [filters](https://github.com/mpv-player/mpv/blob/master/DOCS/man/options.rst) |
| **OTIO** | Can represent effects and transitions but does not define the execution of arbitrary visual effects. [Semantics](https://opentimelineio.readthedocs.io/en/latest/tutorials/otio-timeline-structure.html#rendering) |

## 7. Linux aarch64, NixOS and headless operation

### Native engines

| Engine | Linux ARM64 | nixpkgs | Display-free operation |
|---|---|---|---|
| FFmpeg | **Locally tested** | Yes | **Locally tested** |
| MLT | **Locally tested** | Yes | **Locally tested**, with Qt offscreen environment |
| GES | **Locally tested** | `gst_all_1.gst-editing-services` package family | **Locally tested**, explicit GStreamer plugin path |
| mpv | [Debian publishes ARM64 mpv and libmpv2 binaries](https://deb.debian.org/debian/pool/main/m/mpv/) | Yes | [`--vo=null` and libmpv software rendering](https://github.com/mpv-player/mpv/blob/master/DOCS/man/vo.rst); local execution not tested |
| OTIO | Installed AArch64 library | Yes | Data library; no display-dependent rendering required |

Local evidence:

- `uname -m` → `aarch64`.
- `ffmpeg -version` → `9.0.2`; installed `melt` → 7.42.0; installed `ges-launch-1.0` path → `gst-editing-services-1.28.9`.
- `readelf -h /nix/store/*-opentimelineio-0.18.1/lib/libopentimelineio.so` → `Machine: AArch64`.
- Native render tests unset `DISPLAY` and `WAYLAND_DISPLAY`. MLT also used `QT_QPA_PLATFORM=offscreen` and the Qt plugin path from the Kdenlive wrapper, as in report 07.
- GES required `GST_PLUGIN_PATH_1_0` covering the installed base/good/bad/ugly/libav/GES plugins. `gst-inspect-1.0 x264enc` → `x264 H.264 Encoder`; `avdec_h264` → `libav H.264 / AVC ... decoder`. OpenAL logged a PipeWire connection error but file rendering completed.
- Inspected `/nix/store/28gpircxj1kwq6cy2kvndn4c6085ah09-source/pkgs/`: `development/libraries/ffmpeg`, `development/libraries/gstreamer/ges/default.nix`, `by-name/ml/mlt`, `by-name/mp/mpv`, `by-name/mp/mpv-unwrapped`, `by-name/op/opentimelineio`.

### Browser and JavaScript engines

| Engine | ARM64 and headless evidence |
|---|---|
| Remotion | Explicit [Linux ARM64 Chrome Headless Shell support](https://www.remotion.dev/docs/chrome-headless-shell) and [ARM64 GNU compositor package](https://registry.npmjs.org/@remotion/compositor-linux-arm64-gnu). NixOS binary integration not tested. |
| Revideo | Node plus headless browser and FFmpeg. [Puppeteer supports Linux ARM64](https://pptr.dev/guides/system-requirements); whole stack on this NixOS host unverified. |
| Motion Canvas | Browser editor and Node FFmpeg bridge. Released bridge uses installer packages. [Package manifest](https://github.com/motion-canvas/motion-canvas/blob/v3.17.2/packages/ffmpeg/package.json). No verified out-of-box headless workflow here. |
| Mediabunny | Browser or [Node extension](https://github.com/Vanilagy/mediabunny/tree/HEAD/packages/server). Underlying [NodeAV](https://github.com/seydx/node-av) documents Linux ARM64 glibc and musl. Headless media processing supported; custom graphics runtime still needed. |
| Diffusion Core | Browser-first. A [v1 Puppeteer guide](https://docs.diffusion.studio/docs/version-1/rendering/server-side) exists, but current [README](https://github.com/diffusionstudio/core) explicitly advises against selecting it for server rendering. |
| Etro / Omniclip / WebAV | Browser APIs; no verified supported headless deployment for these libraries on this machine. WebAV names Chrome, Edge and Electron. [WebAV](https://github.com/WebAV-Tech/WebAV) |
| Twick | Server renderer uses Puppeteer and FFmpeg. Published Docker instructions specify **linux/amd64**, not ARM64. [Server](https://github.com/ncounterspecialist/twick/tree/HEAD/packages/render-server), [Dockerfile](https://github.com/ncounterspecialist/twick/blob/HEAD/packages/render-server/Dockerfile) |
| Velocut | Requires WebGPU and WebCodecs, Chrome/Edge and isolation headers. Browser-only SDK. [Requirements](https://github.com/open-ribbi/velocut/tree/HEAD/web/packages/render-sdk). Working local WebGPU adapter not verified. |
| VisualFries | [Requires Playwright, Chromium and FFmpeg; no GPU required](https://github.com/ContentFries/visualfries). [Playwright](https://playwright.dev/docs/intro) documents Linux ARM64 on Debian and Ubuntu; NixOS unverified. |

Nixpkgs search: `rg -i 'mediabunny|remotion\b|\btwick\b|\betro\b|diffusionstudio|omniclip|revideo|motion-canvas|\bwebav\b|velocut|visualfries' .../pkgs -g '*.nix'` found no corresponding standalone JavaScript-engine derivation in the inspected snapshot. The `remotion` match was a Haskell package. This is not a claim about all nixpkgs revisions.

### Actual Chromium capability check

`chromium --version` → `159.0.8154.58`; `firefox --version` → `162.0`.

From the local headless Chromium probes:

| API/configuration | Result |
|---|---|
| MSE H.264 `avc1.64001f` + AAC `mp4a.40.2` | Supported |
| WebCodecs H.264 decode | Supported |
| WebCodecs H.264 encode, 720p24, `prefer-software` | Supported |
| WebCodecs AAC-LC encode, stereo 48 kHz, 160 kbps | **Unsupported** |

`node pre_split.cjs` → `codecs [ true, true, true, false ]` for secure context, video decoder, video encoder and audio encoder respectively. [WebCodecs capability APIs](https://www.w3.org/TR/webcodecs/).

This distinguishes **AAC playback** from **AAC encoding**. Mediabunny provides an [FFmpeg/WASM AAC encoder extension](https://github.com/Vanilagy/mediabunny/tree/HEAD/packages/aac-encoder) and [native JavaScript PCM support](https://mediabunny.dev/guide/supported-formats-and-codecs). Library-specific adoption of these alternatives varies.

## 8. Prior art: browser podcast and transcript editors

| Project | Preview | Final render | Same implementation? |
|---|---|---|---|
| **[Darkroom](https://github.com/chaotictoejam/darkroom)** — Apache-2.0, local multicamera podcast editor | FFmpeg-generated proxy played by browser video/audio elements. Versioned preview filenames avoid rewriting the playing file. Speech proxy cached separately from music. | Native FFmpeg. | **Substantially shared.** Preview and ordinary full edit call `_build_concat_filter`; preview scales down, skips normalization and has separate music handling. Some layout-specific render paths differ. [Renderer](https://github.com/chaotictoejam/darkroom/blob/HEAD/backend/darkroom/services/renderer.py), [player](https://github.com/chaotictoejam/darkroom/blob/HEAD/frontend/src/components/VideoPreview/VideoPreview.tsx) |
| **[MakeMyClip Editor](https://github.com/MakeMyClip/editor)** — MIT, transcript, retake and silence editing | Browser monitor requests a composited frame at the playhead, aborting stale requests. | Native FFmpeg export compiler. | **Yes for composited stills.** The server explicitly uses the real export compiler for `/api/timeline/frame`. Not evidence of continuous composited playback. [Viewer](https://github.com/MakeMyClip/editor/blob/HEAD/src/ui/web/src/components/Viewer.tsx), [server](https://github.com/MakeMyClip/editor/blob/HEAD/src/ui/server.ts) |
| **[NyxMix](https://github.com/Open-Cosmic-Software/nyxmix)** — MIT, multitrack podcast audio and transcript editing | Web Audio `AudioContext`. | Server-side `OfflineAudioContext` using `node-web-audio-api`. | **Yes.** `public/js/engine/graph.js` builds both graphs; custom DSP runs through AudioWorklet in both. [Architecture](https://github.com/Open-Cosmic-Software/nyxmix), [graph](https://github.com/Open-Cosmic-Software/nyxmix/blob/HEAD/public/js/engine/graph.js) |
| **[Rescript MIT fork](https://github.com/codeaashu/Rescript)** — transcript video editor | HTML video, current-time monitoring and seeks over deleted ranges. | Browser ffmpeg.wasm trim/concat and re-encode. | **No.** [Preview code](https://github.com/codeaashu/Rescript/blob/HEAD/components/VideoPreview.tsx), [licence](https://github.com/codeaashu/Rescript/blob/HEAD/LICENSE). The current [original repository](https://github.com/wassgha/rescript#license) switched to PolyForm Noncommercial. |
| **[Prune](https://github.com/SloPOS/Prune)** — MIT, self-hosted transcript editor | HTML media elements and `onTimeUpdate`-driven skipping of deleted sections. | FFmpeg server-side rendering. | **No.** [Browser source](https://github.com/SloPOS/Prune/blob/HEAD/apps/editor-web/src/App.tsx), [project](https://github.com/SloPOS/Prune) |
| **[VisualFries](https://github.com/ContentFries/visualfries)** — MIT, transcript-defined program engine | Browser program player, proxies, audio-clock-driven scene rendering. | Headless Chromium plus FFmpeg. | **Shared scene model and mix, not identical renderer.** Preview explicitly substitutes some effects. [Live-preview contract](https://github.com/ContentFries/visualfries/blob/HEAD/docs/MOTION.md#live-preview) |

**Assessment:** Darkroom and MakeMyClip provide the closest precedents for native FFmpeg behind a browser editor. VisualFries provides the most relevant precedent for a purpose-built, transcript-addressed program compiled into cached render units. NyxMix demonstrates the value of sharing the actual audio graph, rather than merely sharing edit metadata.

## 9. Serving a preview from a server-side render

### Jellyfin: continuous transcoding, not one encoder per segment

[Jellyfin's DynamicHlsController](https://github.com/jellyfin/jellyfin/blob/master/Jellyfin.Api/Controllers/DynamicHlsController.cs) provides a concrete implementation:

1. Look for an existing segment and active transcode job.
2. Continue the job for nearby requests.
3. Restart when the requested segment is behind the encoder position, too far ahead, or there is no suitable job.
4. Use FFmpeg's HLS muxer with `-copyts -avoid_negative_ts disabled`, segment duration, starting segment number and segment filename pattern.
5. For fMP4 video output, use `movflags=+frag_discont+skip_sidx`. The source comments explicitly associate these with retaining initial audio delay in `tfdt` and avoiding timestamp rewriting around open GOPs.

[EncodingHelper.GetHlsVideoKeyFrameArguments](https://github.com/jellyfin/jellyfin/blob/master/MediaBrowser.Controller/MediaEncoding/EncodingHelper.cs) calculates forced keyframe times and GOP bounds based on segment duration and frame rate, with encoder-specific choices.

The HLS specification requires continuation of timestamps and continuity counters except at explicitly signalled discontinuities. H.264 segments should contain an IDR. [RFC 8216 §3](https://www.rfc-editor.org/rfc/rfc8216#section-3).

[FFmpeg's HLS documentation](https://ffmpeg.org/ffmpeg-formats.html#hls-2) recommends closed GOPs and a GOP size matching the segment duration. `hls_time` is a target: the muxer cuts at the next keyframe after the requested time.

### Other implementations

- **[hls.js MP4 remuxer](https://github.com/video-dev/hls.js/blob/master/src/remux/mp4-remuxer.ts)** tracks expected next audio/video timestamps, checks inter-fragment holes and overlaps, and can inject silent AAC frames when samples are missing.
- **[Shaka Player](https://github.com/shaka-project/shaka-player/blob/main/lib/media/media_source_engine.js)** serializes SourceBuffer operations, sets timestamps and append windows, and contains a platform-specific correction for rounding that could discard the first video frame and everything up to the next keyframe. Its [streaming engine](https://github.com/shaka-project/shaka-player/blob/main/lib/media/streaming_engine.js) defines 100 ms append-window margins.
- **[VisualFries](https://github.com/ContentFries/visualfries/blob/HEAD/src/lib/motion/program-render.ts)** separately mixes sound and concatenates cached video chunks, specifying duration as frame count divided by fps rather than trusting millisecond-rounded MP4 durations. Its [chunker](https://github.com/ContentFries/visualfries/blob/HEAD/src/lib/motion/chunks.ts) defaults to 15 seconds and adjusts boundaries toward shot starts.

The first two are playback continuity implementations. VisualFries is an offline assembly precedent.

### What MSE actually guarantees

Primary references: [W3C Media Source Extensions](https://www.w3.org/TR/media-source-2/), [coded-frame processing](https://www.w3.org/TR/media-source-2/#sourcebuffer-coded-frame-processing), [ISO BMFF byte-stream format](https://www.w3.org/TR/mse-byte-stream-format-isobmff/).

| Property | Specification behavior |
|---|---|
| [`timestampOffset`](https://www.w3.org/TR/media-source-2/#dom-sourcebuffer-timestampoffset) | Initially zero. Added to **both PTS and DTS** of subsequently appended coded frames. It does not change decoded content or remove encoder padding. |
| [`appendWindowStart`](https://www.w3.org/TR/media-source-2/#dom-sourcebuffer-appendwindowstart) | Initially presentation start. A frame with PTS before the window is dropped. Start must be nonnegative and strictly less than end. |
| [`appendWindowEnd`](https://www.w3.org/TR/media-source-2/#dom-sourcebuffer-appendwindowend) | Initially positive infinity. A frame whose **end timestamp** exceeds the window end is dropped. End must exceed start. |
| `mode="segments"` | Embedded media timestamps determine placement; segments can be appended out of order. |
| `mode="sequence"` | Appends are placed sequentially, with offset adjustment when necessary. This does not establish that the encoded samples correspond exactly to the desired cut. |

Additional constraints:

- The browser sets the **need random access point** flag when dropping frames outside the append window. Subsequent dependent frames can be discarded until a random access point appears.
- Implementations **may** implement partial-frame splicing for gapless audio; the specification explicitly does not require it.
- Changing the window or offset while `SourceBuffer.updating` is true throws. `timestampOffset` has additional parser-state restrictions.
- [Coded-frame removal](https://www.w3.org/TR/media-source-2/#sourcebuffer-coded-frame-removal) can remove dependent frames through the next random access point.
- ISO BMFF initialization segments carry `ftyp` and `moov`; media segments carry `moof` and `mdat`, with track-fragment decode times and appropriate fragment-relative addressing.

**Assessment:** An append window is a coded-frame acceptance filter, not an arbitrary sample-accurate trimming operation. Do not make it responsible for removing arbitrary AAC priming or cutting through an H.264 GOP.

### The two-second AAC problem, measured

At 24 fps and 48 kHz:

- One video frame = 2,000 audio samples.
- Two seconds = 48 video frames = 96,000 audio samples.
- FFmpeg's [AAC encoder](https://github.com/FFmpeg/FFmpeg/blob/master/libavcodec/aacenc.c) sets `frame_size = 1024` and `initial_padding = 1024`.
- 96,000 / 1,024 = **93.75 AAC frames**.

A duration integral in both 24 fps video frames and 1,024-sample AAC frames first occurs at **64 video frames = 128,000 samples = 125 AAC frames**, or 2⅔ seconds. This arithmetic does not eliminate per-encoder priming.

Local packet evidence:

| Test | Result |
|---|---|
| Two separately encoded two-second AAC/fMP4 files, default B-frames | Each video starts at 83.333 ms and lasts 2.000 s; audio starts at zero and lasts 2.083333 s, 95 packets. |
| Continuous HLS, segment 598 | 94 AAC packets |
| Continuous HLS, segment 599 | 93 AAC packets |
| Continuous HLS, segment 600 | 94 AAC packets |
| Independently re-encoded replacement for segment 599 | **95 AAC packets**, last packet at 2.005333 s with 16 ms duration |

Commands: `ffprobe -count_packets -show_entries stream=codec_name,start_time,duration,nb_read_packets 1733.mp4`; `ffprobe -select_streams a -show_entries packet=pts_time,duration_time -of csv=p=0 'concat:init.mp4|prv0599.m4s'` and equivalent adjacent and replacement files.

A single continuous encoder naturally distributes the nonintegral packet counts across segment boundaries. Restarting it independently does not.

### Forty-minute Chromium MSE test

`node vod.cjs 1200` appended the FFmpeg HLS initialization segment and all 1,200 media segments, evicting older data periodically. The source buffer was bounded, not a 40-minute in-memory download.

| Check | Result |
|---|---|
| Playlist `grep -c EXTINF prog.m3u8` | 1,200 |
| FFprobe packet scan | 57,600 video packets, 112,501 audio packets |
| Video key packets | 1,200 |
| Noncontiguous DTS transitions | 0 on both streams |
| Appends resulting in multiple buffered ranges | 0 |
| Playback around 22 s, 1,202 s and 2,398 s | 49, 49 and 50 video frame callbacks |
| Waiting events during sampled playback | 0 |
| Callback frame skips in sampled playback | 0 |
| Browser-reported dropped frames | 0 |

The final buffered end was `2400.021320`, not exactly 2,400. The full stream has a codec/timestamp offset that needs accounting for in the editor's frame clock.

This verifies append continuity and sampled presentation, **not** a complete uninterrupted 40-minute watch or sample-exact audio following arbitrary edit replacements.

## 10. Assessment

### Which engine satisfies all three requirements?

**Assessment based on this run.** ✓ = demonstrated or directly supported; △ = feasible but not established for the workload; ✗ = missing or contradicted by a measurement.

| Candidate | (a) Browser, 40 min, edit <1 s | (b) Software export ≥5× | (c) One look implementation | Missing evidence or blocker |
|---|---|---|---|---|
| **FFmpeg** | **✓ at idle**, △ under load | **✓ 11.6×** | **✓** | Sample-exact edited audio continuity; screen-share proxy performance; loaded latency guarantee |
| MLT | ✗ tested process path | △ | ✓ | 1.54–1.83 s per cold chunk; 3.7× PCM test. Persistent bindings untested |
| GES | △ | ✓ short test | ✓ | 951 ms encoding alone; extra frame; browser bridge and full episode untested |
| Remotion | △ | △ | ✓ composition | No matching export benchmark or browser cut-latency test |
| Revideo | △ | △ | ✓ scene | Playing media synchronization and volume-export differences |
| Motion Canvas | △ | △ | ✓ scene | Realtime media synchronization, stable-release audio limitations, headless integration |
| Mediabunny | △ | △ | △ | Must build the compositor, scheduler, mixer and render loop |
| Diffusion Core | △ | △ | ✓ composition | Server path discouraged, watermark terms, no speed evidence |
| Etro | △ | **✗** | ✓ | Realtime-only recording |
| Omniclip | △ | △ | ✓ compositor | Incomplete audio/keyframe tools; no matching benchmark |
| Twick | △ | △ | ✓ visualizer | Upstream warns against long browser exports; ARM64 server integration |
| WebAV | △ | △ | ✓ scene conversion | Browser codec availability and unmeasured actual export speed |
| Velocut | △ | △ | ✓ frame graph | WebGPU dependency, approximate preview, AAC encoding unavailable in tested Chromium |
| VisualFries | △ | △ | △ | Excellent shared scene model, but preview deliberately approximates some rendering; export speed unverified |
| mpv | △ with bridge | ✗ as scoped | ✗ as scoped | Another export engine required |
| OTIO | ✗ | ✗ | ✗ | Interchange only |

### Recommended architecture

**Assessment: build the editor around a show-specific render plan, not around an existing editor's project format.**

```text
Editorial decisions
        │
        ▼
Derived timeline
  integer output frames
  independent audio sample ranges
  source-time mappings
  layout and animation parameters
        │
        ▼
One FFmpeg graph compiler
        │
        ├── Current-frame still ──► browser immediate feedback
        │
        ├── Preview video intervals ──► fMP4 ──► MSE video buffer
        │
        ├── Continuous preview mix ──► AAC ──► MSE audio buffer
        │
        └── Full-quality output ──► H.264 + PCM MOV
```

1. **Make time explicit.** Use integer output frames and 48 kHz audio samples. Represent edits as half-open ranges. At this show's rate, every frame corresponds to exactly 2,000 audio samples.

2. **Compile a range, not a special preview representation.** The compiler accepts the full timeline and an output interval. Animation curves, crop geometry, overlays and audio envelopes use the same timeline coordinates whether rendering a still, a segment or the whole show.

3. **Separate audio cache invalidation from picture invalidation.** A camera switch, crop adjustment or caption correction should not restart the audio encoder. The local split-buffer test establishes that this is workable for picture-only changes.

4. **Use continuous encoding for playback runs.** Start near the playhead and write successive independently decodable video segments. Cancel obsolete jobs on edits and seek jumps. Reuse unchanged rendered intervals. This follows the useful part of Jellyfin's design without adopting its entire streaming-server architecture.

5. **Treat paused feedback separately from playable-buffer readiness.** The measured JPEG path remained below 630 ms even during a competing export. It uses the same visual graph, not a second browser compositor.

6. **Prioritize interactive work over exports.** The loaded replacement measurements show that CPU competition is enough to breach one second. A production scheduler should reserve resources for preview, or suspend background rendering during active edits.

7. **Generate short-GOP proxies selectively.** Start with screen shares: [report 08](file:///home/jshlyd/tech/yarpod/docs/research/08-preview-chunk-latency.md) measured 1.30–1.52 s for four seconds of the raw three-source composition. The camera path already works without proxies. VisualFries' 12-frame proxy interval is a useful precedent, not a measured optimum for this machine.

8. **Keep OTIO and Kdenlive optional.** Generate interchange or editable projects when useful; neither needs to dictate the decision model or participate in normal preview.

### What to test before committing to the architecture

**Assessment: the remaining decisive experiment is audio-edit correctness, not another two-camera speed comparison.**

- Render a reference continuous PCM mix containing predictable sample markers, overlapping speech, a music bed and L-cuts.
- Perform cuts and duration-changing edits near AAC boundaries, including repeated replacements and seeks.
- Compare decoded preview audio to the intended reference around every join; measure missing or repeated samples and audiovisual offset.
- Run a complete 40-minute watch with edits during playback, bounded cache usage, cancellation and realistic concurrent load.
- Exercise a real screen-share layout and animated punch-in using the same compiler.

The evidence supports choosing FFmpeg now. It does not support promising perfectly continuous audio after arbitrary segment replacement without that additional verification.

## Not verified

- **No complete uninterrupted 40-minute browser watch.** All 1,200 MSE segments were appended; playback was sampled at three positions.
- **No strict subsecond guarantee.** The measured idle picture replacements passed; some loaded replacements did not. The test excluded the eventual application's HTTP transport and UI processing.
- **No sample-accurate audio proof after edits.** A continuous encode had contiguous timestamps; independently restarted AAC had different packet boundaries.
- **No full production episode benchmark** combining transcript cuts, actual screen shares, inserted clips, music, animated graphics and final loudness processing. The measured 40-minute changing-layout workload used real camera and WAV sources with regular synthetic layout decisions.
- **GES extra-frame cause and correction** not established. The corrected encoder profile reproduced it.
- Firefox playback, browser WebGPU availability, persistent MLT bindings and complete NixOS deployments of the JavaScript renderers were not tested.
- Primary-source quantitative speed claims matching this machine and workload were not found for the browser engines. Their absence is not evidence that they cannot reach 5×.
- The GStreamer GitLab issue pages returned HTTP 404 in this run. GitHub's unauthenticated API quota was exhausted during the mpv issue search. Project documentation and source remained available.
- Diffusion Studio's watermark/licence interaction and Omniclip's inconsistent licence declarations remain unresolved. No legal interpretation of those discrepancies was established.
