const $ = (id) => document.getElementById(id);
const STATES = ["open", "closed"];
const FILE_FORMAT = "custom-grab-cursor";
const MAX_IMAGE_CHARS = 400_000;
const MAX_RASTER = 384; // 128px at 3x display scaling

let customSets = [];
let ignored = [];
let hidden = []; // ids of cursors missing in the popup
let draft = newDraft();

function newDraft() {
  return { id: null, name: "", size: 32, open: null, closed: null };
}

function showMessage(text) {
  $("message").textContent = text;
  $("message").hidden = !text;
}

// --- Reading images ---

function toDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function loadImage(url) {
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    throw new Error("Firefox can't read this image.");
  }
  return img;
}

async function readSvg(file) {
  const root = new DOMParser().parseFromString(await file.text(), "image/svg+xml").documentElement;
  if (root.localName !== "svg") throw new Error("This is not a valid SVG file.");

  // Images need explicit dimensions.
  const box = (root.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
  const length = (name) => {
    const value = root.getAttribute(name) || "";
    return /^[\d.]+(px)?$/.test(value) ? parseFloat(value) : 0;
  };
  const width = length("width") || box[2];
  const height = length("height") || box[3];
  if (!(width > 0 && height > 0)) throw new Error("This SVG has no size. Add a width and height or a viewBox.");
  if (box.length !== 4) root.setAttribute("viewBox", `0 0 ${width} ${height}`);
  root.setAttribute("width", width);
  root.setAttribute("height", height);

  const image = await toDataUrl(new Blob([new XMLSerializer().serializeToString(root)], { type: "image/svg+xml" }));
  return { image, width, height, hot: null };
}

// CUR files store the click point in the directory entry of each size.
function curHotspot(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 22 || view.getUint16(2, true) !== 2) return null;
  const width = view.getUint8(6) || 256;
  const height = view.getUint8(7) || 256;
  const [x, y] = [view.getUint16(10, true), view.getUint16(12, true)];
  // Many files leave it at 0,0, which is never right for a hand.
  return x || y ? [x / width, y / height] : null;
}

async function readRaster(file) {
  const isCur = /\.cur$/i.test(file.name);
  const buffer = await file.arrayBuffer();
  const source = URL.createObjectURL(new Blob([buffer], { type: isCur ? "image/x-icon" : file.type }));
  try {
    const img = await loadImage(source);
    const factor = Math.min(1, MAX_RASTER / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * factor));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * factor));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    const relative = isCur ? curHotspot(buffer) : null;
    return {
      image: canvas.toDataURL("image/png"),
      width: canvas.width,
      height: canvas.height,
      hot: relative && [relative[0] * canvas.width, relative[1] * canvas.height]
    };
  } finally {
    URL.revokeObjectURL(source);
  }
}

// Firefox skips pixels when it shrinks an image a lot, so keep halved copies.
async function addLevels(hand) {
  if (!hand.image.startsWith("data:image/png")) return hand;
  let source = await loadImage(hand.image);
  let { width, height } = hand;
  const levels = [];
  while (Math.max(width, height) > 24) {
    width = Math.max(1, Math.round(width / 2));
    height = Math.max(1, Math.round(height / 2));
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    canvas.getContext("2d").drawImage(source, 0, 0, width, height);
    levels.push({ width, image: canvas.toDataURL("image/png") });
    source = canvas;
  }
  return { ...hand, levels };
}

// Visible area, so the cursor can be cropped.
async function visibleBox({ image, width, height }) {
  const img = await loadImage(image);
  const factor = 256 / Math.max(width, height);
  const w = Math.max(1, Math.round(width * factor));
  const h = Math.max(1, Math.round(height * factor));
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const context = canvas.getContext("2d");
  context.drawImage(img, 0, 0, w, h);
  const { data } = context.getImageData(0, 0, w, h);

  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 8) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1);
    }
  }
  if (x1 <= x0) throw new Error("This image is empty.");
  return [(x0 / w) * width, (y0 / h) * height, (x1 / w) * width, (y1 / h) * height];
}

async function readHand(file) {
  if (file.size > 5_000_000) throw new Error("This file is too large.");
  const isSvg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  const hand = await (isSvg ? readSvg(file) : readRaster(file));
  if (hand.image.length > MAX_IMAGE_CHARS) throw new Error("This image is too detailed for a cursor. Try a smaller file.");
  hand.box = await visibleBox(hand);
  return addLevels(hand);
}

// --- Editor ---

const round = (n) => Math.round(n * 100) / 100;

function setHotspot(state, x, y) {
  const hand = draft[state];
  hand.hot = [Math.max(0, Math.min(hand.width, x)), Math.max(0, Math.min(hand.height, y))];
  renderEditor();
}

async function chooseImage(state, file) {
  if (!file) return;
  const target = draft;
  try {
    const hand = await readHand(file);
    if (draft !== target) return;
    if (!hand.hot) {
      // Reuse the other hand's point if both share a canvas, so the hand doesn't jump.
      const other = draft[state === "open" ? "closed" : "open"];
      const sameCanvas = other?.width === hand.width && other?.height === hand.height;
      hand.hot = sameCanvas ? [...other.hot] : [(hand.box[0] + hand.box[2]) / 2, (hand.box[1] + hand.box[3]) / 2];
    }
    if (!draft.open && !draft.closed) {
      const size = Math.round(Math.max(hand.width, hand.height));
      draft.size = size >= 16 && size <= 64 ? size : 32;
    }
    draft[state] = hand;
    showMessage("");
    renderEditor();
  } catch (error) {
    showMessage(`${file.name}: ${error.message}`);
  }
}

function renderHand(fieldset) {
  const hand = draft[fieldset.dataset.state];
  const canvas = fieldset.querySelector(".canvas");
  const point = fieldset.querySelector(".point");
  point.hidden = !hand;
  if (!hand) {
    canvas.replaceChildren(Object.assign(document.createElement("span"), { className: "muted", textContent: "Drop an image" }));
    return;
  }

  let artwork = canvas.querySelector(".artwork");
  if (!artwork) {
    artwork = document.createElement("div");
    artwork.className = "artwork";
    artwork.append(document.createElement("img"), document.createElement("span"));
    artwork.lastChild.className = "marker";
    artwork.addEventListener("click", (e) => {
      const { width, height } = draft[fieldset.dataset.state];
      const r = artwork.getBoundingClientRect();
      setHotspot(fieldset.dataset.state, ((e.clientX - r.left) / r.width) * width, ((e.clientY - r.top) / r.height) * height);
    });
    canvas.replaceChildren(artwork);
  }

  const [img, marker] = artwork.children;
  const factor = 230 / Math.max(hand.width, hand.height);
  artwork.style.width = `${hand.width * factor}px`;
  artwork.style.height = `${hand.height * factor}px`;
  if (img.src !== hand.image) img.src = hand.image;
  marker.style.left = `${(hand.hot[0] / hand.width) * 100}%`;
  marker.style.top = `${(hand.hot[1] / hand.height) * 100}%`;

  const inputs = point.querySelectorAll("input");
  inputs.forEach((input, i) => { if (input !== document.activeElement) input.value = round(hand.hot[i]); });
}

function renderEditor() {
  document.querySelectorAll("fieldset").forEach(renderHand);
  if ($("name") !== document.activeElement) $("name").value = draft.name;
  if ($("nativeSize") !== document.activeElement) $("nativeSize").value = draft.size;

  const complete = Boolean(draft.open && draft.closed);
  const editing = customSets.some((set) => set.id === draft.id);
  $("export").hidden = $("delete").hidden = !editing;
  $("save").disabled = !complete;
  $("try").hidden = !complete;
  if (complete) {
    const preview = { set: "draft", custom: { ...draft, id: "draft" }, size: 100, shadow: true };
    $("try").style.cursor = buildCursor(preview, "open").css;
    $("try").dataset.closed = buildCursor(preview, "closed").css;
  }
}

function openEditor(set) {
  draft = set ? structuredClone(set) : newDraft();
  document.activeElement?.blur();
  showMessage("");
  renderList();
  renderEditor();
}

for (const fieldset of document.querySelectorAll("fieldset")) {
  const { state } = fieldset.dataset;
  const canvas = fieldset.querySelector(".canvas");

  fieldset.querySelector('input[type="file"]').addEventListener("change", (e) => {
    chooseImage(state, e.target.files[0]);
    e.target.value = "";
  });
  canvas.addEventListener("dragover", (e) => { e.preventDefault(); canvas.classList.add("over"); });
  canvas.addEventListener("dragleave", () => canvas.classList.remove("over"));
  canvas.addEventListener("drop", (e) => {
    e.preventDefault();
    canvas.classList.remove("over");
    chooseImage(state, e.dataTransfer.files[0]);
  });
  fieldset.querySelectorAll(".point input").forEach((input, i) => {
    input.addEventListener("input", () => {
      if (!Number.isFinite(input.valueAsNumber)) return;
      const point = [...draft[state].hot];
      point[i] = input.valueAsNumber;
      setHotspot(state, ...point);
    });
  });
}

$("name").addEventListener("input", (e) => { draft.name = e.target.value; });
$("nativeSize").addEventListener("input", (e) => {
  if (!e.target.validity.valid) return;
  draft.size = e.target.valueAsNumber;
  renderEditor();
});
$("new").addEventListener("click", () => openEditor(null));
$("export").addEventListener("click", () => exportSets([savedSet()], savedSet().name));
$("exportAll").addEventListener("click", () => exportSets(customSets, "grab cursors"));
$("delete").addEventListener("click", () => deleteSet(savedSet()));

$("try").addEventListener("pointerdown", (e) => {
  e.target.setPointerCapture(e.pointerId);
  e.target.style.cursor = e.target.dataset.closed;
});
$("try").addEventListener("lostpointercapture", renderEditor);

$("editor").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!draft.open || !draft.closed) return;
  const set = { ...draft, id: draft.id || `custom-${crypto.randomUUID()}`, name: draft.name.trim() || "My cursor" };
  const index = customSets.findIndex((s) => s.id === set.id);
  const next = index < 0 ? [...customSets, set] : customSets.with(index, set);
  if (await store({ customSets: next, set: set.id, custom: set })) {
    openEditor(set);
    showMessage("Saved. This cursor is now active.");
  }
});

// --- List ---

async function store(values) {
  try {
    await browser.storage.local.set(values);
  } catch (error) {
    showMessage(`Couldn't save: ${error.message}`);
    return false;
  }
  ({ customSets, ignored, hidden } = { customSets, ignored, hidden, ...values });
  return true;
}

const savedSet = () => customSets.find((set) => set.id === draft.id);

function listEntry(set, item) {
  item.className = "item";
  item.title = set.name;
  const thumb = Object.assign(document.createElement("span"), { className: "thumb" });
  thumb.append(previewImage(set, "open", 32).img);
  item.append(thumb, Object.assign(document.createElement("span"), { className: "label", textContent: set.name }));

  const off = hidden.includes(set.id);
  const title = off ? "Show in the popup" : "Hide from the popup";
  const toggle = Object.assign(document.createElement("button"), { type: "button", className: "quiet", textContent: off ? "Show" : "Hide", title });
  toggle.setAttribute("aria-label", `${title}: ${set.name}`);
  toggle.addEventListener("click", async () => {
    if (await store({ hidden: off ? hidden.filter((id) => id !== set.id) : [...hidden, set.id] })) renderList();
  });

  const entry = document.createElement("div");
  entry.className = off ? "entry off" : "entry";
  entry.append(item, toggle);
  return entry;
}

function renderList() {
  $("exportAll").hidden = !customSets.length;
  $("list").replaceChildren(...customSets.map((set) => {
    const item = Object.assign(document.createElement("button"), { type: "button" });
    item.setAttribute("aria-current", set.id === draft.id);
    item.addEventListener("click", () => openEditor(set));
    return listEntry(set, item);
  }));
  $("builtins").replaceChildren(...BUILTIN_SETS.map((set) => listEntry(set, document.createElement("div"))));
}

async function deleteSet(set) {
  if (!confirm(`Delete "${set.name}"?`)) return;
  const values = { customSets: customSets.filter((s) => s.id !== set.id), hidden: hidden.filter((id) => id !== set.id) };
  const active = await browser.storage.local.get({ set: DEFAULT_SETTINGS.set });
  if (active.set === set.id) Object.assign(values, { set: DEFAULT_SETTINGS.set, custom: null });
  if (await store(values)) openEditor(null);
}

// --- Ignored sites ---

function renderSites() {
  $("sites").replaceChildren(...ignored.map((site) => {
    const item = document.createElement("li");
    const remove = Object.assign(document.createElement("button"), { type: "button", className: "quiet", textContent: "Remove" });
    remove.setAttribute("aria-label", `Remove ${site}`);
    remove.addEventListener("click", () => store({ ignored: ignored.filter((s) => s !== site) }));
    item.append(Object.assign(document.createElement("span"), { textContent: site, title: site }), remove);
    return item;
  }));
}

$("siteInput").addEventListener("input", (e) => e.target.setCustomValidity(""));
$("addSite").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("siteInput");
  const text = input.value.trim();
  if (!text) return;
  const site = siteOf(text.includes("://") ? text : `https://${text}`);
  if (!site) {
    input.setCustomValidity("Enter a site like example.com.");
    input.reportValidity();
    return;
  }
  input.value = "";
  store({ ignored: [...new Set([...ignored, site])].sort() });
});

// Also changes from the popup.
browser.storage.onChanged.addListener(({ ignored: change }, area) => {
  if (area !== "local" || !change) return;
  ignored = change.newValue ?? [];
  renderSites();
});

// --- Files ---

function exportSets(sets, name) {
  const json = JSON.stringify({ format: FILE_FORMAT, version: 1, sets: sets.map(({ id, ...set }) => set) },
    (key, value) => (key === "levels" ? undefined : value));
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  link.download = `${name.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "cursor"}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

// Imported data ends up in SVG markup, so only known fields and strict values pass.
function parseHand(hand) {
  const number = (n, min, max) => {
    if (!Number.isFinite(n) || n < min || n > max) throw new Error("invalid number");
    return n;
  };
  if (typeof hand?.image !== "string" || hand.image.length > MAX_IMAGE_CHARS ||
      !/^data:image\/(png|svg\+xml);base64,[A-Za-z0-9+/]+=*$/.test(hand.image)) throw new Error("invalid image");
  const width = number(hand.width, 1, 10_000);
  const height = number(hand.height, 1, 10_000);
  const [x0, y0, x1, y1] = hand.box;
  const box = [number(x0, 0, width), number(y0, 0, height), number(x1, x0, width), number(y1, y0, height)];
  return { image: hand.image, width, height, hot: [number(hand.hot[0], 0, width), number(hand.hot[1], 0, height)], box };
}

function parseSets(text) {
  const data = JSON.parse(text);
  if (data?.format !== FILE_FORMAT || !Array.isArray(data.sets) || !data.sets.length) throw new Error("wrong format");
  return data.sets.map((set) => {
    if (typeof set?.name !== "string" || !(set.size >= 8 && set.size <= 128)) throw new Error("invalid set");
    return {
      id: `custom-${crypto.randomUUID()}`,
      name: set.name.slice(0, 40) || "Imported cursor",
      size: Number(set.size),
      open: parseHand(set.open),
      closed: parseHand(set.closed)
    };
  });
}

$("importFile").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  let sets;
  try {
    sets = parseSets(await file.text());
    await Promise.all(sets.flatMap((set) => STATES.map(async (state) => {
      await loadImage(set[state].image);
      set[state] = await addLevels(set[state]);
    })));
  } catch {
    showMessage(`${file.name} is not a valid cursor file.`);
    return;
  }
  if (await store({ customSets: [...customSets, ...sets], set: sets[0].id, custom: sets[0] })) {
    openEditor(sets[0]);
    showMessage(sets.length === 1 ? "Imported. This cursor is now active." : `Imported ${sets.length} cursors. "${sets[0].name}" is now active.`);
  }
});

browser.storage.local.get({ customSets: [], ignored: [], hidden: [] }).then((stored) => {
  ({ customSets, ignored, hidden } = stored);
  renderSites();
  renderList();
  renderEditor();
});
