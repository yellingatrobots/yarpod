// The hands of a Blood program in the page: it carries out what `web.Page.draw` found and tells the program
// what happened. It decides nothing. This and what a page adds to `window.host` is all its JavaScript.
const SVG = new Set([
  "svg",
  "g",
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "ellipse",
  "text",
  "tspan",
  "defs",
  "linearGradient",
  "radialGradient",
  "stop",
  "clipPath",
  "mask",
  "use",
]);
// What the user changes is a property; the attribute is only where it starts.
const LIVE = new Set(["value", "checked", "selected", "open", "muted", "disabled", "readOnly"]);

export async function run(source, root, host = {}) {
  const nodes = new Map([[1, root]]);
  const heard = new WeakMap();
  const bindings = new Set();
  let current;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let wasm;
  let id;
  let queue = [];
  let answering = false;

  const send = (facts) => {
    queue.push(facts);
    if (answering) return;
    answering = true;
    try {
      while (queue.length > 0) {
        const bytes = encoder.encode(JSON.stringify(queue.shift()));
        const at = wasm.blood_alloc(bytes.length, 16) >>> 0;
        if (at === 0) throw new Error("the program has no memory left");
        new Uint8Array(wasm.memory.buffer, at, bytes.length).set(bytes);
        wasm.page_event(id, at, bytes.length);
        wasm.blood_free(at, bytes.length);
      }
    } finally {
      answering = false;
    }
  };

  const listener = (event) => {
    const msg = heard.get(event.currentTarget)?.get(event.type);
    if (msg === undefined) return;
    if (event.type === "submit") event.preventDefault();
    if (event.type === "pointermove" && !event.buttons) return;
    const t = event.target;
    const path = event
      .composedPath()
      .filter((n) => n instanceof Element)
      .map((n) => {
        const { left, width, top, height } = n.getBoundingClientRect();
        return {
          id: n.id,
          index: n.parentElement ? Array.prototype.indexOf.call(n.parentElement.children, n) : 0,
          tag: n.localName,
          name: n.getAttribute("name") ?? "",
          kind: n.type ?? "",
          css: n.getAttribute("class") ?? "",
          data: { ...n.dataset },
          left,
          top,
          width,
          height,
          editable: !!n.isContentEditable,
        };
      });
    current = event;
    try {
      send({
        path,
        repeat: !!event.repeat,
        delta: event.deltaY ?? 0,
        units: event.deltaMode ?? 0,
        hit:
          event instanceof PointerEvent
            ? document.elementFromPoint(event.clientX, event.clientY)?.dataset
            : undefined,
        pointer: event.pointerId ?? 0,
        button: event.button ?? 0,
        msg,
        value: t.type === "file" ? (t.files[0]?.name ?? "") : String(t.value ?? ""),
        checked: event.type === "toggle" ? t.open === true : t.checked === true,
        key: event.key ?? "",
        ctrl: event.ctrlKey === true,
        shift: event.shiftKey === true,
        meta: event.metaKey === true,
        alt: event.altKey === true,
        x: event.clientX ?? 0,
        y: event.clientY ?? 0,
      });
    } finally {
      current = undefined;
    }
  };

  // A file selection cannot be reconstructed from a text value. Transfer
  // the browser's FileList only while the same keyed picker is on screen.
  const fileKeys = new WeakMap();
  const set = (node, name, value) => {
    if (name === ".styledHTML") {
      const files = new Map();
      for (const input of node.querySelectorAll('input[type="file"]')) {
        if (fileKeys.has(input)) files.set(fileKeys.get(input), input.files);
      }
      node.innerHTML = value;
      for (const input of node.querySelectorAll('input[type="file"][data-file-key]')) {
        const key = input.dataset.fileKey;
        input.removeAttribute("data-file-key");
        fileKeys.set(input, key);
        if (files.has(key)) input.files = files.get(key);
      }
      for (const child of node.querySelectorAll("[data-live-value]")) {
        child.value = child.dataset.liveValue;
        child.removeAttribute("data-live-value");
      }
      for (const child of node.querySelectorAll("[data-live-checked]")) {
        child.checked = child.dataset.liveChecked === "true";
        child.removeAttribute("data-live-checked");
      }
      for (const child of node.querySelectorAll("[data-css]")) {
        child.style.cssText = child.dataset.css;
        child.removeAttribute("data-css");
      }
      return;
    }
    if (name.startsWith(".class.")) {
      node.classList.toggle(name.slice(7), value === "true");
      return;
    }
    if (name === ".style.cssText") {
      node.style.cssText = value;
      return;
    }
    if (name.startsWith(".style.")) {
      node.style.setProperty(name.slice(7), value);
      return;
    }
    if (name.startsWith(".")) {
      const key = name.slice(1);
      const next = typeof node[key] === "boolean" ? value === "true" : value;
      if (node[key] !== next) node[key] = next;
      return;
    }
    if (LIVE.has(name) && name in node) {
      const next = typeof node[name] === "boolean" ? true : value;
      // Writing the same text again would send the cursor to the end.
      if (node[name] !== next) node[name] = next;
      if (typeof node[name] !== "boolean") return;
    }
    node.setAttribute(name, value);
  };
  const carryOut = {
    Create: ({ id, tag }) =>
      nodes.set(
        id,
        SVG.has(tag)
          ? document.createElementNS("http://www.w3.org/2000/svg", tag)
          : document.createElement(tag),
      ),
    Bind: ({ id, selector }) => {
      const node = document.querySelector(selector);
      if (!node) throw Error(`Missing template node ${selector}`);
      bindings.add(id);
      nodes.set(id, node);
    },
    Text: ({ id, value }) => nodes.set(id, document.createTextNode(value)),
    SetText: ({ id, value }) => {
      nodes.get(id).data = value;
    },
    Set: ({ id, name, value }) => set(nodes.get(id), name, value),
    Unset: ({ id, name }) => {
      const node = nodes.get(id);
      if (name.startsWith(".")) {
        set(node, name, "");
        return;
      }
      if (LIVE.has(name) && typeof node[name] === "boolean") node[name] = false;
      node.removeAttribute(name);
    },
    Listen: ({ id, event, msg }) => {
      const node = nodes.get(id);
      if (!heard.has(node)) heard.set(node, new Map());
      if (!heard.get(node).has(event)) node.addEventListener(event, listener);
      heard.get(node).set(event, msg);
    },
    Unlisten: ({ id, event }) => {
      const node = nodes.get(id);
      heard.get(node).delete(event);
      node.removeEventListener(event, listener);
    },
    Insert: ({ parent, id, before }) =>
      nodes.get(parent).insertBefore(nodes.get(id), before === 0 ? null : nodes.get(before)),
    Remove: ({ id }) => {
      const gone = nodes.get(id);
      if (bindings.delete(id)) {
        for (const name of heard.get(gone)?.keys() ?? []) gone.removeEventListener(name, listener);
        heard.delete(gone);
        nodes.delete(id);
        return;
      }
      gone.remove();
      // Its descendants are not named again: an id is never given out twice.
      for (const [key, node] of nodes) if (gone.contains(node)) nodes.delete(key);
    },
  };
  const askFor = {
    Host: async ({ name, body, then }) => {
      let answer;
      try {
        answer = await host[name](JSON.parse(body), send);
      } catch (error) {
        if (!then) throw error;
        send({
          msg: then,
          value: String(error?.message ?? error),
          ok: false,
          disconnected: error instanceof TypeError || error instanceof DOMException,
        });
        return;
      }
      if (then) send({ msg: then, value: JSON.stringify(answer) });
    },
    After: ({ ms, then }) => void setTimeout(() => send({ msg: then }), ms),
    Call: ({ id, method }) => document.getElementById(id)?.[method](),
    Store: ({ key, value }) => localStorage.setItem(key, value),
    Prefix: ({ selector, html }) =>
      document.querySelectorAll(selector).forEach((n) => n.insertAdjacentHTML("afterbegin", html)),
    Measure: ({ selector, then }) =>
      queueMicrotask(() =>
        send({ msg: then, x: document.querySelector(selector)?.clientWidth ?? 0 }),
      ),
    ObserveSize: ({ selector, then }) => {
      const target = document.querySelector(selector);
      new ResizeObserver(() =>
        send({ msg: then, x: target.clientWidth, y: target.clientHeight }),
      ).observe(target);
    },
    Scroll: ({ selector, block }) =>
      document.querySelector(selector)?.scrollIntoView({ block, inline: "nearest" }),
    Reflect: ({ selector, name, value }) =>
      document.querySelectorAll(selector).forEach((n) => set(n, name, value)),
    Clear: ({ selector }) => document.querySelectorAll(selector).forEach((n) => n.remove()),
    Reveal: ({ selector, area, top, bottom, fraction }) => {
      const target = document.querySelector(selector),
        pane = document.querySelector(area);
      if (!target || !pane?.clientHeight) return;
      const r = target.getBoundingClientRect(),
        box = pane.getBoundingClientRect();
      if (r.top < box.top + top || r.bottom > box.bottom - bottom)
        pane.scrollTop += r.top - box.top - pane.clientHeight * fraction;
    },
    Prevent: () => current?.preventDefault(),
    Focus: ({ selector }) => document.querySelector(selector)?.focus(),
    Blur: () => document.activeElement?.blur(),
  };
  const each = (table, list) => {
    for (const item of list) {
      if (typeof item === "string") table[item]();
      else {
        const [name] = Object.keys(item);
        table[name](item[name]);
      }
    }
  };

  const imports = {
    env: {
      web_answer(at, length) {
        const { ops, asks } = JSON.parse(
          decoder.decode(new Uint8Array(wasm.memory.buffer, at >>> 0, length >>> 0)),
        );
        each(carryOut, ops);
        each(askFor, asks);
      },
    },
  };
  const { instance } = await WebAssembly.instantiateStreaming(source, imports);
  wasm = instance.exports;
  wasm.__wasm_call_ctors?.();
  id = wasm.page_start();
  return { send, nodes: () => nodes.size };
}
