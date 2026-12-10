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

  // ---- Limit recommended videos on Home ---------------------------------------
  // Keeps the first N rows of the feed. Everything after them, including
  // YouTube's "load more" spinner, is tagged [uns-over] and hidden, so scrolling
  // down never fetches more videos.
  function limitHome() {
    // desktop (ytd-) and the mobile site used by Firefox on Android (ytm-)
    const grid = document.querySelector('ytd-browse[page-subtype="home"] ytd-rich-grid-renderer') ||
                 (location.hostname.startsWith("m.") ? document.querySelector("ytm-browse ytm-rich-grid-renderer") : null);
    const contents = grid?.querySelector(":scope > #contents, :scope > .rich-grid-renderer-contents");
    if (!contents) return;
    const on = S().yt_enabled !== false && S().yt_limitHome && !S().yt_hideHomeFeed && location.pathname === "/";
    let note = contents.querySelector(":scope > .uns-limit-note");
    if (!on) {
      for (const el of contents.querySelectorAll(":scope > [uns-over]")) el.removeAttribute("uns-over");
      note?.remove();
      return;
    }
    // Only count what is really on screen: ads and shelves hidden by Rooted (or
    // another blocker) don't use up a slot. Tags are cleared first so the check
    // sees YouTube's own layout; this all runs before the page is painted.
    const kids = [...contents.children].filter(el => el !== note);
    for (const el of kids) el.removeAttribute("uns-over");
    const shown = kids.map(el => getComputedStyle(el).display !== "none" && el.getClientRects().length > 0);
    const ITEM = "ytd-rich-item-renderer, ytm-rich-item-renderer";
    const items = kids.filter((el, i) => shown[i] && el.matches(ITEM));
    // Videos per row as laid out right now (follows "Videos per row" too).
    let perRow = 0;
    if (items.length) {
      const top = items[0].getBoundingClientRect().top;
      perRow = items.filter(el => Math.abs(el.getBoundingClientRect().top - top) < 4).length;
    }
    if (!perRow || perRow === items.length && items.length < 3)
      perRow = parseInt(getComputedStyle(grid).getPropertyValue("--ytd-rich-grid-items-per-row")) || perRow || 3;
    // On the mobile site a phone shows one video per row, so it gets as many
    // videos as the same rows hold on a computer (3 per row, or "Videos per row").
    const perLimitRow = location.hostname.startsWith("m.") ? Math.max(perRow, parseInt(S().yt_gridColumns) || 3) : perRow;
    const limit = perLimitRow * (parseInt(S().yt_limitHomeRows) || 3);
    let count = 0, firstOver = null;
    kids.forEach((el, i) => {
      if (!shown[i]) return;
      if (count >= limit) { el.setAttribute("uns-over", ""); firstOver ||= el; return; }
      if (el.matches(ITEM)) count++;
      else if (el.matches("ytd-rich-grid-row")) count += el.querySelectorAll(ITEM).length;
      // a shelf takes a full row, so the next video starts a new row
      else if (count % perRow) count += perRow - (count % perRow);
    });
    // things already hidden by something else stay hidden; tag them too once past the limit
    if (firstOver) {
      let past = false;
      for (const el of kids) { if (el === firstOver) past = true; if (past) el.setAttribute("uns-over", ""); }
    }
    if (!firstOver) { note?.remove(); return; }
    if (!note) {
      note = document.createElement("div");
      note.className = "uns-limit-note";
      note.textContent = "That's all for now. Search for what you came here for.";
    }
    if (note.nextElementSibling !== firstOver) contents.insertBefore(note, firstOver);
  }
  let limitTimer;
  window.addEventListener("resize", () => { clearTimeout(limitTimer); limitTimer = setTimeout(limitHome, 150); });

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
  // A sidebar section that holds only "Report history" (signed out) is tagged so
  // it can be hidden whole, with its divider, instead of left empty.
  const RH = 'a[href*="reporthistory"], a[title="Report history"]';
  function markGuideSections() {
    for (const sec of document.querySelectorAll("ytd-guide-section-renderer")) {
      const entries = sec.querySelectorAll("ytd-guide-entry-renderer");
      const only = entries.length > 0 && [...entries].every(e => e.querySelector(RH));
      sec.toggleAttribute("uns-only-rh", only);
    }
  }

  // ---- GIFs in comments ---------------------------------------------------------
  // Any picture or animated clip in a comment that isn't an avatar, emoji or
  // badge, and is GIF-sized or comes from a GIF library, is tagged [uns-gif].
  // A comment with nothing else in it is tagged whole.
  const COMMENT = "ytd-comment-view-model, ytd-comment-renderer, ytm-comment-renderer, ytm-comment-view-model";
  const NOT_GIF = "#author-thumbnail, [id*='avatar'], [class*='Avatar'], [class*='avatar'], .ytAttributedStringInlineBlockMod, " +
    "#creator-heart, ytd-creator-heart-renderer, ytd-author-comment-badge-renderer, #vote-count-left, #toolbar, #action-buttons, " +
    "ytd-comment-engagement-bar, ytd-comment-replies-renderer, yt-sub-thread, #replies, #sponsor-comment-badge, yt-icon, svg";
  const GIF_SRC = /tenor\.com|giphy\.com|\.gif(\?|$)|\.mp4(\?|$)/i;
  let gifTimer = null, gifLast = 0;
  function markGifs() {
    if (!/^\/(watch|shorts)/.test(location.pathname)) return;
    const wait = 400 - (Date.now() - gifLast);
    if (wait > 0) { if (!gifTimer) gifTimer = setTimeout(() => { gifTimer = null; markGifs(); }, wait); return; }
    gifLast = Date.now();
    for (const c of document.querySelectorAll(COMMENT)) {
      if (c.parentElement?.closest(COMMENT)) continue; // inner part of another comment element
      let found = false;
      for (const m of c.querySelectorAll("img, video, picture")) {
        if (m.closest(NOT_GIF) || m.closest(COMMENT) !== c) continue;
        const r = m.getBoundingClientRect();
        const src = m.currentSrc || m.src || m.getAttribute("src") || m.querySelector?.("source")?.src || "";
        if (!(r.width >= 48 && r.height >= 48) && !GIF_SRC.test(src)) continue;
        // hide the GIF with any wrapper that holds nothing else
        let box = m;
        while (box.parentElement && box.parentElement !== c && box.parentElement.children.length === 1 &&
               !box.parentElement.matches("#content, #expander, #main, #body, #comment-content, yt-attributed-string")) box = box.parentElement;
        box.setAttribute("uns-gif", "");
        found = true;
      }
      if (!found) continue;
      const text = c.querySelector("#content-text, .comment-text, yt-attributed-string");
      const empty = !text || !text.textContent.trim();
      const whole = c.closest("ytd-comment-thread-renderer, ytm-comment-thread-renderer");
      // a top-level comment that is only a GIF goes with its thread (replies are hidden too)
      (whole && whole.querySelector(COMMENT) === c ? whole : c).toggleAttribute("uns-gif-only", empty);
    }
  }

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
      tagViews(el);
    }
    // Newer cards show just "380K" beside an eye icon; the word "views" is only
    // in the element's aria-label ("380 thousand views").
    for (const el of document.querySelectorAll('[aria-label$=" views" i], [aria-label$=" view" i], [aria-label$=" watching" i], [aria-label*=" watching now" i]')) {
      if (el.hasAttribute("uns-ytviews") || el.closest("button, a[href]") || el.textContent.trim().length > 12) continue;
      tagViews(el);
      const icon = el.previousElementSibling; // the eye icon in front of the number
      if (icon && !icon.textContent.trim() && /LeadingIcon|leading-icon/i.test(icon.className)) icon.setAttribute("uns-ytviews", "");
    }
  }

  function tagViews(el) {
    {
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
      // Creators almost never pin an outside link except to promote something,
      // so a pinned comment with one (linked, or written out like bitdefend.me/x)
      // counts as an ad; otherwise fall back to the sales-phrase list.
      const plainUrl = (text.match(/\b(?:[a-z0-9-]+\.)+(?:com|me|gg|link|io|co|net|org|ly|tv|app|shop|store|xyz)\/\S+/gi) || [])
        .some(u => !/^(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(u));
      const isAd = outsideLink || plainUrl || STRONG_AD.test(text);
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
  Unscroll.onChange(() => { setPageType(); redirectIfNeeded(); applyColumns(); hideShortsChips(); markViews(); limitHome(); expandedFor = null; expandForFullInfo(); });
  applyColumns();

  document.addEventListener("yt-navigate-finish", () => {
    setPageType();
    if (!redirectIfNeeded()) autoplayHandledFor = null;
  });
  Unscroll.onUrlChange(() => { setPageType(); if (!redirectIfNeeded()) autoplayHandledFor = null; });

  setInterval(() => { handleAutoplay(); handleNonStop(); hideShortsChips(); limitHome(); markGifs(); }, 1000);

  // Tag buttons as soon as YouTube renders them (MutationObserver callbacks run
  // before paint, so hidden buttons never flash).
  Unscroll.whenBody(() => {
    markWatchButtons();
    markPinned();
    markViews();
    markGuideSections();
    markGifs();
    limitHome();
    expandForFullInfo();
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => { queued = false; markWatchButtons(); markPinned(); markViews(); markGuideSections(); markGifs(); limitHome(); expandForFullInfo(); });
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
