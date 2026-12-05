/* YouTube behaviour that CSS alone can't do: redirects, autoplay, the
   "Continue watching?" prompt, and the grid column variable. */
(() => {
  const S = () => Unscroll.get();

  // ---- Redirects ------------------------------------------------------------
  function redirectIfNeeded() {
    const p = location.pathname;
    const s = S();
    if (s.yt_redirectShorts && p.startsWith("/shorts/")) {
      const id = p.split("/")[2];
      if (id) { location.replace(`/watch?v=${id}`); return true; }
    }
    if (s.yt_homeToSubs && p === "/" && location.hostname !== "music.youtube.com") {
      location.replace("/feed/subscriptions");
      return true;
    }
    return false;
  }

  // Catch Shorts links before YouTube's router handles them, so they never
  // open the swipe player at all.
  document.addEventListener("click", e => {
    if (!S().yt_redirectShorts || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const a = e.target.closest?.('a[href^="/shorts/"], a[href*="youtube.com/shorts/"]');
    if (!a) return;
    const id = new URL(a.href, location.origin).pathname.split("/")[2];
    if (!id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    location.assign(`/watch?v=${id}`);
  }, true);

  // ---- Page type (lets CSS scope rules to Home / Subscriptions on desktop and mobile)
  function setPageType() {
    const p = location.pathname;
    const type = p === "/" ? "home"
      : p.startsWith("/feed/subscriptions") ? "subs"
      : p.startsWith("/watch") ? "watch"
      : p.startsWith("/results") ? "search" : "other";
    document.documentElement?.setAttribute("data-uns-ytpage", type);
  }

  // ---- Grid columns ---------------------------------------------------------
  function applyColumns() {
    const v = S().yt_gridColumns;
    const root = document.documentElement;
    if (!root) return;
    if (v && v !== "auto") root.style.setProperty("--uns-yt-cols", v);
    else root.style.removeProperty("--uns-yt-cols");
  }

  // ---- Autoplay -------------------------------------------------------------
  // Flip the toggle off once per video so a manual re-enable is respected
  // until the next video.
  let autoplayHandledFor = null;
  function handleAutoplay() {
    if (!S().yt_disableAutoplay || location.pathname !== "/watch") return;
    const vid = new URLSearchParams(location.search).get("v");
    if (autoplayHandledFor === vid) return;
    const on = document.querySelector('.ytp-autonav-toggle-button[aria-checked="true"], button.ytwAutonavToggleButtonHost[aria-pressed="true"], .ytm-autonav-toggle-button-container[aria-pressed="true"]');
    if (on) {
      (on.closest("button") || on).click();
      autoplayHandledFor = vid;
    } else if (document.querySelector('.ytp-autonav-toggle-button[aria-checked="false"], button.ytwAutonavToggleButtonHost[aria-pressed="false"], .ytm-autonav-toggle-button-container[aria-pressed="false"]')) {
      autoplayHandledFor = vid;
    }
  }

  // ---- "Video paused. Continue watching?" -----------------------------------
  function isVisible(el) {
    return el && el.offsetParent !== null && getComputedStyle(el).display !== "none";
  }
  function handleNonStop() {
    if (!S().yt_nonStop) return;
    // youtube.com
    const dialog = document.querySelector("ytd-popup-container yt-confirm-dialog-renderer");
    const video = document.querySelector("video");
    if (dialog && isVisible(dialog) && video && video.paused) {
      const confirm = dialog.querySelector("#confirm-button button, #confirm-button tp-yt-paper-button, #confirm-button");
      if (confirm) {
        confirm.click();
        setTimeout(() => { if (video.paused) video.play().catch(() => {}); }, 300);
      }
    }
    // music.youtube.com
    const ytm = document.querySelector("ytmusic-you-there-renderer");
    if (ytm && isVisible(ytm)) {
      ytm.querySelector("button, yt-button-renderer")?.click();
      setTimeout(() => { const v = document.querySelector("video"); if (v?.paused) v.play().catch(() => {}); }, 300);
    }
  }

  // ---- Shorts chip + sidebar entry, matched by label -------------------------
  // These have no stable attribute in some layouts, only the text "Shorts".
  function hideShortsChips() {
    const hide = S().yt_hideShorts;
    for (const chip of document.querySelectorAll("yt-chip-cloud-chip-renderer, chip-shape, ytd-guide-entry-renderer, ytd-mini-guide-entry-renderer, ytm-chip-cloud-chip-renderer, ytm-pivot-bar-item-renderer")) {
      const isShorts = chip.textContent.trim() === "Shorts";
      if (isShorts && hide) chip.style.setProperty("display", "none", "important");
      else if (isShorts) chip.style.removeProperty("display");
    }
  }

  // ---- Buttons under the video, members/hype labels ---------------------------
  // The action buttons are generic components, so they're told apart by their
  // accessible label (English UI). Each gets [uns-ytbtn=group]; CSS hides groups.
  const MEMBERS_RE = /^(✪\s*)?(members first|members only|[\d.,]+\s*[KMB]?\s+hype points?|hyped)$/i;
  const BTN_GROUPS = [
    ["join", /^join\b/i],
    ["share", /^share\b/i],
    ["save", /^save\b/i],
    ["ask", /^ask\b|gemini/i],
    ["more", /^more actions$/i],
    ["other", /^(download|clip|thanks|hype)\b/i]
  ];
  const BTN_STOP = "ytd-video-owner-renderer, #upload-info, ytd-channel-name, #top-level-buttons-computed, #flexible-item-buttons, ytd-menu-renderer, #actions, #actions-inner, #owner, ytd-watch-metadata, ytm-slim-video-action-bar-renderer, ytm-slim-owner-renderer, yt-page-header-view-model, #channel-header, .slim-video-action-bar-actions, yt-flexible-actions-view-model";
  const ACTION_AREAS = "ytd-watch-metadata #actions, ytd-watch-metadata #owner, ytm-slim-video-action-bar-renderer, ytm-slim-owner-renderer, yt-page-header-view-model, #channel-header";

  // True when `box` contains nothing but `btn`: no other buttons, links,
  // images or text (so e.g. the channel avatar/name box is never hidden).
  function onlyHolds(box, btn) {
    if (box.querySelectorAll("button, a, img, yt-img-shadow, yt-avatar-shape, yt-decorated-avatar-view-model").length !==
        btn.querySelectorAll("button, a, img, yt-img-shadow, yt-avatar-shape, yt-decorated-avatar-view-model").length + (btn.matches("button, a") ? 1 : 0)) return false;
    return box.textContent.replace(/\s+/g, " ").trim() === btn.textContent.replace(/\s+/g, " ").trim();
  }

  function markWatchButtons() {
    for (const area of document.querySelectorAll(ACTION_AREAS)) {
      for (const btn of area.querySelectorAll("button[aria-label], a[aria-label]")) {
        if (btn.closest("segmented-like-dislike-button-view-model, like-button-view-model, dislike-button-view-model")) continue;
        const label = (btn.getAttribute("aria-label") || btn.textContent || "").trim();
        const group = BTN_GROUPS.find(([, re]) => re.test(label))?.[0];
        if (!group) continue;
        // Hide the outermost wrapper that holds only this button, so no empty
        // spacer is left behind; never climb into the row/menu containers.
        let target = btn;
        while (target.parentElement && target.parentElement !== area &&
               !target.parentElement.matches(BTN_STOP) && onlyHolds(target.parentElement, btn))
          target = target.parentElement;
        if (target.getAttribute("uns-ytbtn") !== group) target.setAttribute("uns-ytbtn", group);
      }
    }
    // "✪ Members first", "80K hype points" in the views/date line. Matched by
    // exact text (so description sentences mentioning them are untouched); the
    // label is hidden together with its icon.
    for (const root of document.querySelectorAll("ytd-watch-metadata, ytm-slim-video-metadata-section-renderer")) {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const hits = [];
      while (walker.nextNode()) {
        const t = walker.currentNode.textContent.replace(/\s+/g, " ").trim();
        if (MEMBERS_RE.test(t)) hits.push(walker.currentNode);
      }
      for (const node of hits) {
        let el = node.parentElement;
        if (!el || el.closest("[uns-ytmembers]")) continue;
        const text = node.textContent.replace(/\s+/g, " ").trim();
        if (el.textContent.replace(/\s+/g, " ").trim() !== text) {
          // The label shares an element with other text (e.g. views/date):
          // wrap just this text so only it is hidden.
          const span = document.createElement("span");
          span.setAttribute("uns-ytmembers", "");
          node.replaceWith(span);
          span.append(node);
          continue;
        }
        // Grow to the wrapper that holds only this label (+ its icon).
        while (el.parentElement && el.parentElement.textContent.replace(/\s+/g, " ").trim() === text &&
               !el.parentElement.matches("ytd-watch-metadata, #description, #info, #info-container")) el = el.parentElement;
        markMembers(el);
      }
      // Labels split over several text pieces (e.g. <span>80K</span> hype points):
      // match whole elements whose combined text is the label.
      for (const el of root.querySelectorAll("a, span, yt-formatted-string, div, button")) {
        if (el.closest("[uns-ytmembers]")) continue;
        const t = el.textContent.replace(/\s+/g, " ").trim();
        if (t.length > 40 || !MEMBERS_RE.test(t)) continue;
        if ([...el.children].some(c => MEMBERS_RE.test(c.textContent.replace(/\s+/g, " ").trim()))) continue; // a child is a tighter match
        markMembers(el);
      }
    }
  }

  function markMembers(el) {
    el.setAttribute("uns-ytmembers", "");
    const prev = el.previousElementSibling; // a separate ✪ icon element
    if (prev && !prev.textContent.trim() && prev.matches("yt-icon, img, svg, span, yt-icon-shape, .yt-icon-shape")) prev.setAttribute("uns-ytmembers", "");
  }

  // ---- View counts --------------------------------------------------------------
  // "770,840 views", "1.6M views", "1.2K watching" appear in many different
  // components, so they're found by text and tagged [uns-ytviews] (with the "•"
  // separator after them). Only runs while the toggle is on.
  const VIEWS_RE = /^([\d.,]+\s*[KMB]?\s+(views?|watching( now)?)|no views)$/i;
  let viewsTimer = null, viewsLast = 0;
  function markViews() {
    if (!S().yt_hideViewCounts) return;
    // Throttle: YouTube mutates constantly while scrolling; ~3 scans/second is plenty.
    const wait = 300 - (Date.now() - viewsLast);
    if (wait > 0) { if (!viewsTimer) viewsTimer = setTimeout(() => { viewsTimer = null; markViews(); }, wait); return; }
    viewsLast = Date.now();
    for (const el of document.querySelectorAll("span, yt-formatted-string, div.ytContentMetadataViewModelMetadataText")) {
      if (el.children.length > 2 || el.hasAttribute("uns-ytviews")) continue;
      const t = el.textContent.replace(/\s+/g, " ").trim();
      if (t.length > 24 || !VIEWS_RE.test(t)) continue;
      if ([...el.children].some(c => VIEWS_RE.test(c.textContent.trim()))) continue; // a child is the tighter match
      el.setAttribute("uns-ytviews", "");
      // Also hide the separator that follows: a "•", or YouTube's spacer of
      // plain/non-breaking spaces (an element or a bare text node).
      const sep = el.nextSibling;
      if (sep?.nodeType === 1 && /^[\s\u00a0•·]*$/.test(sep.textContent)) sep.setAttribute("uns-ytviews", "");
      else if (sep?.nodeType === 3 && /^[\s\u00a0•·]+$/.test(sep.textContent)) {
        const wrap = document.createElement("span");
        wrap.setAttribute("uns-ytviews", "");
        sep.replaceWith(wrap);
        wrap.append(sep);
      }
    }
  }

  // ---- Pinned comments -----------------------------------------------------------
  // Tag the pinned comment thread [uns-pinned] ("ad" when it reads like a sponsor
  // plug) so CSS can hide all pinned comments or only the ad-like ones.
  const STRONG_AD = /\b(sponsored by|this video is sponsored|thanks to .{1,40} for sponsoring|promo ?code|use (my )?code|coupon|discount code|\d{1,2}\s?% off|free trial|bonus pack|affiliate link|sign up (now|today|for free)|download .{1,40} (today|now|for free))\b/i;
  const SOFT_AD = /\b(sponsor|deal|offer|discount|free|download|check out|my links?|link below|install|subscribe to .{1,30} (pro|premium|plus))\b/i;
  const PINNED_SEL = "ytd-pinned-comment-badge-renderer, #pinned-comment-badge > *, ytm-pinned-comment-badge-renderer";
  function markPinned() {
    for (const thread of document.querySelectorAll("ytd-comment-thread-renderer, ytm-comment-thread-renderer")) {
      // pinned = has the badge, or its header says "Pinned by …" (only the top-level comment, not replies)
      const top = thread.querySelector("ytd-comment-view-model, ytd-comment-renderer, ytm-comment-renderer, #comment") || thread;
      const header = top.querySelector("#pinned-comment-badge, #header, .comment-header, #header-author")?.textContent || "";
      const pinned = !!top.querySelector(PINNED_SEL) || /\bpinned by\b/i.test(header);
      if (!pinned) { if (thread.hasAttribute("uns-pinned")) thread.removeAttribute("uns-pinned"); continue; }
      const text = (top.querySelector("#content-text, .comment-text, yt-attributed-string")?.textContent || top.textContent).replace(/\s+/g, " ");
      const outsideLink = [...top.querySelectorAll("#content-text a[href], yt-attributed-string a[href]")].some(a =>
        /youtube\.com\/redirect|^https?:\/\/(?!(www\.|m\.)?youtube\.com|youtu\.be)/i.test(a.href));
      const isAd = STRONG_AD.test(text) || (outsideLink && SOFT_AD.test(text));
      const val = isAd ? "ad" : "yes";
      if (thread.getAttribute("uns-pinned") !== val) thread.setAttribute("uns-pinned", val);
    }
  }

  // ---- Full view count / date when the description is hidden ----------------
  // YouTube only shows "770,840 views Aug 15, 2026" (instead of "770K views
  // 3mo ago") once the description is expanded. The text is hidden anyway, so
  // expand it behind the scenes, once per video.
  let expandedFor = null;
  let settingsLoaded = false; // don't act on defaults before the real settings arrive
  Unscroll.ready.then(() => { settingsLoaded = true; expandForFullInfo(); });
  function expandForFullInfo() {
    if (!settingsLoaded || !S().yt_hideDescription || location.pathname !== "/watch") return;
    const vid = new URLSearchParams(location.search).get("v");
    const expander = document.querySelector("ytd-watch-metadata ytd-text-inline-expander, ytd-watch-metadata #description-inline-expander");
    if (!expander) return;
    if (expander.hasAttribute("is-expanded")) { expandedFor = vid; return; }
    if (expandedFor === vid) return;           // already tried for this video
    const btn = expander.querySelector("#expand, tp-yt-paper-button#expand, button#expand");
    if (!btn) return;
    expandedFor = vid;
    const y = window.scrollY;
    btn.click();
    if (window.scrollY !== y) window.scrollTo(0, y); // never move the page
  }

  // ---- Wiring ---------------------------------------------------------------
  setPageType();
  redirectIfNeeded();
  Unscroll.onChange(() => { setPageType(); redirectIfNeeded(); applyColumns(); hideShortsChips(); markViews(); expandedFor = null; expandForFullInfo(); });
  applyColumns();

  document.addEventListener("yt-navigate-finish", () => {
    setPageType();
    if (!redirectIfNeeded()) autoplayHandledFor = null;
  });
  Unscroll.onUrlChange(() => { setPageType(); if (!redirectIfNeeded()) autoplayHandledFor = null; });

  setInterval(() => { handleAutoplay(); handleNonStop(); hideShortsChips(); }, 1000);

  // Tag buttons as soon as YouTube renders them (MutationObserver callbacks run
  // before paint, so hidden buttons never flash).
  Unscroll.whenBody(() => {
    markWatchButtons();
    markPinned();
    markViews();
    expandForFullInfo();
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; markWatchButtons(); markPinned(); markViews(); expandForFullInfo(); });
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
