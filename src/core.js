/*
 * Shared content-script plumbing: load settings, mirror them onto <html> as
 * data attributes (so CSS can react instantly), and notify the site script.
 *
 * Settings are cached in the page's localStorage so they can be applied
 * synchronously at document_start; that avoids a flash of hidden content
 * while browser.storage loads.
 */
var Unscroll = (() => {
  const CACHE_KEY = "__unscroll_cache";
  const listeners = [];
  let settings = unscrollDefaults();
  const SITE_PREFIX = /youtube\.com$/.test(location.hostname) ? "yt_" : "rd_";

  // If the site's master switch is off, every option for that site reads as off.
  function effective(s) {
    if (s[SITE_PREFIX + "enabled"] !== false) return s;
    const out = { ...s };
    for (const k of Object.keys(out))
      if (k.startsWith(SITE_PREFIX) && k !== SITE_PREFIX + "enabled")
        out[k] = typeof out[k] === "boolean" ? false : "auto";
    return out;
  }

  function readCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || "null"); } catch { return null; }
  }
  function writeCache(s) {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(s)); } catch {}
  }

  function applyAttributes() {
    const root = document.documentElement;
    if (!root) return;
    for (const [k, v] of Object.entries(settings)) {
      const attr = "data-uns-" + k.toLowerCase();
      if (v === true) root.setAttribute(attr, "");
      else if (v === false || v === "auto" || v == null) root.removeAttribute(attr);
      else root.setAttribute(attr, String(v));
    }
  }

  function update(next) {
    settings = effective(Object.assign(unscrollDefaults(), next));
    applyAttributes();
    writeCache(settings);
    for (const fn of listeners) { try { fn(settings); } catch (e) { console.error("[Rooted]", e); } }
  }

  // 1) synchronous best guess from cache
  const cached = readCache();
  if (cached) settings = effective(Object.assign(unscrollDefaults(), cached));
  if (document.documentElement) applyAttributes();
  else new MutationObserver((_, obs) => {
    if (document.documentElement) { obs.disconnect(); applyAttributes(); }
  }).observe(document, { childList: true });

  // 2) authoritative values from extension storage
  let raw = {}, locks = {};
  const refreshFromStorage = async () => {
    raw = (await unscrollLoadSettings()) || {};
    locks = await unscrollLoadLocks(raw);
    update(unscrollApplyLocks({ ...raw }, locks));
  };
  const ready = refreshFromStorage();

  browser.storage.onChanged.addListener(changes => {
    if (changes.settings || changes.locks) refreshFromStorage();
  });

  // Fire `fn` whenever the URL changes (both sites are single-page apps).
  function onUrlChange(fn) {
    let last = location.href;
    const check = () => { if (location.href !== last) { last = location.href; fn(location); } };
    window.addEventListener("popstate", check);
    setInterval(check, 400);
  }

  return {
    get: () => settings,
    onChange(fn) { listeners.push(fn); },
    ready,
    onUrlChange,
    whenBody(fn) {
      if (document.body) fn();
      else document.addEventListener("DOMContentLoaded", fn, { once: true });
    }
  };
})();
