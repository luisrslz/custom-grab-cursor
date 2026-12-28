const $ = (id) => document.getElementById(id);
let settings = { ...DEFAULT_SETTINGS };
let pressed = false;
let site = ""; // of the current tab

function addSwatch(set) {
  const label = document.createElement("label");
  label.className = "set";
  label.title = set.name;
  const input = Object.assign(document.createElement("input"), { type: "radio", name: "set", value: set.id });
  input.setAttribute("aria-label", set.name);
  input.addEventListener("change", () => save({ set: set.id, custom: set.scale ? null : set }));
  label.append(input, previewImage(set, "open", 38).img);
  $("manage").before(label);
}

function renderHand() {
  const { img, x, y } = previewImage(activeSet(settings), pressed ? "closed" : "open", 64);
  img.style.left = `${-x}px`;
  img.style.top = `${-y}px`;
  $("hand").replaceChildren(img);

  const state = pressed ? "closed" : "open";
  $("field").style.cursor = settings.enabled ? buildCursor(settings, state).css : pressed ? "grabbing" : "grab";
}

function render() {
  const set = activeSet(settings);
  $("main").classList.toggle("off", !settings.enabled);
  for (const id of ["enabled", "shadow", "draggables"]) $(id).checked = settings[id];
  for (const input of document.getElementsByName("set")) input.checked = input.value === set.id;
  $("setName").textContent = set.name;

  const entry = settings.ignored.find((e) => covers(e, site));
  $("ignoreRow").hidden = !site;
  $("ignore").checked = Boolean(entry);
  $("site").textContent = entry ?? site;

  $("size").value = settings.size;
  $("sizeText").textContent = `${settings.size}%`;
  const { width, height } = buildCursor(settings, "open");
  $("edgeHint").hidden = Math.max(width, height) <= 32;
  renderHand();
}

function save(values) {
  Object.assign(settings, values);
  render();
  browser.storage.local.set(values);
}

for (const id of ["enabled", "shadow", "draggables"]) {
  $(id).addEventListener("change", (e) => save({ [id]: e.target.checked }));
}
$("size").addEventListener("input", (e) => save({ size: Number(e.target.value) }));
$("native").addEventListener("click", () => save({ size: 100 }));
$("ignore").addEventListener("change", (e) => {
  const others = settings.ignored.filter((entry) => !covers(entry, site));
  save({ ignored: e.target.checked ? [...others, site].sort() : others });
});
for (const id of ["options", "manage"]) {
  $(id).addEventListener("click", async () => {
    await browser.runtime.openOptionsPage();
    window.close();
  });
}

// Test area
const field = $("field");
field.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  field.setPointerCapture(e.pointerId);
  pressed = true;
  renderHand();
});
field.addEventListener("lostpointercapture", () => { pressed = false; renderHand(); });

Promise.all([
  browser.storage.local.get({ ...DEFAULT_SETTINGS, customSets: [], hidden: [] }),
  browser.tabs.query({ active: true, currentWindow: true })
]).then(([{ customSets, hidden, ...stored }, [tab]]) => {
  settings = stored;
  site = siteOf(tab?.url);
  // Imported sets first, they are the ones people came for.
  for (const set of [...customSets, ...BUILTIN_SETS]) if (!hidden.includes(set.id)) addSwatch(set);
  render();
  document.querySelector("input[name=set]:checked")?.parentElement.scrollIntoView({ block: "nearest" });
});
