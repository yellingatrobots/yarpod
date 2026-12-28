# Save: an episode in its folder, and its places in the library

Asked for by the owner on 2026-12-27. The files, their places and the names
are those of the show's own scripts and of the episodes before 29.

## While it is assembled

All that is made for an episode is in its own folder. The library is read, and
not written to.

```
ep29/
  josh.mp4 …                         the recording
  BUMPERS/<name>.mp4                 every video that was made for a slot
  GFX/<name>.png                     the stills they were made from
  podcast_cover.png                  the cover that was picked last
  video_thumbnail.jpg                the thumbnail that was picked last
  archive/                           the covers and thumbnails before them
  yelling_at_robots_s01_e29.mp4      the last master
  yarpod/                            yarpod's own: the event log, candidates,
                                     recordings, every render and its master
```

A name that is taken in `BUMPERS` or `GFX` gets a number. A video of a bake-off
is filed there when it is picked. The master is a second name for the file in
`yarpod/final`, not a second gigabyte. When the episode's folder cannot be
written, all of this is in `assets/` in the state folder.

## Save

**Save episode**, or `POST /api/save`, copies what the finished episode uses:

| What                                 | Where in the library                       |
| ------------------------------------ | ------------------------------------------ |
| The video in each slot               | `ASSETS/episodeNN/BUMPERS/`                |
| The still each of them was made from | `ASSETS/episodeNN/GFX/`                    |
| The cover and the thumbnail          | `ASSETS/episodeNN/`                        |
| The show notes                       | `ASSETS/episodeNN/show_notes.md`           |
| The master                           | `FINAL_CUTS/yelling_at_robots_s01_eNN.mp4` |

- **It can be done again at any time.** Files are compared by what is in them.
  One that is there already is left alone, so a second Save writes nothing.
- **It follows the episode.** A video that a slot no longer uses, and that Save
  put in the library, goes to `archive/` beside it. So does what is in the way
  of a new file: an older cover, or a finished episode made elsewhere. Only
  Save's own older master is replaced: `yarpod/final` keeps each.
- **It touches nothing else.** A file that Save did not put there, or that was
  changed since, stays. The log has what each Save wrote, with its hash.
- **A master that is out of date is not saved.** When the picture or the sound
  has changed since the master was made, the rest is saved, the page says so,
  and the finished episode that is in the library stays. A new title or prompt
  is no such change.
- **The show notes go with their master.** Their times are those of the show as it is, so
  they are saved only along with a master of it. Until then the ones that are there stay.
  Save says so when words were cut or brought back since they were written, and it waits
  while a model writes them.
- When a video of the show is gone nothing is saved at all. A still that is
  gone is said to be, and the rest is saved.
- A file is copied under a hidden name, checked, and then given its own.
- Save and a render do not run at once.

A voice-over is in the master and has no place of its own in the library. It
stays in `yarpod/generated/voice-over`.

## Episodes from before

The videos, stills and cover of episode 29 were filed in the library when they
were made. They are used from there: Save finds them in their places, and
leaves the takes that are not used alone, since it did not put them there.
