## Summary

All URLs cited below were fetched **2026-12-16 UTC**. Local checks used Kdenlive 26.12.0 and MLT 7.42.0 on NixOS.

1. **`.kdenlive` is directly renderable MLT XML**, augmented with Kdenlive-specific editing metadata. MLT ignores that metadata. [KDE format specification][format]
2. **Document version 1.1 has remained unchanged since 23.04.** A compatible patch level, currently 1, was introduced in 26.08. [Project files][projects] · [26.08 release notes][r2608] · [Version constants][doc]
3. **Both headless rendering paths worked locally.** `kdenlive --render` and direct `melt` each rendered KDE’s three-sequence test project to 125 frames of 1080p25 H.264 with AAC audio. See §2.
4. **Kdenlive 26.12 adds `--verify-file`**, which loads the project and checks timeline consistency. It passed KDE’s nesting fixture locally. [26.12 release notes][r2612] · [CLI source][main]
5. **Plain MLT XML is supported as a clip**, expandable into editable timeline contents. It does not automatically become a native Kdenlive project. [Project loader][manager] · [Library manual][library]
6. **The Python OTIO Kdenlive adapter is deprecated and unmaintained.** It writes document version **0.98**, not 1.1. Kdenlive has native C++ OTIO support since 25.04. [PyPI][pypi] · [Adapter source][adapter] · [25.04 release notes][r2504]
7. **Auto-editor now exports native `.kdenlive` 1.1**, but multi-source editor exports require a paid license, and its Kdenlive exporter cannot carry arbitrary independent source layers. [Exporter][ae-kde] · [Export policy][ae-con] · [Loss reporting][ae-drop]
8. **Riverside has an official separate-track download API**, restricted to select Business accounts. [Business API][river]

## 1. `.kdenlive` format and compatibility

### Authoritative documentation

- [KDE developer documentation — `dev-docs/fileformat.md`][format]
- [Kdenlive 26.12 manual — Project Files][projects]
- [MLT XML specification][xml]
- [KDE’s actual three-sequence XML fixture][fixture]

The developer document describes **generation 5**, introduced in 23.04 with nested timelines. It provides an illustrative structure, not a complete schema: the mixes and effects sections remain marked TODO. A complete Kdenlive-specific XSD or DTD was **not found**. MLT publishes its own XML DTD. [Format][format] · [MLT XML][xml]

### Structure

| Object | Representation |
|---|---|
| Project | `<mlt producer="main_bin">`, with a `<profile>` defining frame rate, dimensions, aspect ratio, etc. |
| Source media | Producers/chains referencing external files. Titles and colors can be embedded. |
| Cuts and gaps | Playlist `<entry producer="…" in="…" out="…">` and `<blank length="…">`. |
| Timeline track | Tractor containing two playlists to accommodate same-track mixes. |
| Sequence | Tractor carrying a unique `kdenlive:uuid`, tracks, transitions and `kdenlive:sequenceproperties.*`. |
| Project bin | Playlist `id="main_bin"` containing source and sequence entries, plus global `kdenlive:docproperties.*`. |
| Final tractor | `kdenlive:projectTractor=1`, wrapping the last active sequence as its sole track. |

Sources: [Format][format] · [Nesting fixture][fixture] · [Bin loader][bin].

The fixture stores the project UUID, semicolon-separated `opensequences`, and `activetimeline` in the bin. The loader asserts a non-null active sequence UUID and checks for duplicate sequence UUIDs. Sequence groups and guides are stored separately per timeline. [Project manager][manager] · [Bin loader][bin] · [Document implementation][doc]

Sequences share project settings, can render independently, and cannot be saved independently of their project. [Sequence manual](https://docs.kdenlive.org/en/cutting_and_assembling/sequence.html)

### Version and migration policy

Current serialized properties:

```xml
<property name="kdenlive:docproperties.version">1.1</property>
<property name="kdenlive:docproperties.patchversion">1</property>
```

The version constant is incremented only for changes requiring manual document migration. Compatible corrections use the patch number. The validator upgrades supported older documents, rejects higher document versions, and accepts higher patch levels within the same document version. Versions 0.5 and 0.7 are explicitly unsupported. [Constants and serialization][doc] · [Validator][validator]

The manual describes automatic backup as `myproject_backup.kdenlive` when upgrading. A project saved in 23.04’s new format cannot be opened in 22.12.8. [Project files][projects]

**Two-year history:** checked 25 stable release notes from 24.12.0 through 26.12.0 and source constants at each major release:

| Release | Document version | Patch constant |
|---|---:|---:|
| [24.12](https://invent.kde.org/multimedia/kdenlive/-/raw/v24.12.0/src/doc/kdenlivedoc.cpp), [25.04](https://invent.kde.org/multimedia/kdenlive/-/raw/v25.04.0/src/doc/kdenlivedoc.cpp), [25.08](https://invent.kde.org/multimedia/kdenlive/-/raw/v25.08.0/src/doc/kdenlivedoc.cpp), [25.12](https://invent.kde.org/multimedia/kdenlive/-/raw/v25.12.0/src/doc/kdenlivedoc.cpp), [26.04](https://invent.kde.org/multimedia/kdenlive/-/raw/v26.04.0/src/doc/kdenlivedoc.cpp) | 1.1 | Not present |
| [26.08](https://invent.kde.org/multimedia/kdenlive/-/raw/v26.08.0/src/doc/kdenlivedoc.cpp), [26.12][doc] | 1.1 | 1 |

**Zero breaking version increments; one patch-level introduction**, correcting a `qtblend` rotation regression. This does not establish that individual properties remained unchanged. [Release index](https://kdenlive.org/en/sitemap.xml) · [26.08][r2608]

## 2. Rendering without the GUI

### Kdenlive project renderer

```sh
kdenlive --render project.kdenlive output.mp4
kdenlive --render --render-preset 'MP4-H264/AAC' project.kdenlive output.mp4
kdenlive --verify-file project.kdenlive
```

- Output must not already exist. Default preset `MP4-H264/AAC`.
- Synchronous unless `--render-async` is supplied.
- Headless loading reopens saved sequences and activates `activetimeline`, falling back to the document UUID.
- The CLI disables proxy rendering, embedded subtitles, two-pass encoding and separate audio files per track. Its render request substitutes originals for proxies.
- No CLI option selecting a specific sequence was found.

Sources: [CLI][main] · [Headless project loading][manager] · [Render preparation][request].

### `kdenlive_render`

```sh
kdenlive_render delivery /absolute/path/to/melt job.mlt -o output.mp4
```

This is the render-job helper. It consumes prepared XML containing an avformat `<consumer>` with encoding parameters and target. `-o` overrides that consumer’s target; it does not construct a missing consumer. Without debug mode, the helper removes temporary-directory scene lists on completion. [Helper source][helper] · [Render job](https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/renderer/renderjob.cpp)

Local `kdenlive_render delivery --help` also lists `--pid`, `--subtitle`, `--debug`. `preview-chunks` is for timeline previews.

### Direct MLT

```sh
melt project.kdenlive -consumer avformat:output.mp4 vcodec=libx264 acodec=aac
melt job.mlt
```

The latter assumes a prepared rendering script. MLT maps `.kdenlive`, `.mlt` and `.xml` to its XML producer. The final producer determines playback; Kdenlive’s final wrapper selects the last active sequence. [MLT CLI][melt] · [Loader mappings](https://raw.githubusercontent.com/mltframework/mlt/v7.42.0/src/modules/core/loader.dict) · [Format][format]

**Documentation discrepancy:** the [rendering manual](https://docs.kdenlive.org/en/exporting/render.html) also shows `kdenlive --render script.mlt` without an output argument. Locally, `kdenlive --render job.mlt` exited **1**; 26.12 source requires the second argument. [CLI][main]

### Local verification

`command -v melt` returned status 1. The tested binary was:

```text
/nix/store/xzhm8m0ql0gvqdnkqvlba5rd3gf1bxw2-mlt-7.42.0/bin/melt
```

`melt -version` → `melt-7 7.42.0`.

With `QT_QPA_PLATFORM=offscreen`, `DISPLAY`, `WAYLAND_DISPLAY`, `DBUS_SESSION_BUS_ADDRESS` and `QT_QPA_PLATFORMTHEME` unset, and scratch-local HOME/XDG directories:

| Command | Result |
|---|---|
| `kdenlive --verify-file test-nesting.kdenlive` | Exit 0 |
| `kdenlive --render test-nesting.kdenlive kde3.mp4` | Exit 0 |
| `melt test-nesting.kdenlive -consumer avformat:mlt3.mp4 vcodec=libx264 acodec=aac` | Exit 0 |
| `kdenlive_render delivery "$m" "$PWD/job.mlt" --debug -o "$PWD/override.mp4"` | Exit 0; five-frame synthetic job |

Input: [KDE nesting fixture][fixture]. `ffprobe -count_frames -show_entries stream=codec_name,nb_read_frames,width,height,r_frame_rate` on both project renders returned H.264, 1920×1080, 25/1, 125 frames; AAC, 235 frames. Pixel/audio equivalence **UNVERIFIED**.

With no display but the inherited `QT_QPA_PLATFORMTHEME=gtk3`, both binaries initially failed: `Gtk-WARNING: cannot open display`.

### Installed help output

`kdenlive --version` → `kdenlive 26.12.0`. `kdenlive --help` (spacing condensed):

```text
Usage: kdenlive [options] file rendering
An open source video editor.

-h, --help                     Displays help on commandline options.
--help-all                     Displays help, including generic Qt options.
-v, --version                  Displays version information.
--author                       Show author information.
--license                      Show license information.
--desktopfile <file name>      The base file name of the desktop entry for this application.
--config <config file>         Set a custom config file name.
--mlt-path <mlt-path>          Set the path for MLT environment.
--mlt-log <verbose/debug>      Set the MLT log level. Leave this unset for level "warning".
-i <clips>                     Comma separated list of files to add as clips to the bin.
--render                       Directly render the project and exit.
--render-preset <renderPreset> Kdenlive render preset name (MP4-H264/AAC will be used if none given).
--render-async                 Exit after (detached) render process started, without this flag it exists only after it finished.
--no-welcome                   Do not show any welcome screen.
--debug                        Show some development specific features in the UI, disable all exclude lists for assets.
--setup-report <reportFile>    Save a json report about components in the given path.
--verify-file                  Verify whether a Kdenlive project file is valid, print details, and exit.

Arguments:
file       Kdenlive document to open.
rendering  Output file for rendered video.
```

`kdenlive_render --help`:

```text
Usage: kdenlive_render [options] mode
Kdenlive video renderer for MLT

Options:
  -h, --help     Displays help on commandline options.
  --help-all     Displays help, including generic Qt options.
  -v, --version  Displays version information.

Arguments:
  mode           Render mode. Either "delivery" or "preview-chunks".
```

## 3. Plain MLT XML

The GUI project loader treats non-`.kdenlive` files whose MIME type does not identify a Kdenlive project as clips in a new project. [Loader][manager]

An MLT playlist clip can be placed on the timeline and expanded using **Sequence → Current Clip → Expand Clip**, recovering individual clips and transitions. Expansion requires sufficient free space across adjacent tracks. [Library clips](https://docs.kdenlive.org/en/tips_and_tricks/useful_info/library_clips.html) · [Expansion rules][library]

Renaming plain XML is different: the validator accepts an `<mlt>` root but displays an error when the document version is missing and attempts to continue. [Validator][validator]

Local experiment: `melt colour:black out=4 -consumer xml:plain.mlt`; copied to `plain.kdenlive`. Direct MLT rendering succeeded; `timeout 10 kdenlive --verify-file plain.kdenlive` returned **124**. Successful native-project conversion **UNVERIFIED**.

## 4. Generators and adapters

### OpenTimelineIO

[KDE adapter repository](https://invent.kde.org/multimedia/kdenlive-opentimelineio) — **deprecated, unmaintained**. Latest PyPI release **0.0.3, 2026-01-03**. [Package metadata][pypi]

| Feature | Python adapter reads | Python adapter writes |
|---|---|---|
| Document versions | Fixtures 0.99, 1.04, 1.1 | 0.98 |
| Sequences | Last active sequence for 1.1 | One timeline |
| Tracks/cuts | Audio/video tracks, gaps, trims | Same |
| Effects | Fades, volume, brightness keyframes | Same plus linear speed changes |
| Transitions | Mixes and wipes mapped to dissolves | Not implemented |
| Markers | Clip and timeline markers | Timeline markers; clip-marker writer not found |

Sources: [Adapter implementation][adapter] · [Tests](https://invent.kde.org/multimedia/kdenlive-opentimelineio/-/raw/master/tests/test_kdenlive_adapter.py) · [Fixtures](https://invent.kde.org/api/v4/projects/multimedia%2Fkdenlive-opentimelineio/repository/tree?recursive=true&per_page=100). Tests inspected, not executed.

**Native OTIO:** Kdenlive imports/exports multitrack timelines, clips and markers. Import derives resolution from the first video clip. Clip markers are shared across Kdenlive instances, unlike OTIO. Despite the 25.04 announcement excluding transitions, current source exports mixes as SMPTE dissolves and imports transitions as luma mixes. General effect preservation not found. [Manual](https://docs.kdenlive.org/en/user_interface/menu/file_menu.html#opentimelineio-import) · [Exporter](https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/otio/otioexport.cpp) · [Importer](https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/otio/otioimport.cpp)

### Python and other libraries

- **MLT:** official SWIG bindings, `import mlt7 as mlt`. Nixpkgs exposes `python3Packages.mlt` by overriding `mlt` with `enablePython = true`; ordinary MLT defaults false. Local `importlib.util.find_spec` returned `None` for both `mlt7` and `mlt`. [MLT example](https://raw.githubusercontent.com/mltframework/mlt/v7.42.0/src/swig/python/play.py) · [Nixpkgs Python packages](https://raw.githubusercontent.com/NixOS/nixpkgs/master/pkgs/top-level/python-packages.nix) · [MLT derivation](https://raw.githubusercontent.com/NixOS/nixpkgs/master/pkgs/by-name/ml/mlt/package.nix)
- **[kdenlive-mcp](https://raw.githubusercontent.com/igornfaustino/kdenlive-mcp/HEAD/README.md):** TypeScript library preserving XML outside edited spans. Version 1.1, single sequence only; rejects groups, mixes, nested sequences and user transitions. [Last push](https://api.github.com/repos/igornfaustino/kdenlive-mcp): 2026-10-15.
- **[gpapp/mlt-python](https://raw.githubusercontent.com/gpapp/mlt-python/HEAD/README.md):** pure-Python XML parser/generator claiming Kdenlive compatibility. [Last push](https://api.github.com/repos/gpapp/mlt-python): 2026-05-30. Current multisequence compatibility **UNVERIFIED**.

## 5. Text-based editing prior art

**Kdenlive:** VOSK and Whisper, requiring configured models. Automatic subtitles can analyze timeline zones or selected clips. Transcript-driven editing starts from a Project Bin clip, optionally limited to a source zone. Users can select multiple passages, delete text, remove non-speech zones, add markers, create a sequence, insert selected zones at the playhead, or save an edited playlist. [Speech manual](https://docs.kdenlive.org/en/effects_and_filters/speech_to_text.html)

The implementation stores timed transcript HTML in `kdenlive:speech` and inserts zones from one bin ID. Synchronized transcript-driven deletion across independently recorded host tracks was **not found**. The manual says silence detection is VOSK-only; Whisper source also generates “No speech” entries. Whisper feature parity **UNVERIFIED**. [Implementation](https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/dialogs/textbasededit.cpp)

**Auto-editor:** actively updated; [latest release](https://api.github.com/repos/WyattBlue/auto-editor/releases/latest) 31.12.0, 2026-12-07; [repository](https://api.github.com/repos/WyattBlue/auto-editor) pushed 2026-12-15.

`--export` supports:

| Value | Output |
|---|---|
| `kdenlive` | `.kdenlive` 1.1 |
| `shotcut` | `.mlt` |
| `premiere`, `resolve-fcp7` | FCP7 XML |
| `resolve`, `final-cut-pro` | FCPXML |
| `premiere-otio` | `.otio` |
| `edl` | CMX 3600 EDL |
| `v1`, `v2`, `v3`, `clip-sequence` | JSON timelines or separate media clips |

Sources: [CLI implementation][ae-con] · [README](https://raw.githubusercontent.com/WyattBlue/auto-editor/31.12.0/README.md).

The Kdenlive writer generates a single sequence, UUID, groups, guides and wrapper tractor. Additional audio/video layers must use files already present in the base layer. Subtitle tracks, captions and marker notes are dropped. Editor export with more than one unique source requires a valid paid key. [Writer][ae-kde] · [Loss rules][ae-drop] · [License enforcement](https://raw.githubusercontent.com/WyattBlue/auto-editor/31.12.0/src/license.nim) · [Export policy][ae-con]

## 6. Riverside

**Yes. Select Business accounts only.** Riverside directs customers to their customer success manager for API-key access. [Official quickstart][river]

| GET endpoint | Purpose |
|---|---|
| [`/api/v3/recordings`](https://docs.riverside.fm/endpoints-reference/v3/list-all-recordings.md) | Paginated recordings, filterable by studio, project or date. |
| [`/api/v3/recordings/{recordingId}`](https://docs.riverside.fm/endpoints-reference/v3/get-recording.md) | Participant tracks and files, including separate `raw_audio` WAV and `raw_video` MP4 download URLs. |
| [`/api/v3/download/file/{id}`](https://docs.riverside.fm/endpoints-reference/v3/download-file.md) | Bearer-authenticated download; HTTP 301 redirect to signed media URL. |

Recording detail and file download each document a one-request-per-second limit. Account entitlement **UNVERIFIED**.

[format]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/dev-docs/fileformat.md
[projects]: https://docs.kdenlive.org/en/project_and_asset_management/file_management/project_files.html
[doc]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/doc/kdenlivedoc.cpp
[validator]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/doc/documentvalidator.cpp
[manager]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/project/projectmanager.cpp
[bin]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/bin/projectitemmodel.cpp
[fixture]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/tests/dataset/test-nesting.kdenlive
[main]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/main.cpp
[request]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/src/render/renderrequest.cpp
[helper]: https://invent.kde.org/multimedia/kdenlive/-/raw/v26.12.0/renderer/kdenlive_render.cpp
[xml]: https://www.mltframework.org/docs/mltxml/
[melt]: https://www.mltframework.org/docs/melt/
[library]: https://docs.kdenlive.org/en/project_and_asset_management/library.html
[r2504]: https://kdenlive.org/news/releases/25.04.0/
[r2608]: https://kdenlive.org/news/releases/26.08.0/
[r2612]: https://kdenlive.org/news/releases/26.12.0/
[pypi]: https://pypi.org/pypi/otio-kdenlive-adapter/json
[adapter]: https://invent.kde.org/multimedia/kdenlive-opentimelineio/-/raw/master/otio_kdenlive_adapter/adapters/kdenlive.py
[ae-con]: https://raw.githubusercontent.com/WyattBlue/auto-editor/31.12.0/src/conductor.nim
[ae-kde]: https://raw.githubusercontent.com/WyattBlue/auto-editor/31.12.0/src/exports/kdenlive.nim
[ae-drop]: https://raw.githubusercontent.com/WyattBlue/auto-editor/31.12.0/src/exports/drops.nim
[river]: https://docs.riverside.fm/quickstart
