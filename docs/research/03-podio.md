## Summary

- **Podio is Python 3.12 only**, version 0.8.0, packaged with Hatchling. Its Python modules are importable independently of the CLI; WhisperX loads lazily. `Transcriber` is explicitly a public interface, but a broader API stability guarantee is **UNVERIFIED**. (`pyproject.toml:1-26,49-58`; `src/podio/__init__.py:3`; `src/podio/transcribe.py:1-5,96-132`)
- **Pass only `josh.mp4` to prep.** Podio automatically takes audio from adjacent `josh.wav`, copies the MP4 picture and writes `josh_prepped.mov`. The inputs must already start together. (`docs/guide.md:86-113`)
- **Transcripts are discarded by default.** `podio prep josh.mp4 ian.mp4 --keep-temp kept` retains each speaker’s transcript, censor manifest, intermediate WAVs and analysis sidecar separately. (`src/podio/prep.py:133-168`)
- **Timestamps are not directly on the prepped video's timeline.** Detection reads the cleaned WAV before muxing. Josh’s shipped rigs delay audio by four video frames; Ian’s default to zero. (`src/podio/prep.py:142-190`; `src/podio/data/rigs/josh.toml:5-8`; `src/podio/config.py:152-157`)
- **Transcripts contain timed words, not speech segments.** Local WhisperX performs forced alignment; JSON contains floating-point seconds and confidence, but no speaker labels, segment boundaries or character timings. Actual boundary accuracy for editing is **UNVERIFIED**. (`src/podio/transcribe.py:107-185`; `src/podio/manifest.py:82-111`)
- **Prep and master both target −16 LUFS integrated, ≤−1 dBTP.** The NLE receives copied picture and 48 kHz 24-bit PCM; its export should be H.264/PCM MOV. Master copies picture and writes 192 kbps AAC MP4. (`docs/guide.md:78-96,578-614`)
- **No episode assembly operation.** Prep processes independent files, not synchronized groups or concatenated parts. Synchronization and cutting belong to the NLE. (`CONTEXT.md:3-6`; `src/podio/prep.py:1-8,58-106`)
- **The dependency stack is substantial:** approximately 1.1 GB installed plus approximately 500 MB of default model downloads. The supplied Linux environment uses CPU-only torch. (`README.md:149-159`)

Paths below are relative to `/home/jshlyd/tech/podio/`; bare Python filenames denote `src/podio/`. Installed `podio --help` and every command’s `--help` ran offline. No media processing, model loading or test execution performed.

## 1. CLI and artifacts

Global `-h`/`--help` displays help; `--version` displays the version. The installed `podio --help` reports `usage: podio [-h] [--version] COMMAND ...`. Parser: `cli.py:329-355`.

**Shared options**

| Commands | Options and defaults |
|---|---|
| `prep`, `debug clean` | `--rigs DIR` packaged rigs directory; `--rig NAME` override every file’s rig; `--rnnoise-models DIR` `.rnnn` location, default `$RNNOISE_MODELS`. |
| `prep`, `censor`, `debug detect` | `--wordlist PATH` censor rules; `--model base.en` ASR model; `--asr-device cpu` processor, also accepts `cuda`; `--language en`; `--min-confidence 0` minimum detection confidence; `--inset 0.03` seconds removed per eligible span edge. |

Evidence: `cli.py:357-392`; `docs/guide.md:635-664`.

**Commands**

| Command | Behavior, output and additional flags |
|---|---|
| `prep FILE...` | Clean, level, detect, bleep, mux. Beside input: `NAME_prepped.mov` for video, `NAME_prepped.wav` for WAV. `--no-bleep` skips transcription and censoring; `-j/--jobs N` positive concurrency, default all files; `--keep-temp DIR` retains intermediates. `cli.py:394-429` |
| `master FILE` | Master export to adjacent `NAME_mastered.mp4`; `--out PATH` replaces destination; `--no-compress` skips bus compression. `cli.py:431-455`; `master.py:39-41` |
| `censor FILE` | Detect and bleep directly; no rig, cleaning, leveling or delay. Adjacent `NAME_censored.mov` with picture, otherwise `NAME_censored.wav`; `--out PATH`, `--freq 1000` Hz. Lists spans; detection files temporary. `cli.py:91-119,457-487` |
| `init [FILE...]` | Write commented `audio.toml` beside takes; defaults to current-directory discovery, one file per stem, preferring video. `--rigs DIR`, `--force` overwrite. `cli.py:122-140,489-510`; `config.py:185-203` |
| `devices` | List numbered capture devices and names; no recording. `cli.py:142-160,512-522` |
| `bumper [OUT]` | Record raw microphone audio to `bumper.wav` by default; `--device NUMBER_OR_NAME`, `--force`. `cli.py:524-551` |
| `debug clean FILE...` | Clean and level to adjacent `NAME_cleaned.wav`; `--dry-run` prints floor and resolved chain without writing. `cli.py:200-216,561-580` |
| `debug detect AUDIO` | Transcribe and match without rendering. `--out PATH` defaults to `manifest.json`; sibling transcript uses output stem minus terminal `_manifest`, plus `_transcript.json`. Default therefore `manifest_transcript.json`. `cli.py:218-246,582-613` |
| `debug bleep AUDIO MANIFEST` | Render existing spans without ASR. `--out censored.wav`, `--freq 1000` Hz. `cli.py:615-646` |
| `debug mux VIDEO AUDIO` | Replace audio, copy picture; adjacent `VIDEO_muxed.mov`. `--out PATH`, `--audio-delay-frames N` default zero; does not read rig. `cli.py:255-271,648-676` |
| `debug normalize AUDIO` | Decode listening/reference mono 16 kHz WAV; `--out normalized.wav`. Not required by prep. `cli.py:678-696` |

Bare output filenames resolve in the working directory. `capture`, `levels`, `adjust` and `deliver` are modules, not commands. (`cli.py:278-316,329-696`)

### Riverside pair

For `josh.mp4` alongside `josh.wav`, `podio prep josh.mp4 --keep-temp kept` produces:

```text
josh_prepped.mov
kept/josh/
  josh_chain.wav
  josh_cleaned.wav
  josh_censored.wav
  josh_manifest.json
  josh_transcript.json
  audio_analysis.toml
```

The chain WAV is float32; the cleaned and censored WAVs are 24-bit PCM. The MOV comment records `podio VERSION: N span(s) bleeped` or `not bleeped`. (`config.py:159-174`; `clean.py:36-53`; `prep.py:142-190`; `censor.py:30-70`; `ffmpeg.py:167-182,250-258,351-372`)

`--keep-temp` rejects duplicate stems, including explicitly supplying both members of this pair. Without it, intermediates are temporary. (`prep.py:98-106,133-140`)

## 2. Transcript and censor manifest

**Engine.** WhisperX: Whisper recognition with voice activity detection, then wav2vec2 forced alignment, requesting character alignments. Defaults `base.en`, English, CPU, INT8, eight threads. WhisperX decodes the supplied file through ffmpeg to mono 16 kHz. `large-v3` is documented as slower, more accurate. No transcription API is involved. (`transcribe.py:22-26,107-157`; `docs/guide.md:649-659`; `pyproject.toml:8-13`)

**Transcript JSON schema v1:**

- `version`, `audio_path`, UTC ISO `generated_at`, `text` (words joined with spaces), `words[]`.
- Each word: original `text`, floating-point `start` and `end` in seconds, `confidence`.
- Exact test record: `{"text": "hi", "start": 0.0, "end": 0.2, "confidence": 1.0}`.

(`manifest.py:10-35,82-111`; `tests/test_transcribe.py:96-99`)

Aligned segments are flattened. Untimed words are dropped; absent scores become `1.0`. Character timings exist in memory, but serialization intentionally omits them. No diarization, speaker field, segment ID, or merged episode transcript is emitted. (`transcribe.py:160-203`; `manifest.py:95-111`; `tests/test_transcribe.py:84-99`)

**Time base and precision.** Seconds refer to the audio passed to detection: during prep, `NAME_cleaned.wav`; during standalone detection, the specified input. Podio converts alignment timestamps to floats without explicit rounding. No measured ASR error distribution or guaranteed timestamp resolution was found. Adapter tests use fabricated alignments; prep tests substitute transcribers. **UNVERIFIED:** frame-accurate speech boundaries, recognition completeness, and suitability for automatic cuts. (`censor.py:42-65`; `prep.py:145-166`; `transcribe.py:170-185`; `tests/test_transcribe.py:40-99`; `tests/test_prep.py:69-93`; `README.md:215-219`)

**Censorship is separate.** The transcript retains uncensored words. Manifest v1 contains `version`, `audio_path`, `generated_at`, `spans[]`; each span has `start`, `end`, `term`, `source_text`, `confidence`, `start_inside_word`, `end_inside_word`. Edited manifests require finite start/end with end greater than start. (`manifest.py:39-78`; `bleep.py:184-213`)

Matching uses minimum confidence across phrase words. Confidence filtering affects spans, not transcript words. `adjust` shrinks outer edges by 30 ms, preserves internal stem edges, drops collapsed spans and merges touching/overlapping spans. Missing usable stem alignment falls back to whole-word censorship. (`detect.py:33-52`; `adjust.py:16-60`; `wordlist.py:159-215`)

## 3. Audio, timing and duration

**Clean:** first audio stream, resampled to 48 kHz. Noise floor is the 10th percentile of one-second RMS windows above −100 dB. The enabled rig chain renders once into float PCM, metered with `ebur128`. (`ffmpeg.py:26-39,61-64,101-120,146-182`)

Shipped chain order and settings:

| Stage | Function and shipped configuration |
|---|---|
| `highpass` | Remove rumble, 80 Hz. |
| `afftdn` | Steady-noise subtraction; off, measured floor clamped −80…−20 dB, 12 dB reduction, tracking on. |
| `rnnoise` | Neural denoising; off, model `lq`. |
| `gate` | Attenuate gaps; off, `floor+12`, −40 dB range, 6:1, 5/250 ms attack/release. |
| `eq` | Parametric frequency bands; off, empty bands. |
| `compressor` | Dynamic range reduction; −18 dB, 3:1, 5/60 ms. |
| `deesser` | Reduce sibilance; intensity 0.4, frequency 0.5, maximum reduction 0.5. |

(`data/rigs/ian.toml:8-52`; `data/rigs/josh.toml:10-50`; `stages.py:58-170`; `docs/guide.md:241-361`)

**Levels/deliver:** constant gain, not `loudnorm`; 4× oversampled limiter at −1.5 dB, latency compensation enabled, back to 48 kHz. Correct gain and rerender until within 0.2 LU of −16, maximum four renders. Unsettled renders and final results outside ±1 LU or above −1 dBTP generate warnings, not rejection. (`levels.py:14-28,92-104`; `deliver.py:17-55`; `ffmpeg.py:351-372`; `docs/adr/0006-podio-masters-the-nle-export.md:53-55`)

**Bleep:** replace samples with a 1 kHz sine, −19 dBFS RMS, approximately −16 dBFS peak, 5 ms crossfades. Boundaries round to sample frames; channels and sample count are preserved by the splice. (`bleep.py:20-40,54-109`; `tests/test_bleep.py:100-140`)

**Mux:** `audio_delay_frames / video_fps` determines seconds, using ffmpeg’s reported decimal frame rate. Positive inserts leading silence; negative trims the head and resets timestamps. WAV output ignores delay. Prep, debug mux and master use `apad` plus `-shortest` with picture: short audio gains trailing silence; excess audio ends with picture. Standalone censor/debug bleep video mux uses `-shortest` without padding. (`prep.py:113-130,170-190`; `ffmpeg.py:130-139,260-272,374-449`)

Thus the configured mapping from cleaned-audio time to prepped-video time is `t + audio_delay_frames/fps`, subject to trimming at picture boundaries. Sample-exact timing through all optional filters is **UNVERIFIED**. Tests specify preservation of all 60 picture frames with a four-second video and two-second WAV. (`tests/test_prep.py:329-350`)

MOV/MKV use `pcm_s24le`; other video destinations select AAC. Picture is stream-copied. (`ffmpeg.py:335-341,402-414`)

## 4. Capture and bumper

`capture.py` discovers OpenAL first; Linux additionally tries PulseAudio then ALSA. Numeric device IDs are transient zero-based listing positions; nonnumeric names pass directly to ffmpeg. Default is the system microphone. OpenAL requests 16-bit mono input; output is mono 48 kHz `pcm_s24le`. (`capture.py:66-82,126-157,191-234,236-264`)

`podio bumper transition.wav --device "RØDE PodMic USB"` records directly until `q`. No chain or loudness processing. Existing files require `--force`. Separate `podio prep transition.wav --rig josh --no-bleep` produces `transition_prepped.wav`. (`cli.py:162-198`; `docs/guide.md:546-576`)

## 5. Master

Expected export: one mixed video, preferably MOV, H.264 picture, 48 kHz `pcm_s24le`. AAC exports are accepted but incur another lossy encode. Audio-only exports are also tested. (`docs/guide.md:578-607`; `tests/test_master.py:166-178`)

Measure mix → constant gain to −16 LUFS → fixed bus compressor (2:1 above −18 dB, 20/250 ms) → delivery loop → copied picture and 192 kbps AAC → remeasure encoded output. Temporary files `bus.wav`, `mastered.wav`; default publication file `episode_mastered.mp4`. (`master.py:22-72`; `ffmpeg.py:54,402-414`)

## 6. Configuration

- Packaged `src/podio/data/rigs/{ian,ian_dji,josh,josh_dji}.toml`: optional integer `audio_delay_frames` (default zero) and ordered `[[stage]]` tables with `name`, `enabled`, parameters. Both Josh rigs specify four frames. (`cli.py:27-32`; `config.py:92-101,152-157`; `data/rigs/josh.toml:8`; `data/rigs/josh_dji.toml:8`; `tests/test_init.py:57-63`)
- Optional adjacent `audio.toml`: `[takes.NAME]` sets `rig` and delay; `[takes.NAME.STAGE]` patches existing stages without reordering. Rig priority: CLI → take setting → filename stem. Wordlist priority: CLI → `[takes.NAME.censor] wordlist` → `[censor] wordlist` → packaged default. Config-relative paths; unknown keys rejected. (`config.py:48-75,111-182`; `prep.py:80-96`)
- `data/wordlist.toml`: required `terms` = `cunt`, `cocksucker`, `asshole`, `assholes`; optional `stems` = `fuck`, `shit`; optional `allowlist` = `class`, `assassin`, `cockpit`, `shiitake`, `shitake`, `mishit`, `mishits`. Lowercase and strip surrounding punctuation. Priority: allowlist → longest phrase → stem → whole term. (`data/wordlist.toml:1-28`; `wordlist.py:53-155`; `text.py:7-20`)
- `audio_analysis.toml` records source/output, resolved chain, floor, measurements, gain, settlement, delay frames and delivered levels; never read back. (`clean.py:55-80`)

## 7. Library, dependencies and license

`podio.cli:main` owns argparse. Python entry points include `prep.plan`, `prep.prep_one`, `prep.run`, `clean.process`, `master.master`, and injectable `detect.transcribe_and_detect(...) → (Transcript, Manifest)`. Normalization, matching, adjustment, level arithmetic and `bleep_pcm` are pure; ffmpeg subprocess handling is centralized. Prep itself constructs `WhisperXTranscriber`. (`README.md:161-172`; `prep.py:58-69,142-166,202-221`; `detect.py:33-52`)

Runtime: Python `==3.12.*`, Pydantic ≥2, WhisperX ≥3.8.6, torch, torchaudio, torchvision and external ffmpeg. Nix wraps `ffmpeg-full` through `PODIO_FFMPEG`; missing configured executable falls back to PATH with warning. WhisperX temporarily modifies process `PATH`. (`pyproject.toml:5-20`; `flake.nix:78-103`; `ffmpeg.py:67-95`; `transcribe.py:76-94`)

Repository license statement: LGPL-3.0-or-later permits a different program using podio to retain a different license. Distributed podio modifications require corresponding source under that license; preserve copyright and both license files. (`README.md:220-243`)

## 8. Performance and multipart recordings

**UNVERIFIED:** wall time per audio hour; no benchmark found. ASR emits elapsed-time heartbeats every 15 seconds. Prep uses spawned worker processes when parallel; each job constructs its own transcriber. Supported lock platforms: Apple Silicon macOS, aarch64/x86_64 Linux. PCM costs 518 MB/channel-hour; master temporary storage approximately 2.4 GB/stereo-hour. (`transcribe.py:30-50,129-157`; `prep.py:154-160,202-221`; `docs/adr/0004-uv-lock-is-the-dependency-source.md:9-12`; `docs/adr/0006-podio-masters-the-nle-export.md:29-30,53-55`)

Restarted recordings can be separate uniquely named takes with per-take rig assignments. No grouping, concatenation, common time origin or automatic cross-speaker synchronization is represented in prep’s job model. (`config.py:38-45,111-152`; `prep.py:38-106`; `docs/guide.md:111-113`)

## 9. Vocabulary

All definitions from `CONTEXT.md`, lines indicated.

| Term | Meaning | Lines |
|---|---|---|
| Episode | One published show comprising simultaneous takes. | 10–13 |
| Take | One speaker’s single-file recording. | 14–19 |
| Bumper | Separately recorded intro, outro or transition. | 20–27 |
| Capture Device | Named microphone as addressed by ffmpeg. | 28–34 |
| Rig | Persistent speaker-specific recording setup. | 35–41 |
| Audio Delay | Signed picture-frame displacement of audio. | 42–47 |
| Conditions | Recording circumstances varying per take. | 48–53 |
| Prep | Complete per-file preparation pass. | 54–60 |
| Cleaned Take | Leveled, uncensored intermediate. | 61–65 |
| Censored Take | Intermediate with tone replacing spans. | 66–73 |
| Prepped Take | Media ready for the NLE timeline. | 74–80 |
| Export | Completed NLE mix and picture. | 81–86 |
| Master | Publishing pass and resulting file. | 87–92 |
| Bus Compressor | Fixed compressor over the complete mix. | 93–98 |
| Stage | Configurable audio transformation. | 99–105 |
| Chain | Ordered enabled stages. | 106–109 |
| Delivery Loudness | −16 LUFS integrated, under −1 dBTP. | 110–115 |
| Working Rate | Fixed 48 kHz. | 116–122 |
| Noise Floor | Low-percentile quiet-window level. | 123–128 |
| Auto Value | Parameter relative to a measurement. | 129–134 |
| Wordlist | Censor terms, stems and exceptions. | 135–141 |
| Stem | Matched letters within a word. | 142–149 |
| Span | Timed region selected for censorship. | 150–157 |
| Manifest | Editable per-take censor spans. | 158–163 |
| Transcript | Heard words, timings and confidence. | 164–169 |
| Tone Level | Fixed −19 dBFS RMS. | 170–175 |
| Analysis Sidecar | Per-run measurements and resolved settings. | 176–179 |

## 10. Engineering conventions

- `uv.lock` shared by uv ≥0.11 and uv2nix. Editable Nix development environment, Hatchling package. (`pyproject.toml:28-31,49-58`; `flake.nix:142-170`)
- Ruff lint only, explicitly no formatter. Rules `E4 E7 E9 F I UP B ISC PLW FURB`, Python 3.12 target. Pytest with `src` on Python path. (`pyproject.toml:60-74`)
- Seeded randomized property tests: 300 span-adjustment cases and 60 chunk-versus-whole splice cases. (`tests/test_adjust.py:50-74`; `tests/test_bleep.py:112-140`)
- `just` lists tasks; `just test` runs `uv run pytest -q`; `just lint` runs `ruff check src tests`; `just install` installs the Nix profile; `just censor AUDIO [OUT] [MODEL]` demonstrates censorship. (`justfile:8-39`)
- `nix flake check`: pytest against packaged ffmpeg, Ruff, installed version and ffmpeg-wrapper checks. Media tests skip without ffmpeg. No type checker, coverage threshold, mutation, complexity or Hypothesis gate configured in the inspected tooling. (`flake.nix:112-140,155-158`; `tests/test_end_to_end.py:11-14`; `pyproject.toml:25-26,60-74`)
