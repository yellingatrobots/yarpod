## Options

Four layouts rendered from Episode 30. Each has three 1280×720 stills and a 10-second video with both microphones mixed.

| Layout | Terminal scale | Text line / lettering | Optimises for | Cost |
|---|---:|---:|---|---|
| [A · Rail](docs/design/screen-share-layouts/throwaway-A-rail/throwaway-740.png) | 54.4% | 10 / 8 px | Large faces stacked beside an unobstructed desktop | Smallest desktop of the three conventional layouts |
| [B · Shelf](docs/design/screen-share-layouts/throwaway-B-shelf/throwaway-740.png) | 61.9% | 11 / 10 px | Complete desktop with the familiar Josh-left two-up underneath | Smaller faces; captions may cover them |
| [C · Inset](docs/design/screen-share-layouts/throwaway-C-inset/throwaway-740.png) | 66.7% | 12 / 10 px | Maximum desktop width with both hosts visible | Obscures 296×116 pixels at bottom right |
| [D · Loupe](docs/design/screen-share-layouts/throwaway-D-loupe/throwaway-740.png) | 200% detail | 36 / 31 px | Reading commands and controls, with both faces and a desktop overview retained | Requires choosing the region to enlarge |

Measurements are from the actual rendered terminal prompts, not estimates from the source resolution.

**Precedents:** [CodeTV at 30:00](https://www.youtube.com/watch?v=GB4OhQwBVVw&t=1800s) uses the right-hand speaker stack. [Syntax at 20:00](https://www.youtube.com/watch?v=-i2SgCOjXno&t=1200s) uses an inset over a browser. [Restream](https://support.restream.io/en/articles/9140111-use-horizontal-layouts-in-studio), [Riverside](https://riverside.com/video-editor/video-editing-glossary/picture-in-picture-pip), [OBS](https://obsproject.com/kb/sources-guide) and [Descript](https://help.descript.com/visuals/crop-video-or-image) document the corresponding composition techniques.

## Recommendation

**B · Shelf as the automatic default.** It preserves the entire desktop, keeps Josh on the left and achieves the same measured letter height as C without requiring the editor to check for hidden content.

Use **D · Loupe** when viewers actually need to read something. At a 390-pixel phone width, B's lettering occupies approximately 3 pixels; D's occupies 9.4. None of the whole-desktop options solves portrait-phone text legibility.

- **Transition:** hard cut in and out. Keep both microphones continuous.
- **Short shares:** ignore fewer than four seconds of useful picture unless the speaker explicitly directs attention to something.
- **Josh alone:** use the available side margin for his camera rather than retaining an empty second tile.

## How to look at it

From the repository root:

```bash
python3 -B -m http.server 8079 --bind 127.0.0.1 --directory docs/design/screen-share-layouts
```

**[Open the comparison viewer](http://127.0.0.1:8079/)**

Switch layouts with **← / →**. Select Terminal, Riverside, Kdenlive solo or the 10-second clip. The 390 px and 844 px controls simulate phone viewing widths.

Start with these comparisons:

- [Recommended layout — Riverside dashboard](http://127.0.0.1:8079/?variant=B&shot=900)
- [Reading close-up — terminal at phone width](http://127.0.0.1:8079/?variant=D&shot=740&size=390)
- [Josh alone — Kdenlive](http://127.0.0.1:8079/?variant=B&shot=3550)

[filters.md](docs/design/screen-share-layouts/filters.md) contains the pixel rectangles, parameterized renderer, exact FFmpeg graphs, measurements and research citations.

**Verified:** all 12 stills inspected; all four clips decode to 240 H.264 frames at 24 fps with 10.000 seconds of mixed AAC audio. Chromium loaded every layout and preserved playback position when switching.

## Open questions

Approve B as the standard screen-share layout, with D available as an editorial close-up?
