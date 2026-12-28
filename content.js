// Overrides the cursor of the hovered element if the page sets grab/grabbing.
// Restored on leave.

(() => {
  let settings = null;
  let cursors = null;
  let site = null;    // of the tab, also inside frames
  let ignored = true; // until the site is known
  let density = null; // screen scaling without page zoom, which cursors ignore

  let marked = null; // { el, value, priority, hadStyle, applied }
  let last = null;   // { el, x, y }
  let lastCheck = 0;
  let pressed = false;

  function restore() {
    if (!marked) return;
    const { el, value, priority, hadStyle, applied } = marked;
    marked = null;
    // Keep the value if the page changed it meanwhile.
    if (el.style.getPropertyValue("cursor") !== applied) return;
    if (value) el.style.setProperty("cursor", value, priority);
    else el.style.removeProperty("cursor");
    if (!hadStyle && !el.getAttribute("style")) el.removeAttribute("style");
  }

  function apply(el, state) {
    const { style } = el;
    marked = {
      el,
      value: style.getPropertyValue("cursor"),
      priority: style.getPropertyPriority("cursor"),
      hadStyle: el.hasAttribute("style")
    };
    style.setProperty("cursor", cursors[state].css, "important");
    marked.applied = style.getPropertyValue("cursor");
  }

  function stateFromCss(cursor) {
    // Some sites use their own images, e.g. openhand.cur on Google Maps.
    if (/grabbing$/.test(cursor) || /closed_?hand[^"]*\.(cur|png|svg)/i.test(cursor)) return "closed";
    if (/grab$/.test(cursor) || /open_?hand[^"]*\.(cur|png|svg)/i.test(cursor)) return "open";
    return null;
  }

  function stateFromElement(el, cursor, x, y) {
    // lichess pieces ignore the pointer, the target is always the board.
    const board = el.closest("cg-board");
    if (board) {
      if (board.querySelector("piece.dragging")) return "closed";
      const onPiece = [...board.querySelectorAll("piece:not(.ghost, .fading)")].some((piece) => {
        const r = piece.getBoundingClientRect();
        return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
      });
      return onPiece ? (pressed ? "closed" : "open") : null;
    }
    if ((cursor === "auto" || cursor === "default") && el.closest('[draggable="true"]')) {
      return pressed ? "closed" : "open";
    }
    return null;
  }

  function check() {
    lastCheck = performance.now();
    restore();
    if (!settings?.enabled || ignored || !last?.el.isConnected) return;
    const { el, x, y } = last;
    const { cursor } = getComputedStyle(el);
    const state = stateFromCss(cursor) || (settings.draggables && stateFromElement(el, cursor, x, y));
    if (state) apply(el, state);
  }

  function onPointer(event) {
    if (event.pointerType === "touch") return;
    const el = event.composedPath()[0];
    if (!(el instanceof Element) || !el.style) return;

    const wasPressed = pressed;
    pressed = (event.buttons & 1) === 1;
    const changed = el !== last?.el || pressed !== wasPressed;
    last = { el, x: event.clientX, y: event.clientY };

    if (changed) {
      check();
      // Pages often react after this event, some with a delay.
      requestAnimationFrame(check);
      if (pressed !== wasPressed) for (const ms of [80, 250]) setTimeout(check, ms);
    } else if (performance.now() - lastCheck > (el.closest("cg-board") ? 30 : 150)) {
      check();
    }
  }

  function leave() {
    restore();
    last = null;
    pressed = false;
  }

  for (const type of ["pointerover", "pointermove", "pointerdown", "pointerup"]) {
    window.addEventListener(type, onPointer, { capture: true, passive: true });
  }
  window.addEventListener("pointercancel", leave, true);
  window.addEventListener("pointerout", (e) => { if (!e.relatedTarget) leave(); }, true);

  const askTab = () => browser.runtime.sendMessage("tab").catch(() => ({ url: "", zoom: 1 }));

  async function tabSite() {
    try {
      return siteOf(top.location.href);
    } catch {
      return siteOf((await askTab()).url);
    }
  }

  function buildCursors() {
    const [open, closed] = ["open", "closed"].map((state) => buildCursor(settings, state, density ?? devicePixelRatio));
    cursors = { open, closed };
  }

  async function update(values) {
    settings = { ...DEFAULT_SETTINGS, ...settings, ...values };
    buildCursors();
    if (settings.ignored.length) site ??= await tabSite();
    ignored = settings.ignored.some((entry) => covers(entry, site));
    check();

    // Only images with several sizes depend on it.
    if (density || !activeSet(settings).open.levels) return;
    const { zoom } = await askTab();
    density = devicePixelRatio / zoom;
    buildCursors();
    check();
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const known = Object.entries(changes).filter(([key]) => key in DEFAULT_SETTINGS);
    if (known.length) update(Object.fromEntries(known.map(([key, c]) => [key, c.newValue ?? DEFAULT_SETTINGS[key]])));
  });
  browser.storage.local.get(DEFAULT_SETTINGS).then(update);
})();
