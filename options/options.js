/* Settings page, generated from UNSCROLL_SCHEMA.
   Settings live in storage.sync, locks in storage.local (see schema.js). */
let settings = {};
let locks = {};

const $ = s => document.querySelector(s);
const allItems = Object.values(UNSCROLL_SCHEMA).flatMap(site => site.sections.flatMap(s => s.items));
const byKey = Object.fromEntries(allItems.map(i => [i.key, i]));
const siteOf = key => Object.values(UNSCROLL_SCHEMA).find(s => key.startsWith(s.prefix));
const isPopup = location.search.includes("popup");
// html.popup / html.mobile classes are set early by init.js

// The master switch stays on while any of its site's settings are locked,
// otherwise it would be a way around the lock.
const siteHasLocks = site => Object.keys(locks).some(k => locks[k] && k.startsWith(site.prefix) && k !== site.prefix + "enabled");

async function load() {
  const stored = await unscrollLoadSettings();
  settings = Object.assign(unscrollDefaults(), stored || {});
  locks = await unscrollLoadLocks(settings);
  unscrollApplyLocks(settings, locks);
  await browser.storage.local.set({ locks }); // normalise old lock format
  // Persist defaults on first run so content scripts and this page agree.
  if (!stored) await unscrollSaveSettings(settings);
}

const save = () => unscrollSaveSettings(settings);
const saveLocks = () => browser.storage.local.set({ locks });

function flash(msg) {
  const el = $("#status");
  el.textContent = msg;
  clearTimeout(flash.t);
  flash.t = setTimeout(() => (el.textContent = ""), 1800);
}

// ---------- rendering -------------------------------------------------------
function buildTabs() {
  const nav = $("#tabs");
  const panels = $("#panels");
  let saved = "youtube";
  try { saved = localStorage.getItem("unscroll-tab") || "youtube"; } catch {}

  for (const [id, site] of Object.entries(UNSCROLL_SCHEMA)) {
    const tab = document.createElement("button");
    tab.textContent = site.title;
    tab.setAttribute("role", "tab");
    tab.dataset.panel = id;
    tab.onclick = () => selectTab(id);
    nav.appendChild(tab);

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
  for (const t of document.querySelectorAll("#tabs button"))
    t.setAttribute("aria-selected", String(t.dataset.panel === id));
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
  if (item.type === "select") {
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

  const lock = document.createElement("button");
  lock.className = "lock";
  lock.textContent = "🔒";
  lock.onclick = () => requestLock(item);
  row.appendChild(lock);
  return row;
}

function refresh() {
  for (const b of document.querySelectorAll(".off-banner"))
    b.hidden = settings[b.dataset.prefix + "enabled"] !== false;

  for (const row of document.querySelectorAll(".row")) {
    const item = byKey[row.dataset.key];
    const control = row.querySelector(".control");
    const lockBtn = row.querySelector(".lock");
    const site = siteOf(item.key);
    const masterKey = site.prefix + "enabled";
    const siteOff = !item.master && settings[masterKey] === false;
    const masterPinned = item.master && settings[item.key] === true && siteHasLocks(site);
    const isLocked = !!locks[item.key] || masterPinned;
    const covered = !siteOff && item.coveredBy && settings[item.coveredBy] === true;
    const needsOff = !siteOff && !covered && item.needs && settings[item.needs] !== true;

    if (control.type === "checkbox") control.checked = settings[item.key] === true;
    else control.value = settings[item.key];

    control.disabled = isLocked || covered || siteOff || needsOff;
    row.classList.toggle("covered", !!(covered || siteOff || needsOff));
    row.classList.toggle("master", !!item.master);
    lockBtn.classList.toggle("locked", !!locks[item.key]);
    lockBtn.hidden = masterPinned && !locks[item.key];
    lockBtn.title = isLocked ? "Locked until the extension is reinstalled" : "Lock this setting";
    lockBtn.setAttribute("aria-label", lockBtn.title);

    const note = row.querySelector(".note");
    note.textContent = locks[item.key] ? "Locked."
      : masterPinned ? `Stays on while any ${site.title} setting is locked.`
      : siteOff ? `${site.title} is switched off.`
      : covered ? `Covered by “${byKey[item.coveredBy].label}”.`
      : needsOff ? `Turn on “${byKey[item.needs].label}” to use this.` : "";
  }
}

async function change(key, value) {
  const site = siteOf(key);
  if (locks[key] || (byKey[key].master && value === false && siteHasLocks(site))) { refresh(); return; }
  settings[key] = value;
  await save();
  refresh();
  flash("Saved");
}

// ---------- locking ---------------------------------------------------------
function confirmLock(title, body) {
  const dlg = $("#confirm");
  const input = $("#confirmInput");
  const ok = $("#confirmOk");
  $("#confirmTitle").textContent = title;
  $("#confirmBody").textContent = body;
  input.value = "";
  ok.disabled = true;
  dlg.returnValue = "";
  input.oninput = () => (ok.disabled = input.value.trim().toLowerCase() !== "lock");
  return new Promise(resolve => {
    dlg.onclose = () => resolve(dlg.returnValue === "ok");
    dlg.showModal();
    input.focus();
  });
}

function describe(item) {
  const v = settings[item.key];
  if (item.type === "select") return item.options.find(o => o[0] === v)?.[1] ?? v;
  return v ? "on" : "off";
}

async function requestLock(item) {
  if (locks[item.key]) return;
  const ok = await confirmLock(
    "Lock this setting?",
    `“${item.label}” will stay ${describe(item)} until you remove and reinstall Rooted.`
  );
  if (!ok) return;
  locks[item.key] = { v: settings[item.key] };
  await saveLocks();
  refresh();
  flash("Locked");
}

$("#lockOn").onclick = async () => {
  const targets = allItems.filter(i => settings[i.key] === true && !locks[i.key]);
  if (!targets.length) return flash("Nothing new to lock");
  const ok = await confirmLock(
    `Lock ${targets.length} setting${targets.length > 1 ? "s" : ""}?`,
    "Every toggle that's currently on will stay on until you remove and reinstall Rooted."
  );
  if (!ok) return;
  for (const t of targets) locks[t.key] = { v: settings[t.key] };
  await saveLocks();
  refresh();
  flash("Locked");
};

$("#reset").onclick = async () => {
  const d = unscrollDefaults();
  for (const k of Object.keys(d)) if (!locks[k]) settings[k] = d[k];
  await save();
  refresh();
  flash("Defaults restored");
};

// Keep in sync if settings change in another tab.
// Keep in sync with other tabs and with changes synced from other computers.
browser.storage.onChanged.addListener(async changes => {
  if (!changes.settings && !changes.locks) return;
  settings = Object.assign(unscrollDefaults(), (await unscrollLoadSettings()) || {});
  locks = await unscrollLoadLocks(settings);
  unscrollApplyLocks(settings, locks);
  refresh();
});

// ---------- export / import --------------------------------------------------
$("#export").onclick = () => {
  const blob = new Blob([JSON.stringify({ unscroll: 1, settings }, null, 2)], { type: "application/json" });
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
    // only known keys, with the right type; locked settings keep their value
    for (const [k, v] of Object.entries(incoming)) {
      const item = byKey[k];
      if (!item || locks[k]) continue;
      if (item.type === "select" ? item.options.some(o => o[0] === v) : typeof v === "boolean") settings[k] = v;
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
