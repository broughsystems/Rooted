/* Settings page, generated from UNSCROLL_SCHEMA.
   Settings live in storage.sync (see schema.js). */
let settings = {};

const $ = s => document.querySelector(s);
const allItems = Object.values(UNSCROLL_SCHEMA).flatMap(site => site.sections.flatMap(s => s.items));
const byKey = Object.fromEntries(allItems.map(i => [i.key, i]));
const siteOf = key => Object.values(UNSCROLL_SCHEMA).find(s => key.startsWith(s.prefix));
const isPopup = location.search.includes("popup");
// html.popup / html.mobile classes are set early by init.js

async function load() {
  const stored = await unscrollLoadSettings();
  settings = Object.assign(unscrollDefaults(), stored || {});
  // Locks were removed in 1.3.0; clear any left over from older versions.
  try { browser.storage.local.remove("locks").catch(() => {}); } catch {}
  // Persist defaults on first run so content scripts and this page agree.
  if (!stored) await unscrollSaveSettings(settings);
}

const save = () => unscrollSaveSettings(settings);

function flash(msg) {
  const el = $("#status");
  el.textContent = msg;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => (el.textContent = ""), 1800);
}

// ---------- rendering -------------------------------------------------------
// Top row: one tab per group (e.g. Distraction control) or standalone site
// (Video speed, Volume). A group's tab shows a second row with its sites.
const topOf = id => UNSCROLL_SCHEMA[id].group ? "group-" + UNSCROLL_SCHEMA[id].group : id;
const lastSub = {};
function lastInGroup(group) {
  let id = lastSub[group] || null;
  if (!id) try { id = localStorage.getItem("unscroll-sub-" + group); } catch {}
  if (id && UNSCROLL_SCHEMA[id]?.group === group) return id;
  return Object.keys(UNSCROLL_SCHEMA).find(k => UNSCROLL_SCHEMA[k].group === group);
}
function buildTabs() {
  const nav = $("#tabs");
  const sub = $("#subtabs");
  const panels = $("#panels");
  let saved = "youtube";
  try { saved = localStorage.getItem("unscroll-tab") || "youtube"; } catch {}

  const tabButton = (text, top, onclick) => {
    const b = document.createElement("button");
    b.textContent = text;
    b.setAttribute("role", "tab");
    b.dataset.top = top;
    b.onclick = onclick;
    return b;
  };
  const addedGroups = new Set();
  for (const [id, site] of Object.entries(UNSCROLL_SCHEMA)) {
    if (site.group) {
      if (!addedGroups.has(site.group)) {
        addedGroups.add(site.group);
        const g = site.group;
        nav.appendChild(tabButton(UNSCROLL_GROUPS[g]?.title || g, "group-" + g, () => selectTab(lastInGroup(g))));
      }
      const sb = tabButton(site.title, "group-" + site.group, () => selectTab(id));
      sb.dataset.panel = id;
      sub.appendChild(sb);
    } else {
      const tb = tabButton(site.title, id, () => selectTab(id));
      tb.dataset.panel = id;
      nav.appendChild(tb);
    }

    const panel = document.createElement("div");
    panel.id = "panel-" + id;
    panel.setAttribute("role", "tabpanel");
    const banner = document.createElement("div");
    banner.className = "off-banner";
    banner.dataset.prefix = site.prefix;
    const msg = document.createElement("span");
    msg.textContent = `Rooted is switched off for ${site.title}. None of these settings are active.`;
    const btn = document.createElement("button");
    btn.textContent = "Turn on";
    btn.onclick = () => change(site.prefix + "enabled", true);
    banner.append(msg, btn);
    panel.appendChild(banner);
    for (const sec of site.sections) panel.appendChild(buildSection(sec));
    panels.appendChild(panel);
  }
  selectTab(UNSCROLL_SCHEMA[saved] ? saved : "youtube");
}

// The menu remembers the open tab and how far down each tab was scrolled.
const scroller = () => document.documentElement.classList.contains("popup")
  ? document.querySelector("main") : document.scrollingElement;
let currentTab = null;
function scrollMemory() {
  try { return JSON.parse(localStorage.getItem("unscroll-scroll")) || {}; } catch { return {}; }
}
function rememberScroll() {
  if (!currentTab) return;
  const mem = scrollMemory();
  mem[currentTab] = Math.round(scroller().scrollTop);
  try { localStorage.setItem("unscroll-scroll", JSON.stringify(mem)); } catch {}
}
function selectTab(id) {
  rememberScroll();
  try { localStorage.setItem("unscroll-tab", id); } catch {}
  const top = topOf(id);
  const group = UNSCROLL_SCHEMA[id].group;
  if (group) { lastSub[group] = id; try { localStorage.setItem("unscroll-sub-" + group, id); } catch {} }
  for (const t of document.querySelectorAll("#tabs button"))
    t.setAttribute("aria-selected", String(t.dataset.top === top));
  // second row: only the open group's sites
  const sub = $("#subtabs");
  sub.hidden = !group;
  for (const t of sub.querySelectorAll("button")) {
    t.hidden = t.dataset.top !== top;
    t.setAttribute("aria-selected", String(t.dataset.panel === id));
  }
  for (const p of document.querySelectorAll("#panels > div"))
    p.hidden = p.id !== "panel-" + id;
  currentTab = id;
  const y = scrollMemory()[id] || 0;
  const apply = () => { scroller().scrollTop = y; };
  apply();
  requestAnimationFrame(apply);
  setTimeout(apply, 60);
}
{
  let t;
  const onScroll = () => { clearTimeout(t); t = setTimeout(rememberScroll, 120); };
  document.querySelector("main").addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("pagehide", rememberScroll);
  document.addEventListener("visibilitychange", rememberScroll);
}

function buildSection(sec) {
  const box = document.createElement("section");
  box.className = "group";
  const h = document.createElement("h2");
  h.textContent = sec.title;
  box.appendChild(h);
  for (const item of sec.items) box.appendChild(buildRow(item));
  return box;
}

function buildRow(item) {
  const row = document.createElement("div");
  row.className = "row" + (item.coveredBy || item.needs ? " child" : "");
  row.dataset.key = item.key;

  const text = document.createElement("div");
  text.className = "text";
  const div = (cls, txt) => { const d = document.createElement("div"); d.className = cls; d.textContent = txt || ""; return d; };
  text.append(div("label", item.label));
  if (item.desc) text.append(div("desc", item.desc));
  text.append(div("note"));
  row.appendChild(text);

  let control;
  if (item.type === "range") {
    // slider with its value beside it; saved when you let go
    const wrap = document.createElement("div");
    wrap.className = "range";
    control = document.createElement("input");
    control.type = "range";
    control.min = item.min; control.max = item.max; control.step = item.step;
    control.setAttribute("aria-label", item.label);
    const out = document.createElement("output");
    out.className = "range-value";
    control.oninput = () => { out.textContent = control.value + (item.unit || ""); };
    control.onchange = () => change(item.key, Number(control.value));
    out.title = "Double-click to reset";
    out.ondblclick = () => { if (!control.disabled) { control.value = item.default; control.oninput(); control.onchange(); } };
    wrap.append(control, out);
    row.appendChild(wrap);
  } else if (item.type === "select") {
    control = document.createElement("select");
    for (const [v, l] of item.options) control.add(new Option(l, v));
    control.onchange = () => change(item.key, control.value);
    row.appendChild(control);
  } else {
    const wrap = document.createElement("label");
    wrap.className = "switch";
    control = document.createElement("input");
    control.type = "checkbox";
    control.setAttribute("aria-label", item.label);
    control.onchange = () => change(item.key, control.checked);
    const track = document.createElement("span");
    track.className = "track";
    wrap.append(control, track);
    row.appendChild(wrap);
  }
  control.classList.add("control");
  return row;
}

function refresh() {
  for (const b of document.querySelectorAll(".off-banner"))
    b.hidden = settings[b.dataset.prefix + "enabled"] !== false;

  for (const row of document.querySelectorAll(".row")) {
    const item = byKey[row.dataset.key];
    const control = row.querySelector(".control");
    const site = siteOf(item.key);
    const masterKey = site.prefix + "enabled";
    const siteOff = !item.master && settings[masterKey] === false;
    const covered = !siteOff && item.coveredBy && settings[item.coveredBy] === true;
    const needsOff = !siteOff && !covered && item.needs && settings[item.needs] !== true;

    if (control.type === "checkbox") control.checked = settings[item.key] === true;
    else control.value = settings[item.key];
    if (control.type === "range") control.oninput();

    control.disabled = covered || siteOff || needsOff;
    row.classList.toggle("covered", !!(covered || siteOff || needsOff));
    row.classList.toggle("master", !!item.master);

    const note = row.querySelector(".note");
    note.textContent = siteOff ? `${site.title} is switched off.`
      : covered ? `Covered by “${byKey[item.coveredBy].label}”.`
      : needsOff ? `Turn on “${byKey[item.needs].label}” to use this.` : "";
  }
}

async function change(key, value) {
  settings[key] = value;
  await save();
  refresh();
  flash("Saved");
}

$("#reset").onclick = async () => {
  const d = unscrollDefaults();
  for (const k of Object.keys(d)) settings[k] = d[k];
  await save();
  refresh();
  flash("Defaults restored");
};

// Keep in sync if settings change in another tab.
// Keep in sync with other tabs and with changes synced from other computers.
browser.storage.onChanged.addListener(async changes => {
  if (!changes.settings) return;
  settings = Object.assign(unscrollDefaults(), (await unscrollLoadSettings()) || {});
  refresh();
});

// ---------- export / import --------------------------------------------------
$("#export").onclick = async () => {
  const ytPins = await unscrollLoadPins();
  const blob = new Blob([JSON.stringify({ unscroll: 1, settings, ytPins }, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "rooted-settings.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  flash("Exported");
};

$("#import").onclick = () => $("#importFile").click();
$("#importFile").onchange = async e => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const incoming = data && data.settings;
    if (!incoming || typeof incoming !== "object") throw new Error("not a Rooted settings file");
    // only known keys, with the right type
    for (const [k, v] of Object.entries(incoming)) {
      const item = byKey[k];
      if (!item) continue;
      const valid = item.type === "select" ? item.options.some(o => o[0] === v)
        : item.type === "range" ? typeof v === "number" && v >= item.min && v <= item.max
        : typeof v === "boolean";
      if (valid) settings[k] = v;
    }
    // pinned videos, from files exported by 1.3.0 or later
    if (Array.isArray(data.ytPins)) {
      const pins = data.ytPins.filter(p => p && typeof p.id === "string" && /^[\w-]{5,64}$/.test(p.id)).slice(0, 40);
      await unscrollSavePins(pins);
    }
    await save();
    refresh();
    flash("Imported");
  } catch (err) {
    flash("Import failed: " + err.message);
  }
};

document.getElementById("openFull").onclick = e => {
  e.preventDefault();
  browser.runtime.openOptionsPage();
  window.close();
};

load().then(() => { buildTabs(); refresh(); });
