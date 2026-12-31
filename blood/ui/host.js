// Browser handles stay here; the Wasm program chooses what to request,
// where each buffer goes, when to evict it and which frame to show.
export function eventStreams() {
  let stream;
  return (url, send) => {
    stream?.close();
    const source = (stream = new EventSource(url));
    const report = (msg) => {
      if (stream !== source) return;
      const checked = source.readyState === EventSource.CLOSED;
      if (checked) stream = undefined;
      send({ msg, checked, x: performance.now(), value: globalThis.location?.origin ?? "" });
    };
    source.onopen = () => report("connection:open");
    source.onmessage = (event) => {
      if (source === stream) send({ msg: "event", value: event.data });
    };
    source.onerror = () => report("connection:error");
  };
}

export function patchTiles(node, { all, changes }) {
  if (all !== null) node.innerHTML = all;
  for (const { index, html } of changes) node.children[index].outerHTML = html;
}
// Held nodes survive replacement of the containing inspector. Wasm decides
// the order, lifetimes and exactly which tiles need to be written.
export function galleryHandles() {
  const groups = new Map();
  return ({ selector, plan }, root = document.querySelector(selector)) => {
    const old = groups.get(selector),
      next = new Map();
    if (plan.reset) root.replaceChildren();
    root.dataset.owner = plan.owner;
    for (const [index, row] of plan.rows.entries()) {
      let section;
      if (row.shell !== null) {
        section = document.createElement("section");
        section.className = "still-set";
        section.dataset.job = row.job;
        section.innerHTML = row.shell;
      } else section = old.get(row.job);
      next.set(row.job, section);
      if (root.children[index] !== section)
        root.insertBefore(section, root.children[index] ?? null);
      const [status, , tiles] = section.children;
      status.innerHTML = row.status;
      patchTiles(tiles, row.patch);
      for (const { index, pressed, words } of row.marks) {
        const button = tiles.children[index].querySelector("[data-candidate]");
        button.setAttribute("aria-pressed", String(pressed));
        button.querySelector("b").textContent = words;
      }
    }
    while (root.children.length > plan.rows.length) root.lastElementChild.remove();
    groups.set(selector, next);
  };
}

export function browser(video) {
  const buffers = new Map(),
    audio = new Map();
  let source,
    context,
    sound,
    decoded,
    pulse = 0;
  async function request({ url, body, ms, keepalive, method, cache }) {
    const response = await fetch(url, {
      cache,
      signal: AbortSignal.timeout(ms),
      keepalive,
      method: method || (body ? "POST" : "GET"),
      ...(body ? { body, headers: { "Content-Type": "application/json" } } : {}),
    });
    if (!response.ok) {
      const text = await response.text();
      const error = response.headers.get("content-type")?.includes("application/json")
        ? JSON.parse(text).error
        : text;
      throw Error(error || response.statusText);
    }
    return response;
  }
  function update(buffer, action) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error("Media Source update timed out")), 10000);
      buffer.onupdateend = () => {
        clearTimeout(timer);
        resolve();
      };
      buffer.onerror = () => {
        clearTimeout(timer);
        reject(Error("Media Source rejected the preview chunk"));
      };
      action();
    });
  }
  function silence() {
    pulse++;
    sound?.stop();
    sound = undefined;
  }
  const connect = eventStreams();
  let listening = false;
  video.addEventListener("volumechange", () => {
    if (video.muted) silence();
  });
  let wav, takeBuffer;
  const clocks = new Map();
  const drawGallery = galleryHandles();
  const host = {
    silence,
    gallery: (request) => drawGallery(request),
    interval({ msg, on, ms }, send) {
      if (on)
        clocks.set(
          msg,
          window.setInterval(() => send({ msg }), ms),
        );
      else {
        clearInterval(clocks.get(msg));
        clocks.delete(msg);
      }
    },
    number(selector) {
      return document.querySelector(selector)?.valueAsNumber ?? null;
    },
    fields({ text, number }) {
      const input = number && document.querySelector(number);
      return {
        text: document.querySelector(text).value,
        number: input && input.reportValidity() ? input.valueAsNumber : null,
      };
    },
    times() {
      const starts = Object.fromEntries(
        [...document.querySelectorAll("time[data-since]")].map((n) => [
          n.dataset.since,
          Date.parse(n.dataset.since),
        ]),
      );
      return { now: Date.now(), starts };
    },
    mediaReady({ selector, muted }) {
      const media = document.querySelector(selector);
      media.muted = muted;
      if (media.error) throw media.error;
      if (media.readyState >= media.HAVE_FUTURE_DATA) return;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(failed, 15000);
        function done() {
          clearTimeout(timer);
          media.removeEventListener("canplay", ready);
          media.removeEventListener("error", failed);
        }
        function ready() {
          done();
          resolve();
        }
        function failed() {
          done();
          reject(media.error ?? Error("Media load timed out"));
        }
        media.addEventListener("canplay", ready);
        media.addEventListener("error", failed);
      });
    },
    async playMedia({ selector, muted, rewind }) {
      const group = [...document.querySelectorAll(selector)];
      const play = async (media) => {
        let timer;
        try {
          await Promise.race([
            media.play(),
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(Error("Media playback timed out")), 15000);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      };
      for (const media of group) {
        media.muted = muted;
        if (rewind) media.currentTime = 0;
      }
      await Promise.all(group.map(play));
    },
    pauseMedia(selector) {
      for (const media of document.querySelectorAll(selector)) media.pause();
    },
    async playWav({ url, file, ms, start, duration, ended }, send) {
      const audio = (wav ??= new AudioContext());
      const chosen = file && document.querySelector(file).files[0];
      await audio.resume();
      if (!takeBuffer || chosen) {
        const raw = chosen || (await request({ url, ms }));
        const data = await audio.decodeAudioData(await raw.arrayBuffer());
        if (wav !== audio) return;
        takeBuffer = data;
      }
      if (wav !== audio) return;
      const source = audio.createBufferSource();
      source.buffer = takeBuffer;
      source.connect(audio.destination);
      source.onended = () => {
        if (wav === audio) send({ msg: ended });
      };
      source.start(0, start, duration);
    },
    suspendWav() {
      return wav?.suspend();
    },
    resumeWav() {
      return wav?.resume();
    },
    closeWav() {
      const audio = wav;
      wav = takeBuffer = undefined;
      return audio?.close();
    },
    async fetch(options) {
      return (await request({ ...options, cache: "no-store" })).json();
    },
    events({ url }, send) {
      if (!listening) {
        listening = true;
        window.addEventListener("pagehide", () => send({ msg: "pagehide" }), { once: true });
        window.addEventListener("blur", () => send({ msg: "blur" }));
      }
      connect(url, send);
    },
    calendar({ time, options }) {
      return new Date(time).toLocaleString(undefined, options);
    },
    now() {
      return performance.now();
    },
    recordingTime(iso) {
      return { now: performance.now(), age: Date.now() - Date.parse(iso) };
    },
    async open(codecs) {
      source = new MediaSource();
      const url = URL.createObjectURL(source);
      const opened = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Media Source open timed out")), 10000);
        source.addEventListener(
          "sourceopen",
          () => {
            clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
      video.src = url;
      await opened;
      URL.revokeObjectURL(url);
      for (const [track, codec] of Object.entries(codecs))
        buffers.set(track, source.addSourceBuffer(codec));
    },
    duration(seconds) {
      if (source.readyState === "open" && source.duration !== seconds) source.duration = seconds;
    },
    end() {
      if (source.readyState === "open") source.endOfStream();
    },
    async append(options) {
      const { track, n, start, end } = options;
      const bytes = await (await request(options)).arrayBuffer();
      const buffer = buffers.get(track);
      await update(buffer, () => {
        buffer.appendWindowStart = 0;
        buffer.appendWindowEnd = end;
        buffer.appendWindowStart = start;
        buffer.timestampOffset = start;
        buffer.appendBuffer(bytes);
      });
      if (track === "audio") audio.set(n, bytes);
    },
    async remove({ track, n, start, end }) {
      if (track === "audio") audio.delete(n);
      const buffer = buffers.get(track);
      await update(buffer, () => buffer.remove(start, end));
    },
    seek(seconds) {
      video.currentTime = seconds;
    },
    pause() {
      silence();
      video.pause();
    },
    async play(rate) {
      silence();
      video.playbackRate = rate;
      try {
        await video.play();
      } catch (e) {
        if (e.name !== "AbortError") throw e;
      }
    },
    mute(on) {
      video.muted = on;
    },
    full() {
      return video.requestFullscreen();
    },
    frame() {
      return new Promise((resolve) =>
        requestAnimationFrame((stamp) =>
          resolve({ stamp, time: video.currentTime, ended: video.ended }),
        ),
      );
    },
    async scrub({ n, start, duration }) {
      silence();
      const token = pulse,
        bytes = audio.get(n);
      if (video.muted || !bytes) return;
      try {
        context ??= new AudioContext({ latencyHint: "interactive" });
        if (context.state !== "running") await context.resume();
        if (token !== pulse) return;
        if (decoded?.bytes !== bytes) {
          const buffer = context.decodeAudioData(bytes.slice(0)).catch((error) => {
            if (decoded?.buffer === buffer) decoded = undefined;
            throw error;
          });
          decoded = { bytes, buffer };
        }
        const buffer = await decoded.buffer;
        if (token !== pulse || video.muted) return;
        sound = context.createBufferSource();
        sound.buffer = buffer;
        sound.connect(context.destination);
        sound.start(0, start, duration);
        return true;
      } catch (error) {
        if (token === pulse) throw error;
      }
    },
    canvas({ selector, bars, color }) {
      const target = document.querySelector(selector);
      if (!target) throw Error(`Missing canvas ${selector}`);
      const node =
        target instanceof HTMLCanvasElement
          ? target
          : (target.querySelector("canvas") ?? document.createElement("canvas"));
      if (target !== node) {
        node.width = bars.length;
        node.height = 40;
        target.append(node);
      }
      const ctx = node.getContext("2d");
      ctx.clearRect(0, 0, node.width, node.height);
      ctx.fillStyle = color
        ? getComputedStyle(document.body).getPropertyValue(color)
        : getComputedStyle(node.parentElement).color;
      bars.forEach((half, x) => {
        if (half) ctx.fillRect(x, node.height / 2 - half, 1, half * 2);
      });
    },
    capture({ selector, pointer }) {
      document.querySelector(selector).setPointerCapture(pointer);
    },
    selectPosition() {
      const input = document.activeElement;
      if (input instanceof HTMLInputElement && input.selectionStart === input.selectionEnd)
        input.select();
    },
    submitForm(selector) {
      document.querySelector(selector).requestSubmit();
    },
    clipboard(text) {
      return navigator.clipboard.writeText(text);
    },
    uuid() {
      return crypto.randomUUID();
    },
  };
  return host;
}
if (typeof window !== "undefined") {
  const { run } = await import("./page.js");
  await run(
    fetch("/blood/ui.wasm"),
    document.body,
    browser(document.querySelector("#monitor video")),
  );
}
