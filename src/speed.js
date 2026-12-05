/* Video speed controller, modelled on Video Speed Controller (igrigorik/videospeed).
   Finds <video> elements (including inside Reddit's shreddit-player shadow DOM),
   adds a small badge, and handles S/D/R/Z/X/G/V shortcuts. */
(() => {
  const S = () => Unscroll.get();
  const on = () => S().vs_enabled !== false;
  const num = (k, d) => { const v = parseFloat(S()[k]); return Number.isFinite(v) ? v : d; };

  const MIN = 0.07, MAX = 8;
  // Each running copy of this script tags its badges. When the extension is
  // updated or reloaded, the old copy stops but its badges stay in open tabs;
  // anything not tagged by this copy is a leftover and gets removed.
  const OWNER = Math.random().toString(36).slice(2);
  function removeForeignBadges(root = document) {
    for (const el of root.querySelectorAll(".unscroll-speed"))
      if (el.dataset.owner !== OWNER) el.remove();
  }
  let speed = 1;            // current target speed
  let beforePreferred = 1;  // what G toggles back to
  const tracked = new Map(); // video -> { host, label }
  const hiddenFor = new WeakSet(); // videos where V hid the badge
  const ours = new WeakMap();      // video -> rate we just set (to tell our changes from the site's)

  // Remembered speed lives beside the settings so it survives reloads.
  browser.storage.local.get("vsSpeed").then(r => {
    if (S().vs_rememberSpeed !== false && r.vsSpeed) { speed = r.vsSpeed; applyAll(); }
  });
  const persist = () => { if (S().vs_rememberSpeed !== false) browser.storage.local.set({ vsSpeed: speed }); };

  const round = v => Math.round(v * 100) / 100;
  const fmt = v => String(round(v)) + "×"; // 1×, 1.5×, 1.25×

  // ---- finding videos -------------------------------------------------------
  function findVideos() {
    const out = [...document.querySelectorAll("video")];
    for (const p of document.querySelectorAll("shreddit-player, shreddit-player-2")) {
      const root = p.openOrClosedShadowRoot || p.shadowRoot;
      if (root) out.push(...root.querySelectorAll("video"));
    }
    return out;
  }

  // The video shortcuts act on: a playing one first, else the largest visible one.
  function activeVideo() {
    const vids = findVideos().filter(v => v.getClientRects().length && v.readyState > 0);
    const playing = vids.filter(v => !v.paused);
    const pool = playing.length ? playing : vids;
    return pool.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] || null;
  }

  // ---- badge ----------------------------------------------------------------
  const BADGE_CSS = `
    :host { all: initial; position: absolute; top: 10px; left: 10px; z-index: 2147483000; }
    .wrap { display: inline-flex; align-items: center; gap: 2px; padding: 3px 4px; border-radius: 7px;
      background: rgba(0,0,0,.55); color: #fff; font: 600 13px/1 system-ui, sans-serif;
      opacity: .55; transition: opacity .15s; user-select: none; }
    .wrap:hover, .wrap.flash { opacity: 1; }
    .label { padding: 3px 6px; min-width: 40px; text-align: center; cursor: default; }
    button { all: unset; display: none; padding: 3px 6px; border-radius: 5px; cursor: pointer; font: inherit; }
    button:hover { background: rgba(255,255,255,.2); }
    .wrap:hover button, .wrap.open button { display: inline-block; }
    .wrap.open { opacity: 1; }
    @media (hover: none) { .label { padding: 6px 10px; } button { padding: 6px 9px; font-size: 15px; } }
    :host([hidden]) { display: none; }
  `;

  function attach(video) {
    if (tracked.has(video)) return;
    const parent = video.parentElement;
    if (!parent) return;

    const host = document.createElement("div");
    host.className = "unscroll-speed";
    host.dataset.owner = OWNER;
    const root = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = BADGE_CSS;
    const wrap = document.createElement("div");
    wrap.className = "wrap";
    const btn = (text, title, fn) => {
      const b = document.createElement("button");
      b.textContent = text; b.title = title;
      b.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); fn(video); });
      return b;
    };
    const label = document.createElement("span");
    label.className = "label";
    label.title = "Double-click to type a speed";
    // Touch screens have no hover: tap the speed to show/hide the buttons.
    label.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); wrap.classList.toggle("open"); });
    label.addEventListener("dblclick", e => { e.preventDefault(); e.stopPropagation(); openEditor(video); });
    wrap.append(
      btn("«", "Back (Z)", v => seek(v, -1)),
      btn("−", "Slower (S)", v => step(v, -1)),
      label,
      btn("+", "Faster (D)", v => step(v, +1)),
      btn("»", "Forward (X)", v => seek(v, +1)),
      btn("✕", "Hide (V)", v => toggleBadge(v))
    );
    // Clicks on the badge shouldn't pause the video underneath.
    for (const ev of ["click", "mousedown", "mouseup", "dblclick", "touchstart", "touchend", "pointerdown", "pointerup"])
      wrap.addEventListener(ev, e => e.stopPropagation());
    root.append(style, wrap);

    // YouTube stacks its control layers above the video's container, so put the
    // badge in the player itself (as Video Speed Controller does).
    const ytPlayer = video.closest(".html5-video-player");
    if (ytPlayer && video.parentElement.parentElement === ytPlayer) {
      ytPlayer.insertBefore(host, video.parentElement.nextSibling);
    } else {
      if (getComputedStyle(parent).position === "static") parent.style.position = "relative";
      parent.insertBefore(host, video.nextSibling);
    }

    const rec = { host, label, wrap, loadedAt: Date.now() };
    tracked.set(video, rec);

    const apply = () => setRate(video, speed);
    video.addEventListener("loadstart", () => {
      rec.loadedAt = Date.now();
      if (S().vs_rememberSpeed === false) speed = 1;
    });
    video.addEventListener("loadedmetadata", apply);
    video.addEventListener("playing", apply);
    video.addEventListener("ratechange", () => {
      if (!on()) return;
      const expected = ours.get(video);
      if (expected !== undefined && Math.abs(video.playbackRate - expected) < 0.001) return;
      // A change we didn't make: either the site resetting to 1× on a new video
      // (re-apply), or the user using the site's own speed menu (adopt it).
      if (Date.now() - rec.loadedAt < 3000 && speed !== video.playbackRate) { apply(); return; }
      speed = Math.min(MAX, Math.max(MIN, round(video.playbackRate)));
      ours.set(video, speed);
      if (video.playbackRate !== speed) video.playbackRate = speed; // over the cap: pull back to 8×
      persist();
      refreshBadges();
    });

    apply();
    refreshBadge(video);
  }

  function refreshBadge(video, flash = false) {
    const rec = tracked.get(video);
    if (!rec) return;
    rec.label.textContent = fmt(video.playbackRate || speed);
    const show = on() && (S().vs_showController !== false || flash) && !hiddenFor.has(video) && isPrimary(video);
    rec.host.hidden = !show;
    rec.host.style.setProperty("display", show ? "" : "none", "important");
    if (flash) {
      rec.wrap.classList.add("flash");
      clearTimeout(rec.t);
      rec.t = setTimeout(() => { rec.wrap.classList.remove("flash"); refreshBadge(video); }, 900);
    }
  }
  function refreshBadges() { for (const v of tracked.keys()) refreshBadge(v); }

  // Sites sometimes keep a second <video> in the same player (ads, hover
  // previews). Only the visible, largest one per container gets a badge.
  function isPrimary(video) {
    const rec = tracked.get(video);
    if (!rec || !video.isConnected || !video.getClientRects().length || video.clientWidth < 80) return false;
    const box = rec.host.parentNode;
    let best = null, bestArea = -1;
    for (const [v, r] of tracked) {
      if (r.host.parentNode !== box || !v.isConnected || !v.getClientRects().length) continue;
      const area = v.clientWidth * v.clientHeight;
      if (area > bestArea) { best = v; bestArea = area; }
    }
    return best === video;
  }

  // ---- actions --------------------------------------------------------------
  function setRate(video, rate) {
    if (!on()) return;
    rate = Math.min(MAX, Math.max(MIN, round(rate)));
    ours.set(video, rate);
    if (video.playbackRate !== rate) video.playbackRate = rate;
    refreshBadge(video);
  }
  function applyAll() { for (const v of tracked.keys()) setRate(v, speed); }

  function changeSpeed(video, rate) {
    speed = Math.min(MAX, Math.max(MIN, round(rate)));
    for (const v of tracked.keys()) setRate(v, speed);
    persist();
    refreshBadge(video, true);
  }
  const step = (v, dir) => changeSpeed(v, speed + dir * num("vs_step", 0.1));
  function seek(v, dir) {
    v.currentTime = Math.max(0, v.currentTime + dir * num("vs_seek", 10));
    refreshBadge(v, true);
  }
  function togglePreferred(v) {
    const pref = num("vs_preferred", 1.8);
    if (Math.abs(speed - pref) < 0.001) changeSpeed(v, beforePreferred || 1);
    else { beforePreferred = speed; changeSpeed(v, pref); }
  }
  function toggleBadge(v) {
    if (hiddenFor.has(v)) hiddenFor.delete(v); else hiddenFor.add(v);
    refreshBadge(v);
  }

  // ---- typing a speed ---------------------------------------------------------
  // A plain light-DOM <input> laid over the badge. Being a real input (not inside
  // the badge's closed shadow root) means YouTube sees you're typing and doesn't
  // treat digits as its own seek shortcuts.
  function openEditor(video) {
    const rec = tracked.get(video);
    if (!rec || rec.editor) return;
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.value = String(round(video.playbackRate || speed));
    input.setAttribute("aria-label", "Playback speed (max 8)");
    input.setAttribute("data-unscroll-editor", "");
    input.style.cssText = [
      "position:absolute", "top:10px", "left:10px", "z-index:2147483001", "box-sizing:border-box",
      "width:72px", "margin:0", "padding:5px 8px", "border:1px solid #4fbf8b", "border-radius:7px",
      "background:rgba(10,10,12,.92)", "color:#fff", "font:600 13px/1.2 system-ui,sans-serif",
      "outline:none", "text-align:center", "box-shadow:0 2px 8px rgba(0,0,0,.4)"
    ].map(d => d + " !important").join(";");

    let done = false;
    const close = apply => {
      if (done) return;
      done = true;
      if (apply) {
        const v = parseFloat(input.value.replace(",", ".").replace(/[x×\s]/gi, ""));
        if (Number.isFinite(v) && v > 0) changeSpeed(video, v);
      }
      input.remove();
      rec.editor = null;
      rec.host.style.removeProperty("visibility");
      refreshBadge(video, apply);
    };
    input.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); close(true); }
      else if (e.key === "Escape") { e.preventDefault(); close(false); }
    });
    for (const ev of ["keyup", "keypress"]) input.addEventListener(ev, e => e.stopPropagation());
    // Clicks in the box shouldn't pause/play the video underneath.
    for (const ev of ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend"])
      input.addEventListener(ev, e => e.stopPropagation());
    input.addEventListener("blur", () => close(true));

    rec.host.parentNode.insertBefore(input, rec.host.nextSibling);
    rec.host.style.setProperty("visibility", "hidden");
    rec.editor = input;
    input.focus();
    input.select();
  }

  // ---- keyboard -------------------------------------------------------------
  function typing(e) {
    const el = e.composedPath ? e.composedPath()[0] : e.target;
    if (!el || !el.tagName) return false;
    return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
      el.getAttribute?.("role") === "textbox";
  }
  window.addEventListener("keydown", e => {
    if (!on() || S().vs_shortcuts === false) return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.repeat && !"sd".includes(e.key.toLowerCase())) return;
    if (typing(e)) return;
    const k = e.key.toLowerCase();
    const actions = {
      s: v => step(v, -1), d: v => step(v, +1), r: v => changeSpeed(v, 1),
      z: v => seek(v, -1), x: v => seek(v, +1), g: togglePreferred, v: toggleBadge
    };
    if (!actions[k]) return;
    const video = activeVideo();
    if (!video) return;
    attach(video);
    actions[k](video);
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  // ---- wiring ---------------------------------------------------------------
  function scan() {
    removeForeignBadges();
    for (const p of document.querySelectorAll("shreddit-player, shreddit-player-2")) {
      const root = p.openOrClosedShadowRoot || p.shadowRoot;
      if (root) removeForeignBadges(root);
    }
    if (!on()) { refreshBadges(); return; }
    for (const v of findVideos()) attach(v);
    // forget videos the site removed
    for (const [v, rec] of tracked) if (!v.isConnected) { rec.host.remove(); tracked.delete(v); }
    refreshBadges();
  }

  let lastEnabled = on();
  Unscroll.onChange(() => {
    const now = on();
    if (lastEnabled && !now) for (const v of tracked.keys()) { ours.set(v, 1); v.playbackRate = 1; }
    lastEnabled = now;
    if (now) applyAll();
    refreshBadges();
    scan();
  });
  setInterval(() => { if (on() && tracked.size > 1) refreshBadges(); }, 1000);
  Unscroll.whenBody(() => {
    scan();
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      setTimeout(() => { queued = false; scan(); }, 250);
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
