/* Volume control: one level for every video on YouTube and Reddit, 0% to 600%.

   A video's sound is routed through a gain node (Web Audio), which multiplies
   whatever the site's own volume slider is set to. Routing only happens when the
   level isn't 100%, and only after the page's audio is allowed to run (Firefox
   holds audio back until you click or press a key on the page). Routing a video
   before that would leave it silent, so until then it simply plays as normal.
   Once routed, a video stays routed; going back to 100% just sets the gain to 1.  */
(() => {
  const S = () => Unscroll.get();
  let ctx = null;
  const gains = new WeakMap(); // video -> GainNode
  const routed = new Set();

  function level() {
    const s = S();
    if (s.vo_enabled === false) return 1;
    const v = Number(s.vo_level);
    return Number.isFinite(v) ? Math.min(600, Math.max(0, v)) / 100 : 1;
  }

  function findVideos() {
    const out = [...document.querySelectorAll("video")];
    for (const p of document.querySelectorAll("shreddit-player, shreddit-player-2")) {
      const root = p.openOrClosedShadowRoot || p.shadowRoot;
      if (root) out.push(...root.querySelectorAll("video"));
    }
    return out;
  }

  // Audio from another site without permission comes through Web Audio as
  // silence, so only videos the page itself streams (blob: or same site) are
  // routed. YouTube and Reddit's players both stream through blob: URLs.
  function safeSource(v) {
    const src = v.currentSrc || v.src || "";
    if (!src) return false;
    if (src.startsWith("blob:")) return true;
    try { return new URL(src, location.href).origin === location.origin; } catch { return false; }
  }

  function ensureContext() {
    if (!ctx) {
      try { ctx = new AudioContext(); } catch { return null; }
      ctx.addEventListener("statechange", apply);
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return ctx;
  }

  function route(v) {
    if (gains.has(v) || !safeSource(v)) return;
    const c = ensureContext();
    if (!c || c.state !== "running") return; // wait for a click or key press
    try {
      const source = c.createMediaElementSource(v);
      const gain = c.createGain();
      source.connect(gain).connect(c.destination);
      gains.set(v, gain);
      routed.add(v);
    } catch {
      // the page (or another extension) already routed this video
    }
  }

  function apply() {
    const g = level();
    for (const v of routed) if (!v.isConnected) routed.delete(v);
    if (g !== 1) for (const v of findVideos()) route(v);
    for (const v of routed) {
      const node = gains.get(v);
      if (node) node.gain.setTargetAtTime(g, node.context.currentTime, 0.02);
    }
  }

  // Firefox lets audio start after the user interacts with the page.
  const unlock = () => { if (level() !== 1) { ensureContext(); apply(); } };
  for (const ev of ["pointerdown", "keydown", "touchend"])
    window.addEventListener(ev, unlock, { capture: true, passive: true });

  // Videos that start later (next video, infinite feeds) get the same level.
  document.addEventListener("play", e => { if (e.target instanceof HTMLVideoElement && level() !== 1) { ensureContext(); apply(); } }, true);

  // Reddit's players keep their video inside shadow DOM, where page events and
  // the observer below can't see, so check again every second while boosting.
  setInterval(() => { if (level() !== 1) apply(); }, 1000);

  Unscroll.onChange(apply);
  Unscroll.whenBody(() => {
    apply();
    let queued = false;
    new MutationObserver(() => {
      if (queued || level() === 1) return;
      queued = true;
      setTimeout(() => { queued = false; apply(); }, 300);
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
