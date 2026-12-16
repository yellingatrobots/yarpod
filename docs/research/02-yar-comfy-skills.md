## Summary

- **The Kdenlive writer is importable Python, not just a CLI.** Its XML transformation accepts supplied media and effects; probing, hashing, loading and writing are separate. It mutates an existing template rather than constructing a project from scratch. [A:258–356]
- **The template already has seven working tracks**, including `PRODUCTION VIDEO`, `VO` and `MUSIC`, and a separate `transitions` sequence containing trimmed bumper music and closing audio. The writer populates only four host tracks. [T:908–955,1062–1153,1386–1441,1529–1769]
- **No general timeline placement exists.** Full-length sources, frame-zero starts, one entry per host track, and replacement of all sequence groups are hardcoded. `yar_add_clip.py` is bin-only. [A:258–322; D:30–60]
- **All three video models accept 8 and 12 seconds locally.** Cloud acceptance is UNVERIFIED. MiniMax’s actual graph computes **294 frames (12.25 s)** for a 12-second request. [C:64–81; V:273–347; dry-runs below]
- **Generated duration is not necessarily requested duration.** Nine recent 8-second-request bumpers are 193 frames at 24 fps (8.041667 s); another is exactly 192 frames, different resolution, with audio. [Media table]
- **Generic Comfy and YAR disagree on defaults.** Comfy prohibits choosing a model or duration; YAR proposes Seedance 2/8 s. Both require human authorization. [CS:29–47; B:85–99]
- **Credits seeds were reused thumbnails** in episodes 27 and 28, byte-for-byte. Neither episode contains a 12-second generated video. [Inventory and `cmp` below]
- All **96 offline tests passed**. Neither live API compatibility nor opening generated XML in Kdenlive was verified.

**Citation key:** Under `/home/jshlyd/etc/ai/skills/`, `Y` = `yelling-at-robots/`, `CLOUD` = `comfy-cloud/`. A/D/P/I = `Y/scripts/{yar_assemble,yar_add_clip,yar_paths,codex_image}.py`; S/B = `Y/references/{stills,bumper}.md`; YS = `Y/SKILL.md`; C = `CLOUD/scripts/comfy_cloud.py`; CS = `CLOUD/SKILL.md`; W/V/F = `CLOUD/resources/{workflows,video_fanout,image_fanout}.json`. T = `/home/jshlyd/sbox/yellingatrobots/yar_template.kdenlive`. Library-relative paths below use that directory.

## 1. Kdenlive assembly

**Actual template:** MLT 7.40.0, saved by Kdenlive 26.08.1, progressive 1280×720, 24/1 fps, 16:9. Track order excluding black: MUSIC, VO, IAN AUDIO, JOSH AUDIO, JOSH VIDEO, IAN VIDEO, PRODUCTION VIDEO. [T:2–3,1540–1769,1923]

**Algorithm** [A:12–398]:

1. Require `YELLING_AT_ROBOTS_LIBRARY`; resolve `--dir` (cwd default). Parse `yar_template.kdenlive` with stdlib `xml.etree.ElementTree`. Read profile numerator/denominator. Default inputs `josh_prepped.mov`, `ian_prepped.mov`; overrides `--josh`, `--ian`. Resolve parent directories only, preserving symlink filenames; store project-internal paths relatively, others absolutely. [A:324–350,359–388]
2. Run `ffprobe -v error -show_entries format=duration:stream=index,codec_type -of json PATH` with checked subprocess, no timeout. Take first video/audio stream indices; both required. `frames=round(float(format.duration)*fps)`; file size from stat; MD5 over whole file through 2,000,000 bytes, otherwise first and last 1,000,000 bytes concatenated. Frozen `Media` holds those values. [A:62–70,86–121]
3. Find exactly one tractor whose `kdenlive:clipname` is `yar_XX`; rename `yelling_at_robots_s01_eNN`, requiring positive episode. For top-level `avformat`/`avformat-novalidate` elements, relocate relative and old-root-contained `resource`/`kdenlive:originalurl` paths under current library; preserve external absolutes. Set XML root directory to project directory. [A:72–76,150–185,329–336]
4. Allocate element IDs independently above each existing lowercase-prefix numeric maximum, scanning descendants; Kdenlive clip IDs above all clip and folder IDs. Locate `main_bin`, VIDEO folder, named track tractors and their first playlists, skipping background. [A:188–228]
5. Per host insert **three `<chain>` elements**, not new `<producer>` elements, before first playlist: bin, video, audio. Shared clip ID, braced UUID4 `control_uuid`, folder, size/hash, type 0, `mute_on_pause=0`. Chains have length, `eof=pause`, resource, `avformat-novalidate`, seekability, stream indices, `astream=vstream=0`. Timeline video/audio chains set `test_audio,test_image` respectively `(1,0)/(0,1)`. Insert bin entry before sequence entries; append timeline entries with clip ID. All use inclusive source range `0…frames−1`; timestamps round frame×1000/fps to milliseconds. [A:78–83,231–307]
6. Load effects by XML root ID from sorted effect files, configurable `--effects-dir`, otherwise platform data directory. Josh `two_up_frame_left`; Ian `two_up_frame_right`. Rebase semicolon-separated numeric keyframes by subtracting `parentIn`, retaining interpolation; leave mixed values unchanged. Add video-entry filters with unique IDs, properties, `mlt_service` and `kdenlive_id` from effect ID. [A:25–60,249–256,300–305]
7. Replace `kdenlive:sequenceproperties.groups` with JSON `AVSplit` groups, video/audio `Leaf` children using `trackIndex:0:-1`. Longest clip sets sequence duration/maxduration; inclusive last frame sets sequence, sequence-bin-entry, project tractor and its tracks’ `out`. Existing sequence UUID/hash and zones are not regenerated. [A:303–336; T:1725–1758]
8. Indent and exclusively create UTF-8 XML `epNN.kdenlive` (`xb`); warn for missing referenced media **after** writing. Value, filesystem, XML parse and failed subprocess errors return 1. No runtime `assert`, positive-frame validation or structural recovery for malformed profiles/missing assumed children. Unlike add-clip, output writing is not atomic; YS’s unconditional “on error nothing is written” exceeds implementation. [A:99–121,220–228,352–398; YS:126–129]

**Reuse limits:** `assemble()` is in-memory, mutating and UUID-generating; `media_from_probe`, `parse_effect`, `clock` are computation helpers; `main` injects probe/environment/output. `place_clips` iterates a mapping, so additional hosts are possible **only with matching named VIDEO/AUDIO pairs and effects supplied**. CLI fixes two. No source trim, timeline offset, blank insertion, repeated cuts, standalone screen-share placement, track creation or existing-group merge. [A:37–52,99–116,258–350,369–398]

The user's FAQ records Premiere migration, two-up `qtcrop` then `qtblend` (640×720 center slice, X ±320), and home-manager-linked effects/config. [`kdenlive-copilot/SKILL.md:8–19`; `FAQ.md:76–103,137–140`]

## 2. Bin and filing helpers

- `yar_add_clip.py`: reuses assembly helpers, requires video but allows absent audio (`audio_index=-1`, type 2 versus AV type 0). Rejects identical resource strings; creates/reuses top-level `BUMPERS` or `--folder`, allocates IDs, inserts one chain/bin entry, leaves timeline alone. Same-directory temporary XML then `os.replace`, cleanup on failure. [D:13–100]
- `yar_paths.py`: positive episode, minimum two digits, `ASSETS/episodeNN`. `copy2` preserves source; canonical `podcast_cover.<lowercase-extension>` and `video_thumbnail.jpg`; thumbnail must be `.jpg/.jpeg` and <2,000,000 bytes. Archive existing canonical variants as `_1`, `_2` across extensions before copying. Seeds require `[A-Za-z0-9][A-Za-z0-9_-]*`, go under GFX, suffix `_2` onward across extensions. `bumpers-dir` creates/prints BUMPERS. No dimension validation. [P:11–112]

## 3. Codex still generation

Exact argument order [I:31–37]:

```text
codex exec -s read-only -C OUT_PARENT --json --skip-git-repo-check -o TEMP/last.md PROMPT
codex exec resume --json --skip-git-repo-check -o TEMP/last.md THREAD_ID PROMPT
```

Repeated `--ref` paths are resolved, existence-checked and **written into prompt text**, not attachment flags. Instructions request `view_image` inspection, `referenced_image_paths`, exactly one built-in `image_gen` image, no code drawing/moving, one-line reply or `IMAGE_GEN_UNAVAILABLE`. Captured subprocess, stdin disconnected, no timeout/retry. [I:18–65,75–90]

Snapshot `$CODEX_HOME/generated_images` (default `~/.codex/generated_images`); parse JSONL `thread.started`, falling back to resume ID. Select newest-mtime newly appearing direct file in thread directory; detect PNG/JPEG/RIFF→WebP by magic; exclusive copy with corrected suffix. Return JSON `image`, `thread_id`, `generated`, `reply`. Missing references/thread/output, unknown magic, existing destination, filesystem errors or nonzero Codex exit fail; stderr tail limited to 2,000 characters for subprocess failure. [I:56–136]

YS estimates about one minute; no version pin. CLI syntax, event schema, output directory convention and resume sandbox retention are version-sensitive assumptions; installed compatibility UNVERIFIED. [YS:27–51; I:31–37,75–109]

## 4. Creative workflow and approval

**Shared scaffold:** `Use case: stylized-concept`, asset type, primary request, input-image labels, requested subjects only, style/medium, composition/framing, verbatim text, constraints and avoid-list. Prioritize anatomy, coherent scene and action over likeness; reject wrong counts, spelling, unintended text, pasted faces, oversized heads, perspective errors, logos/watermarks. [S:26–46,82–96,123–136]

Resolve case-insensitive filename stems dynamically, spaces/hyphens→underscores, prefer `_full`, exclude hidden/non-character files, never cross roots; ask on missing match. Inspect and label each reference: headshots guide head details only; full/design references may guide body/materials. [S:9–46,82–91]

- **Cover:** `plushies/`, plush-character artwork, bold uncluttered square, ask whether to include “Yelling at Robots”; downscale to 1000², never upscale.
- **Thumbnail:** `normal/`, polished cinematic still, ask title (default show name), integrated readable lettering away from edges/duration overlay. Largest native landscape, composition-aware exact 16:9 crop; ImageMagick sRGB JPEG quality 92, 4:2:0, extent 1850KB. [S:48–80,98–121]
- **Seed:** `normal/` if named, otherwise no references. User supplies premise; no transcript mining or concept suggestions. Override scaffold with `photorealistic-natural`, `cinematic photorealism, live-action film still`; real optics/materials/lighting, no stylization unless explicitly requested. One focal action, movement room, largest native 16:9, no unsolicited text. [B:6–31,48–57]

Enrich premise with action, comedic beat, props, expression, lens/light/physics; ask “Use this, or what should change?” Save scratch `candidate_N`, preview via `open`/`xdg-open` or printed path; ask “Approve as <clever_name>, or what should change?” Proposed 2–4 snake_case words. Small revisions resume with previous candidate/reference; new direction starts fresh. File only approved seed. [B:33–83; `Y/scripts/preview.sh:1–29`]

Motion prompt adds escalation, end punchline, camera and pacing. Present model, duration and motion together: “Run this, or what should change?” Dry-run then paid run using actual seed stem and episode BUMPERS; report collision suffix, preview folder, report prompt/model/duration/job/path and offer bin import. Repeat approval for another take. [B:85–120; YS:131–158]

## 5. Comfy Cloud

Image prompt `4.value`; fixed PNG branches [W:2–12; F:12–178]:

| Model → save node | Configured size |
|---|---|
| GPT Image 2 →21 | 2048×1152; custom fields 1920×1088, low quality |
| Krea 2 →23 | Medium, 16:9 1K |
| Flux.2 Pro →25 | 1312×736 |
| Seedream 5 Pro →27 | 1312×736 preset; width/height fields 2048² |
| Ideogram V4 →29 | 2560×1440 |

Video prompt `425.value`, uploaded filename `423.image`; no CLI resolution/aspect override. [W:13–22; V:20–119,273–347; C:264–284]

| Model → save | Duration binding | Graph settings | 8/12 locally |
|---|---|---|---|
| Seedance 2 →437 | `436.model.duration` integer | 720p 16:9, audio off | yes/yes |
| MiniMax H3 →439 | `440:111.value` numeric | 16:9, 1 MP, multiple 32, 24 fps, audio | yes/yes |
| Flux 3 →442 | `441.duration` string | 720p auto aspect, audio on | yes/yes |

Runner accepts any positive integer, no per-model bounds. MiniMax `n=max(5,round(seconds×24)); frames=n+(5−n%17)%17`: 192/294 frames. Provider-supported durations UNVERIFIED. [C:64–81; V:327–347]

From `CLOUD`, `TMPDIR=/tmp/yarpod-scouts/02-yar-comfy-skills`:

```bash
for m in seedance minimax flux; do for s in 8 12; do
python scripts/comfy_cloud.py video --model "$m" --duration "$s" --image "$YELLING_AT_ROBOTS_LIBRARY/ASSETS/episode27/GFX/last_slice_standoff.png" --prompt test --output-dir "$TMPDIR" --dry-run
done; done
```

Output `(target,duration)`: `(437,8/12) (439,8/12) (442,8/12)`.

**Transport:** `https://cloud.comfy.org`, `X-API-Key`, environment `COMFY_CLOUD_API_KEY` then parsed XDG dotenv; partner key also in payload `extra_data.api_key_comfy_org`. POST `/api/upload/image` multipart input overwrite=true (120 s); POST `/api/prompt` full graph with **single `partial_execution_targets`**; GET `/api/job/{id}/status` every 2 s, monotonic 1800 s default deadline, configurable. Success/completed terminate; error/failed/non_retryable_error/lost/cancelled fail. JSON requests 60 s. GET `/api/jobs/{id}` selected-node images/video/audio; `/api/view` redirect (60 s), signed download without key (300 s). Slug first six words/48 characters or `--name`; collision suffix; paths stdout, progress stderr. [C:17–19,84–117,131–274,309–379]

**Consistency:** targets and bindings resolve; Seedance input says 2.0 while node title says 2.5. Seedream title says Legacy. Exported durations 11/5/“5” are overwritten only on selected branch. Tests check binding existence and injected values, not provider ranges, actual lengths or HTTP interoperability. [V:20–44,87–105,339–347; F:115–132; `CLOUD/scripts/test_comfy_cloud.py:28–149`]

`git -C /home/jshlyd/etc log --date=short --format='%h %ad %s' -- ai/skills/comfy-cloud` → only `d26644b 2026-11-22 ... generic comfy-cloud runner`. Combined history additionally shows YAR `d81403a` Nov 22 enrichment/add-clip; `a097211` Dec 3 `.mov` defaults.

**Offline tests**, `PYTHONDONTWRITEBYTECODE=1`, scratch TMPDIR:

- CLOUD `python -m unittest -v scripts/test_comfy_cloud.py` → `Ran 22 tests ... OK`.
- Y `python -m unittest discover -v -s scripts` → `Ran 74 tests ... OK`. Assembly fixture tests cover naming, cross-platform paths, clocks, hashes/streams, chain ordering/IDs, AV grouping, durations, effect interpolation, missing inputs, warnings, symlinks and overwrite refusal. Other suites exercise fake Codex, filing and bin-only mutation. [`Y/scripts/test_yar_assemble.py:135–434`; `test_codex_image.py:18–150`; `test_yar_paths.py:11–102`; `test_yar_add_clip.py:28–142`]

## 6. Actual media

`find ASSETS/episode{25..28} VIDEO GFX MX CHARACTER_REF -type f | sort` → episode26 absent; 25/27/28 each `podcast_cover.png`, `video_thumbnail.jpg`; 25 nothing else. Episode 27/28 GFX stems match table BUMPERS except **extra seed** `et_tu_altman.png`, **no separate seed** `tech_legend_opening_credits_2`. Seeds PNG except `raptor_hot_tub_credits.jpg`, `tech_legend_opening_credits.jpg`.

`ffprobe -v error -show_entries stream=codec_name,width,height:format=size -of compact "$f"` → covers 1000², thumbnails/JPEG seeds 1664×936, PNG seeds 1672×941. `for e in ASSETS/episode{27,28}; do cmp "$e/video_thumbnail.jpg" "$e"/GFX/*.jpg && echo "$e identical"; done` → both identical.

**Probe evidence:** `ffprobe -v error -show_format -show_streams -of json "$f"` per file; grouped identical results below. MP4 stems, all H.264. Default **1280×720, 24 fps**; exceptions explicit. Audio `+` AAC, `−` absent. Seconds = container duration.

| Location / stems | Seconds | Audio / exceptions |
|---|---:|---|
| 27: cool_company_onboarding, last_slice_standoff, raptor_hot_tub_credits | 8.041667 | − |
| 28: circle_jerkonomics, crab_fired_compute, et_tu_altman_2, nix_on_the_nose, single_point_of_coffee, tech_legend_opening_credits | 8.041667 | − |
| 28: jensen_pops_the_bubble | 8 | + 1376×768 |
| 28: tech_legend_opening_credits_2 | 10.041667 | − |
| closing_tags: 24_planet_of_the_apes, 24_terminator_ian | 7.041667 | − |
| bumpers: yar_follow_up | 15.018667 | + |
| root: opening_sequence | 22.022 | + 1920×1080 24000/1001 |
| root: hackers_opening_sequence | 39.166667 | + |
| root: closing_credits | 12.303958 | + 1920×1080 24000/1001 |
| title_cards: ai_adoption, ai_boss, claude_rampage, dark_factory | 7.041667 | − |
| alien_germans, facehuggin_pets, herding_face_huggers, luna_update | 8.041667 | − |
| hugging_stomach, nixpsychosis, vampire_transformation | 6.041667 | − |
| tammy_and_drew_canada | 11.041667 | − |
| android_smash_internet, forward_deployed_acrobats_alt, zigpire_strikes_back | 5.167 | + 1376×768 |
| xenomorph_altman | 7.292 | + 1376×768 |
| forward_deployed_acrobats | 7.059002 | + |
| dario_bun_juggler | 5.041667 | + 1280×704 |
| anxiety_alt, coffee_talk_less_shitty, coffee_talk_ok | 8.0625 | − 16 fps |
| bighead_zardoz, code_retro, githubdumpsterfire | 6.0625 | − 16 fps |
| bartine_staff, law and order, trendslop] | 12.5625 | − 16 fps |
| fozpocalypse | 7.8125 | − 16 fps |
| sandworming, zuck_finger | 6.016 | + |
| itsfine | 8 | + 1920×1080 |
| Gorilla_Unicyclist_Video_Generation, anxiety, claude_shaking_down, coffee_talk_shitty, coffee_talk_slop, denoument, job_interview, joshworm, loop, shopping_cart_racing, steampunk_kool_aid, survivors, tech_bro_melee, zombies, zuck_approves_prediction_market | 8 | + |

Same probes: `title_cards/zardoze.jpeg` 1376×768 still; root `bumper.wav` 7.989333 s, `bleep_1k_5s.wav` 5 s, both PCM s24le.

**Embedded `format.tags.prompt`:** all 11 episode videos contain all three model branches, no `partial_execution_targets`. Seedance/MiniMax/Flux duration fields respectively `(8,5,"5")` for nine, `(10,5,"5")` for credits `_2`, `(11,8,"5")` for Jensen; both closing tags `(7,5,"5")`. Executed branch **UNVERIFIED**. Both tech-legend takes share uploaded image identifier. Title-card graphs name Wan 2.2 I2V on all 16-fps files, Flux3 alone on `dario_bun_juggler`, MiniMax H3 alone on `zigpire_strikes_back`, Seedance 2.0 alone on the four 7.041667-s cards. Google encoder tags do not establish model.

## 7. Library layout

`find VIDEO GFX MX CHARACTER_REF -type f -printf '%h\n' | sort | uniq -c` and `find VIDEO GFX MX CHARACTER_REF -type d | sort`:

- **VIDEO 71:** AI video clones 2; bumpers 1; carl 3; closing_tags 2; foz 2; jr 2; opening/{coding 0, standard 4}; red 2; title_cards 47; weyland hq 6.
- **GFX 52:** archive 52.
- **MX 17:** root 1; `31 70S COP SHOW` 16.
- **CHARACTER_REF 102:** normal 13; plushies 8 including title.png; xtra 2 direct, carl 3, foz 5, jr 7, raw_pack 6, red 3, shai_hulud 4 plus `Google Flow - Title Cards_files` 49, zuck 2.

## 8. Workflow gaps

| Steps | Existing coverage |
|---|---|
| 6, 11 | Generic Codex still generation and filing; no automated premise selection, closing-specific scaffold or review. [I:75–109; B:6–83] |
| 7, 12 | Generic paid animation runner; no closing-specific duration policy or output-length verification. [C:343–367; B:85–120] |
| 8, 9, 13 | No transition placement, music insertion or outro overlay. Template contains examples, including bumper source in/out 1.292–6.333 s with volume filter, not an eight-second placement. [T:941–955,1132–1143; A:258–322; D:30–60] |
| 10 | No VO recording or `podio bumper` invocation. `find yelling-at-robots/scripts comfy-cloud/scripts -type f` → only the cited scripts, preview and tests. |

Unattended conflicts: missing episode/character/title questions, user-supplied premise, enriched-prompt and seed approval, per-take paid authorization, generic model/duration questions, and explicit save/close confirmation before bin insertion. [YS:53–71,131–152; S:16–24,48–59; B:6–16,33–74,85–120; CS:19–47]
