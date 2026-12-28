// Hand outlines on a 32x32 grid, one closed contour each.
const HANDS = {
  open: {
    path: "M7.51 20L5.27 16.75A1.5 1.5 0 0 1 7.73 15.05L8.93 16.77C9.5 17.59 9.99 17.58 9.79 16.6L8.43 9.9A1.5 1.5 0 0 1 11.37 9.3L12.77 16.2C12.89 16.79 13.69 16.8 13.66 16.2L13.2 7.18A1.5 1.5 0 0 1 16.2 7.02L16.65 16C16.68 16.6 17.52 16.6 17.55 16L18 7.72A1.5 1.5 0 0 1 21 7.88L20.53 16.4C20.5 17 21.16 16.98 21.3 16.4L22.64 10.94A1.5 1.5 0 0 1 25.56 11.66L24.1 17.6C22.86 22.65 21.3 26.3 16.7 26.3C12.9 26.3 9.45 22.8 7.51 20Z",
    box: [3.8, 4.3, 26.9, 27.6]
  },
  closed: {
    path: "M7.58 20L7.07 19.25A1.5 1.5 0 0 1 9.53 17.55L9.59 17.63C9.99 18.2 9.95 17.6 9.88 16.9L9.61 14.15A1.5 1.5 0 0 1 12.59 13.85L12.83 16.2C12.89 16.8 13.69 16.8 13.68 16.2L13.6 12.84A1.5 1.5 0 0 1 16.6 12.76L16.68 16C16.69 16.6 17.51 16.6 17.52 16L17.6 12.96A1.5 1.5 0 0 1 20.6 13.04L20.52 16.4C20.5 17 21.19 17 21.25 16.4L21.41 14.57A1.5 1.5 0 0 1 24.39 14.83L24.15 17.6C23.7 22.78 21.3 26.3 16.7 26.3C12.9 26.3 9.52 22.8 7.58 20Z",
    box: [5.5, 10, 25.7, 27.6]
  }
};

function drawHand(state, fill, line) {
  const { path, box } = HANDS[state];
  const art = `<path d="${path}" fill="${fill}" stroke="${line}" stroke-width="2.4" stroke-linejoin="round" paint-order="stroke"/>`;
  return { hot: [16, 17], box, art };
}

// scale: artwork units to CSS px at 100%
// hot: click point, box: visible area [x0, y0, x1, y1], in artwork units
const BUILTIN_SETS = [
  ["light", "Light", "#fff", "#16181a"],
  ["dark", "Dark", "#16181a", "#fff"],
  ["yellow", "Yellow", "#ffd84d", "#16181a"],
  ["pink", "Pink", "#ff8fb8", "#16181a"]
].map(([id, name, fill, line]) => ({
  id, name, scale: 0.8,
  open: drawHand("open", fill, line),
  closed: drawHand("closed", fill, line)
}));

const DEFAULT_SETTINGS = {
  enabled: true,
  set: "light",
  custom: null,     // copy of the selected imported set
  size: 100,        // percent of native size
  shadow: true,
  draggables: true, // draggable elements without a grab cursor
  ignored: []       // host names, subdomains included
};

const MAX_CURSOR = 128; // Firefox ignores larger cursors

// Host name of a web address without "www.", empty for other pages.
function siteOf(url) {
  const { protocol, hostname } = URL.parse(url) ?? {};
  return /^https?:$/.test(protocol) ? hostname.replace(/^www\./, "") : "";
}

const covers = (entry, site) => site === entry || site.endsWith(`.${entry}`);

function activeSet({ set, custom }) {
  if (custom?.id === set) return custom;
  return BUILTIN_SETS.find((s) => s.id === set) || BUILTIN_SETS[0];
}

// density: device pixels per CSS pixel
function buildCursor(settings, state, density = devicePixelRatio) {
  const set = activeSet(settings);
  const hand = set[state];
  const [hx, hy] = hand.hot;
  // Keep the click point inside the image.
  const x0 = Math.min(hand.box[0], hx);
  const y0 = Math.min(hand.box[1], hy);
  const x1 = Math.max(hand.box[2], hx + 1);
  const y1 = Math.max(hand.box[3], hy + 1);

  const base = set.scale ?? set.size / Math.max(hand.width, hand.height);
  const pad = settings.shadow ? { side: 2.5, top: 1.5, bottom: 3.5 } : { side: 0, top: 0, bottom: 0 };
  const extent = Math.max((x1 - x0) * base + 2 * pad.side, (y1 - y0) * base + pad.top + pad.bottom);
  const zoom = Math.min(settings.size / 100, (MAX_CURSOR - 2) / extent);
  const scale = base * zoom;

  // Cropped tightly: Firefox hides cursors over 32px near the window edge.
  // Whole-pixel hotspot, otherwise the hand jumps when grabbing.
  const left = Math.ceil((hx - x0) * scale + pad.side * zoom);
  const top = Math.ceil((hy - y0) * scale + pad.top * zoom);
  const width = left + Math.ceil((x1 - hx) * scale + pad.side * zoom);
  const height = top + Math.ceil((y1 - hy) * scale + pad.bottom * zoom);

  const defs = settings.shadow
    ? `<filter id="s" filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}" color-interpolation-filters="sRGB">` +
      `<feDropShadow dx="0" dy="${zoom}" stdDeviation="${zoom}" flood-color="#000" flood-opacity=".45"/></filter>`
    : "";
  // Some headroom, an exact match gets blurry.
  const image = hand.levels?.findLast((level) => level.width >= hand.width * scale * density * 1.4)?.image ?? hand.image;
  const art = hand.art ?? `<image href="${image}" width="${hand.width}" height="${hand.height}" preserveAspectRatio="none"/>`;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${defs}` +
    `<g${settings.shadow ? ' filter="url(#s)"' : ""}>` +
    `<g transform="translate(${left} ${top}) scale(${scale}) translate(${-hx} ${-hy})">${art}</g></g></svg>`;

  const url = `data:image/svg+xml,${encodeURIComponent(svg).replace(/[()']/g, (c) => "%" + c.charCodeAt(0).toString(16))}`;
  return { url, width, height, x: left, y: top, css: `url("${url}") ${left} ${top}, ${state === "open" ? "grab" : "grabbing"}` };
}

// One hand of a set as <img>, `height` is the height of the taller hand.
function previewImage(set, state, height) {
  const options = { set: set.id, custom: set.scale ? null : set, shadow: true };
  const native = ["open", "closed"].map((s) => buildCursor({ ...options, size: 100 }, s));
  const size = (height / Math.max(...native.flatMap((c) => [c.width, c.height]))) * 100;
  const cursor = buildCursor({ ...options, size }, state);
  const img = Object.assign(document.createElement("img"), { src: cursor.url, width: cursor.width, height: cursor.height, alt: "" });
  return { img, x: cursor.x, y: cursor.y };
}
