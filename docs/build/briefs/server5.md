# Brief: server, fixes from an independent review

You own: `src/server/**` and `test/server/**`.

The review is `docs/research/22-review-server.md`. Fix these findings, each
reproduced as a failing test first; leave the others and say which.

1. **One server per episode** (finding 1). The state folder holds a lock
   while a server has it open: a file created exclusively, holding the
   server's process id and URL. A second start on the same episode stops
   with a message naming the URL of the first. A lock whose process is gone
   is taken over, and the message says so. The lock is removed on a clean
   exit and on SIGINT and SIGTERM.
2. **Temporary files never follow a link** (findings 2 and 7): every
   write-then-rename uses a fresh, unpredictable name created exclusively in
   the same folder.
3. **A generated video is measured on the timeline's clock** (finding 4):
   its length in frames is its duration times 24, rounded down, whatever its
   own frame rate; the renderer conforms the picture. A 30 fps, 8 second
   file is 192 frames. Test with a real 30 fps file made by `ffmpeg` in a
   scratch folder, through the real render path if you can reach it from a
   server test, else through the probe alone.
4. **A read-only episode gets its own fallback folder** (finding 5): the
   name carries a hash of the episode folder's absolute path.
5. **A bad microphone name cannot wedge recording** (finding 8).
6. **A slot's media must be inside the episode's state folder or the
   library** (finding 3) when it arrives through `POST /api/decisions`.

Budget: 30 minutes.
