/* Pinned videos: pin the video you are watching (button next to Like), and see your
   pins in a row at the top of YouTube Home (even when the Home feed is hidden).

   Video pins are stored as { id, t (title), c (channel), v (views), d (upload
   date, seconds), l (length, seconds) }, playlist and course pins as described
   at playlistPin(), under "ytPins" in
   storage.sync (so they follow you through Firefox Sync), falling back to
   storage.local. Thumbnails come from YouTube's own image server (i.ytimg.com),
   the same place YouTube loads them from. Views, date and length are read from
   the watch page when you pin a video and refreshed whenever you watch it again.
   Channel pictures are kept per computer in storage.local ("ytPinAvatars"). */
(() => {
  const S = () => Unscroll.get();
  const KEY = "ytPins";
  const MAX = 40; // keeps the list under Firefox Sync's 8 KB-per-item limit
  const AV_KEY = "ytPinAvatars";
  let pins = [];
  let avatars = {};

  // ---- storage -----------------------------------------------------------------
  async function load() {
    pins = await unscrollLoadPins();
    avatars = (await browser.storage.local.get(AV_KEY))[AV_KEY] || {};
    update();
  }
  async function save() { await unscrollSavePins(pins); }
  // Pinning waits for the saved list, so a click during page load can't
  // overwrite your pins with a list holding only the new one.
  let ready = null;
  browser.storage.onChanged.addListener(changes => {
    if (changes[KEY]) { ready = load(); }
    if (changes[AV_KEY]) { avatars = changes[AV_KEY].newValue || {}; renderedSig = ""; update(); }
  });

  const isPinned = id => pins.some(p => p.id === id);
  async function togglePin(info) {
    await ready;
    if (!info?.id) return;
    if (isPinned(info.id)) pins = pins.filter(p => p.id !== info.id);
    else {
      if (pins.length >= MAX) { flashLimit(); return; }
      if (info.k === "p") pins.push(playlistPin(info));
      else {
        pins.push(Object.assign({ id: info.id, t: cleanTitle(info.t).slice(0, 80), c: (info.c || "").trim().slice(0, 40) },
                                readStats(info.id)));
        saveAvatar(info.id);
      }
    }
    update();
    await save();
  }

  // ---- views, date, length and channel picture from the watch page ------------------
  const UNIT = { y: 31536000, year: 31536000, mo: 2592000, month: 2592000, w: 604800, week: 604800,
                 d: 86400, day: 86400, h: 3600, hour: 3600, min: 60, minute: 60 };
  function num(str, suffix) {
    const n = parseFloat(str.replace(/,/g, ""));
    return Math.round(n * ({ K: 1e3, M: 1e6, B: 1e9 }[(suffix || "").toUpperCase()] || 1));
  }
  // Only trusted once YouTube has switched the page to this video, so stats from
  // the previous video are never saved by mistake.
  let urlChangedAt = 0;
  function onVideo(id) {
    return Date.now() - urlChangedAt > 1500 && location.pathname === "/watch" && new URLSearchParams(location.search).get("v") === id &&
      document.querySelector("ytd-watch-flexy")?.getAttribute("video-id") === id;
  }
  // YouTube's own player knows the video it's playing: its id, views, length
  // and upload date. Read straight from it (Firefox lets content scripts reach
  // page objects through wrappedJSObject); the page text is the fallback.
  function playerStats(id) {
    try {
      const player = document.querySelector("#movie_player, #player-container-id #movie_player");
      const r = (player?.wrappedJSObject || player)?.getPlayerResponse?.();
      const vd = r?.videoDetails;
      if (!vd || vd.videoId !== id) return null;
      const out = {};
      const v = parseInt(vd.viewCount); if (v) out.v = v;
      const l = parseInt(vd.lengthSeconds); if (l) out.l = l;
      const mf = r.microformat?.playerMicroformatRenderer;
      const d = Date.parse(mf?.publishDate || mf?.uploadDate || ""); if (d) out.d = Math.round(d / 1000);
      return out;
    } catch { return null; }
  }
  function readStats(id) {
    const fromPlayer = playerStats(id);
    if (fromPlayer && fromPlayer.v && fromPlayer.d) return fromPlayer;
    const out = { ...(fromPlayer || {}) };
    if (!onVideo(id)) return out;
    // Structured data in the page, when it belongs to this video.
    if (document.querySelector('meta[itemprop="identifier"]')?.content === id) {
      for (const st of document.querySelectorAll('[itemprop="interactionStatistic"]')) {
        if (/WatchAction/.test(st.querySelector('[itemprop="interactionType"]')?.content || ""))
          out.v = parseInt(st.querySelector('[itemprop="userInteractionCount"]')?.content) || undefined;
      }
      const d = Date.parse(document.querySelector('meta[itemprop="datePublished"], meta[itemprop="uploadDate"]')?.content || "");
      if (d) out.d = Math.round(d / 1000);
      const m = (document.querySelector('meta[itemprop="duration"]')?.content || "").match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
      if (m) out.l = (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0);
    }
    // Otherwise the line under the title ("1.5M views  1y ago" or the full form).
    const info = document.querySelector("ytd-watch-metadata #info")?.textContent || "";
    if (!out.v) { const m = info.match(/([\d.,]+)\s*([KMB])?\s*views/i); if (m) out.v = num(m[1], m[2]); }
    if (!out.d) {
      const abs = info.match(/[A-Z][a-z]{2,8}\.? \d{1,2}, \d{4}/);
      const rel = info.match(/(\d+)\s*(year|month|week|day|hour|minute|y|mo|w|d|h|min)s?\s+ago/i);
      if (abs && Date.parse(abs[0])) out.d = Math.round(Date.parse(abs[0]) / 1000);
      else if (rel) out.d = Math.round(Date.now() / 1000 - (+rel[1]) * UNIT[rel[2].toLowerCase()]);
    }
    if (!out.l) {
      const player = document.querySelector("#movie_player");
      const v = document.querySelector("#movie_player video");
      if (v && isFinite(v.duration) && v.duration > 0 && !player?.classList.contains("ad-showing")) out.l = Math.round(v.duration);
    }
    for (const k in out) if (!out[k]) delete out[k];
    return out;
  }
  async function saveAvatar(id) {
    const src = document.querySelector("ytd-watch-metadata #owner #avatar img, ytd-video-owner-renderer #avatar img")?.src || "";
    if (!onVideo(id) || !/^https:\/\/yt\d\.(ggpht|googleusercontent)\.com\//.test(src)) return;
    const url = src.replace(/=s\d+.*$/, "=s88-c-k-c0x00ffffff-no-rj");
    if (avatars[id] === url) return;
    avatars[id] = url;
    for (const k of Object.keys(avatars)) if (!isPinned(k)) delete avatars[k];
    await browser.storage.local.set({ [AV_KEY]: avatars });
  }
  // Watching a pinned video refreshes its numbers (once per visit).
  let refreshedFor = "";
  function refreshPinned() {
    const id = location.pathname === "/watch" && new URLSearchParams(location.search).get("v");
    if (!id || id === refreshedFor || !isPinned(id)) return;
    const st = readStats(id);
    if (!st.v || !st.d) return; // not loaded yet; try again on the next update
    refreshedFor = id;
    const p = pins.find(x => x.id === id);
    const changed = ["v", "d", "l"].some(k => st[k] && st[k] !== p[k]);
    saveAvatar(id);
    if (!changed) return;
    Object.assign(p, st);
    save();
  }

  // Same short forms as YouTube's cards: "887K", "1.5M", "4d ago", "6mo ago".
  function shortViews(n) {
    for (const [v, s] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]])
      if (n >= v) { const x = n / v; return (x < 10 ? Math.floor(x * 10) / 10 : Math.floor(x)) + s; }
    return String(n);
  }
  function shortAge(sec) {
    const ago = Math.max(0, Date.now() / 1000 - sec);
    for (const [u, s] of [[31536000, "y"], [2592000, "mo"], [604800, "w"], [86400, "d"], [3600, "h"], [60, "min"]])
      if (ago >= u) return Math.floor(ago / u) + s + " ago";
    return "just now";
  }
  function longViews(n) { return n.toLocaleString("en-US") + " views"; }
  function clock(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0");
  }

  // ---- helpers --------------------------------------------------------------------
  // YouTube's title element sometimes holds the title twice ("AbcAbc"); keep one.
  function cleanTitle(t) {
    t = (t || "").replace(/\s+/g, " ").trim();
    const half = t.length / 2;
    if (t.length % 2 === 0 && t.slice(0, half) === t.slice(half)) return t.slice(0, half);
    return t;
  }
  function videoIdFrom(href) {
    try {
      const u = new URL(href, location.origin);
      if (!/(^|\.)youtube\.com$/.test(u.hostname)) return null;
      if (u.pathname === "/watch") return u.searchParams.get("v");
      const m = u.pathname.match(/^\/shorts\/([\w-]{6,})/);
      return m ? m[1] : null;
    } catch { return null; }
  }
  const SVG_NS = "http://www.w3.org/2000/svg";
  function pinIcon() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", "18");
    svg.setAttribute("height", "18");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", "M16 3a1 1 0 0 1 .7 1.7L15 6.4V11l2.7 2.7A1 1 0 0 1 17 15.4h-4V21a1 1 0 0 1-2 0v-5.6H7a1 1 0 0 1-.7-1.7L9 11V6.4L7.3 4.7A1 1 0 0 1 8 3h8Z");
    svg.append(path);
    return svg;
  }
  function svgIcon(d, size) {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("fill", "currentColor");
    path.setAttribute("d", d);
    svg.append(path);
    return svg;
  }
  const PLAY_D = "M5 4.623v14.755a1.5 1.5 0 002.261 1.294l12.766-7.51L22 12.002l-1.973-1.162L7.26 3.33A1.5 1.5 0 005 4.623Zm2 13.88V5.497L18.056 12 7 18.503Z";
  const LIST_D = "M4 6h12v2H4zm0 5h12v2H4zm0 5h8v2H4zm14-2.5V20l5-3.25z";
  const CHEVRON_D = { left: "M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z", right: "M8.59 16.59 10 18l6-6-6-6-1.41 1.41L13.17 12z" };
  function el(tag, cls, ...kids) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    e.append(...kids);
    return e;
  }

  // ---- pin button on the watch page -------------------------------------------------
  function addWatchButton() {
    const row = document.querySelector("ytd-watch-metadata #top-level-buttons-computed");
    let btn = document.querySelector(".uns-pin-watch:not(.uns-pin-list)");
    const show = S().yt_pinButtons !== false && S().yt_enabled !== false && location.pathname === "/watch" && row;
    if (!show) { btn?.remove(); return; }
    if (!btn || !row.contains(btn)) {
      btn?.remove();
      btn = el("button", "uns-pin-watch", pinIcon(), el("span"));
      btn.type = "button";
      btn.addEventListener("click", e => {
        e.preventDefault(); e.stopPropagation();
        const id = new URLSearchParams(location.search).get("v");
        const t = cleanTitle(document.querySelector("ytd-watch-metadata h1 yt-formatted-string")?.textContent ||
                             document.querySelector("ytd-watch-metadata h1")?.textContent);
        const c = document.querySelector("ytd-watch-metadata ytd-channel-name a, ytd-watch-metadata #owner #channel-name a")?.textContent.trim();
        togglePin({ id, t, c });
      });
      row.appendChild(btn);
    }
    const pinned = isPinned(new URLSearchParams(location.search).get("v"));
    btn.classList.toggle("uns-pinned", pinned);
    btn.querySelector("span").textContent = pinned ? "Pinned" : "Pin";
    btn.title = pinned ? "Unpin from Home" : "Pin to the top of Home";
  }

  // ---- pin button on playlist and course pages ---------------------------------------
  // Playlist pins: { id (list id), k: "p", t, c, f (first video, for the
  // thumbnail), n (number of videos), cs: 1 for a course }.
  function playlistPin(info) {
    const p = { id: info.id, k: "p", t: cleanTitle(info.t).slice(0, 80), c: (info.c || "").trim().slice(0, 40) };
    if (info.f) p.f = info.f;
    if (info.n) p.n = info.n;
    if (info.cs) p.cs = 1;
    return p;
  }
  function playlistHeader() {
    if (location.pathname !== "/playlist") return null;
    return document.querySelector('ytd-browse[page-subtype="playlist"]:not([hidden]) ytd-playlist-header-renderer, ' +
                                  'ytd-browse[page-subtype="playlist"]:not([hidden]) yt-page-header-view-model');
  }
  // Read the playlist from its page, only once the header belongs to this list.
  function readPlaylist() {
    const id = new URLSearchParams(location.search).get("list");
    const h = playlistHeader();
    if (!id || !h || Date.now() - urlChangedAt < 1500) return null;
    const play = [...h.querySelectorAll('a[href*="list="]')].map(a => a.getAttribute("href"));
    if (!play.some(href => href.includes("list=" + id))) return null;
    const t = (h.querySelector("#title-display #text, #title-display, h1") || {}).textContent;
    const vis = e => e.getClientRects().length > 0;
    const c = [...h.querySelectorAll('a[href^="/@"], a[href^="/channel/"]')].find(vis)?.textContent;
    const text = h.textContent.replace(/\s+/g, " ");
    const n = parseInt((text.match(/(\d[\d,]*)\s*(videos?|lessons?)/i) || [])[1]?.replace(/,/g, "")) || 0;
    const first = play.map(href => new URLSearchParams(href.split("?")[1] || "").get("v")).find(Boolean) ||
      new URLSearchParams((document.querySelector("ytd-playlist-video-renderer a#thumbnail")?.getAttribute("href") || "").split("?")[1] || "").get("v");
    const cs = [...h.querySelectorAll("ytd-badge-supported-renderer, yt-badge-supported-renderer, .badges")]
      .some(b => /\bcourse\b/i.test(b.textContent));
    if (!t || !t.trim()) return null;
    return { id, k: "p", t, c, f: first || "", n, cs };
  }
  function addPlaylistButton() {
    const h = playlistHeader();
    const bar = h?.querySelector(".metadata-buttons-wrapper, yt-flexible-actions-view-model");
    let btn = document.querySelector(".uns-pin-list");
    const show = S().yt_pinButtons !== false && S().yt_enabled !== false && bar;
    if (!show) { btn?.remove(); return; }
    if (!btn || !bar.contains(btn)) {
      btn?.remove();
      btn = el("button", "uns-pin-watch uns-pin-list", pinIcon(), el("span"));
      btn.type = "button";
      btn.addEventListener("click", e => {
        e.preventDefault(); e.stopPropagation();
        const id = new URLSearchParams(location.search).get("list");
        if (isPinned(id)) { togglePin({ id }); return; }
        const info = readPlaylist();
        if (info) togglePin(info);
      });
      bar.appendChild(btn);
    }
    const pinned = isPinned(new URLSearchParams(location.search).get("list"));
    btn.classList.toggle("uns-pinned", pinned);
    btn.querySelector("span").textContent = pinned ? "Pinned" : "Pin";
    btn.title = pinned ? "Unpin from Home" : "Pin to the top of Home";
  }
  // ---- pin button in the playlist panel beside a video (watch?v=…&list=…) ----------
  function playlistPanel() {
    const id = location.pathname === "/watch" && new URLSearchParams(location.search).get("list");
    if (!id) return null;
    const p = [...document.querySelectorAll("ytd-playlist-panel-renderer")].find(e => e.getClientRects().length);
    if (!p) return null;
    const titleLink = [...p.querySelectorAll("#header-contents a")].find(a => (a.getAttribute("href") || "").includes("list=" + id));
    return titleLink ? { id, p, titleLink } : null;
  }
  function readPanel() {
    const panel = playlistPanel();
    if (!panel || Date.now() - urlChangedAt < 1500) return null;
    const { id, p, titleLink } = panel;
    const vis = e => e.getClientRects().length > 0;
    const pub = p.querySelector("#publisher-container");
    const c = [...(pub?.querySelectorAll("a") || [])].find(vis)?.textContent ||
      [...(pub?.querySelectorAll("yt-formatted-string, span") || [])].find(e => vis(e) && e.children.length === 0)?.textContent;
    // "1 / 26": the number after the slash is the playlist's length
    const bits = [...(pub?.querySelectorAll("span") || [])].filter(e => vis(e) && e.children.length === 0).map(e => e.textContent.trim());
    const slash = bits.indexOf("/");
    const n = slash >= 0 ? parseInt((bits[slash + 1] || "").replace(/,/g, "")) || 0 : 0;
    const firstHref = p.querySelector("ytd-playlist-panel-video-renderer a#wc-endpoint, ytd-playlist-panel-video-renderer a")?.getAttribute("href") || "";
    const f = new URLSearchParams(firstHref.split("?")[1] || "").get("v") || "";
    const old = pins.find(x => x.id === id);
    return { id, k: "p", t: titleLink.textContent, c, f, n, cs: old?.cs };
  }
  function addPanelButton() {
    const panel = S().yt_pinButtons !== false && S().yt_enabled !== false && playlistPanel();
    let btn = document.querySelector(".uns-pin-panel");
    if (!panel) { btn?.remove(); return; }
    const row = panel.p.querySelector("#playlist-actions");
    const spot = row && row.getClientRects().length ? panel.p.querySelector("#start-actions")
      : panel.p.querySelector("#end-actions-in-header, #header-top-row");
    if (!spot) { btn?.remove(); return; }
    if (!btn || !spot.contains(btn)) {
      btn?.remove();
      btn = el("button", "uns-pin-panel", pinIcon());
      btn.type = "button";
      btn.addEventListener("click", e => {
        e.preventDefault(); e.stopPropagation();
        const id = new URLSearchParams(location.search).get("list");
        if (isPinned(id)) { togglePin({ id }); return; }
        const info = readPanel();
        if (info) togglePin(info);
      });
      if (spot.id === "start-actions") spot.append(btn); else spot.prepend(btn);
    }
    const pinned = isPinned(panel.id);
    btn.classList.toggle("uns-pinned", pinned);
    btn.title = pinned ? "Unpin this playlist from Home" : "Pin this playlist to the top of Home";
    btn.setAttribute("aria-label", btn.title);
  }

  // Opening a pinned playlist refreshes its title, size and first video.
  let listRefreshedFor = "";
  function refreshPlaylist() {
    const id = location.pathname === "/playlist" && new URLSearchParams(location.search).get("list");
    if (!id || id === listRefreshedFor || !isPinned(id)) return;
    const info = readPlaylist();
    if (!info) return;
    listRefreshedFor = id;
    const i = pins.findIndex(x => x.id === id);
    const next = playlistPin(info);
    if (!next.f) next.f = pins[i].f;
    if (JSON.stringify(next) === JSON.stringify(pins[i])) return;
    pins[i] = next;
    save();
  }

  // ---- the "Pinned" row on Home -------------------------------------------------------
  let renderedSig = "";
  function renderShelf() {
    const isHome = location.pathname === "/";
    const host = isHome && (document.querySelector('ytd-browse[page-subtype="home"] #primary') ||
                            document.querySelector('ytd-browse[page-subtype="home"]') ||
                            document.querySelector("ytm-browse"));
    let shelf = document.getElementById("uns-pins");
    const show = S().yt_pins !== false && S().yt_enabled !== false && pins.length && host;
    if (!show) { shelf?.remove(); document.getElementById("uns-rec-head")?.remove(); renderedSig = ""; return; }
    placeRecommendedHeading(shelf);

    const sig = JSON.stringify([pins, avatars, Math.floor(Date.now() / 3600000)]);
    if (shelf && shelf.parentElement === host && host.firstElementChild === shelf && sig === renderedSig) return;
    shelf?.remove();
    shelf = el("section");
    shelf.id = "uns-pins";
    const head = el("div", "uns-pins-head", "Pinned", pinIcon());
    const grid = el("div", "uns-pins-grid");
    for (const p of pins) grid.append(buildCard(p));
    const left = scrollButton("left"), right = scrollButton("right");
    const row = el("div", "uns-pins-row", left, grid, right);
    grid.addEventListener("scroll", () => updateArrows(row), { passive: true });
    shelf.append(head, row);
    // Use the size measured last time at this window width straight away, so the
    // row doesn't appear at one size and jump to another. With nothing saved yet,
    // it stays invisible until measured.
    if (!applyCachedLayout(shelf)) shelf.classList.add("uns-measuring");
    host.prepend(shelf);
    renderedSig = sig;
    placeRecommendedHeading(shelf);
    layoutShelf(true);
  }

  // Each card uses YouTube's own card structure (yt-lockup-view-model >
  // a.ytLockupViewModelContentImage > yt-thumbnail-view-model, and the
  // .ytLockupMetadataViewModelTitle title), so extensions that rewrite thumbnails
  // and titles on YouTube cards, like DeArrow, treat pinned videos the same way.
  function buildCard(p) {
    const list = p.k === "p";
    const href = list ? "/playlist?list=" + encodeURIComponent(p.id) : "/watch?v=" + encodeURIComponent(p.id);
    // Like YouTube's own playlist cards, the thumbnail plays the playlist from its
    // first video. That link carries the video id, so DeArrow can swap the image.
    const thumbHref = list && p.f ? "/watch?v=" + encodeURIComponent(p.f) + "&list=" + encodeURIComponent(p.id) : href;
    const title = cleanTitle(p.t) || (list ? "Playlist" : "Video");
    const img = el("img");
    const thumbId = list ? p.f : p.id;
    if (thumbId) img.src = "https://i.ytimg.com/vi/" + encodeURIComponent(thumbId) + "/mqdefault.jpg";
    img.alt = "";
    img.loading = "lazy";
    const thumb = el("yt-thumbnail-view-model", "", el("div", "ytThumbnailViewModelImage", img));
    if (list) {
      thumb.append(el("div", "uns-duration uns-list-badge", svgIcon(LIST_D, "14"),
        p.n ? p.n + (p.n === 1 ? " video" : " videos") : (p.cs ? "Course" : "Playlist")));
    } else if (p.l) thumb.append(el("div", "uns-duration", clock(p.l)));
    const thumbLink = el("a", "ytLockupViewModelContentImage uns-thumb", thumb);
    thumbLink.href = thumbHref;

    // A playlist's title is its own, so it doesn't use the card title classes that
    // DeArrow rewrites (it would show the first video's title instead).
    const titleText = el("span", list ? "uns-title-text" : "ytAttributedStringHost uns-title-text", title);
    const titleLink = el("a", list ? "uns-title" : "ytLockupMetadataViewModelTitle uns-title", titleText);
    titleLink.href = href;
    const h3 = el("h3", "uns-title-h", titleLink);
    h3.title = title;
    // channel, then "▷ 1.5M" and "1y ago" on one line, like the feed's cards
    const line = el("div", "uns-channel", el("span", "uns-channel-name", p.c || ""));
    if (p.v) {
      const views = el("span", "uns-views", el("span", "uns-play", svgIcon(PLAY_D, "14")), shortViews(p.v));
      views.title = longViews(p.v);
      views.setAttribute("aria-label", longViews(p.v));
      line.append(views);
    }
    if (list) line.append(el("span", "uns-kind", p.cs ? "Course" : "Playlist"));
    if (p.d) {
      const age = el("span", "uns-age", shortAge(p.d));
      age.title = new Date(p.d * 1000).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
      line.append(age);
    }
    const meta = el("div", "ytLockupMetadataViewModelTextContainer uns-meta", h3, line);
    const body = el("div", "uns-body");
    if (!list && avatars[p.id]) {
      const av = el("img", "uns-avatar");
      av.src = avatars[p.id];
      av.alt = "";
      av.loading = "lazy";
      body.append(av);
    }
    body.append(meta);

    const lockup = el("yt-lockup-view-model", "", el("div", "ytLockupViewModelHost uns-lk", thumbLink, body));
    const x = el("button", "uns-unpin", "✕");
    x.type = "button";
    x.title = "Unpin";
    x.setAttribute("aria-label", "Unpin " + title);
    x.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); togglePin({ id: p.id }); });
    const card = el("div", "uns-pin-card", lockup, x);
    card.dataset.id = p.id;
    return card;
  }

  function scrollButton(dir) {
    const b = el("button", "uns-pins-arrow uns-pins-" + dir, svgIcon(CHEVRON_D[dir], "24"));
    b.type = "button";
    b.setAttribute("aria-label", dir === "left" ? "Scroll pinned videos left" : "Scroll pinned videos right");
    b.addEventListener("click", e => {
      e.preventDefault(); e.stopPropagation();
      // Move by whole cards so the row stays lined up with the feed's columns.
      const grid = b.parentElement.querySelector(".uns-pins-grid");
      const cards = grid.children;
      const step = cards.length > 1 ? cards[1].offsetLeft - cards[0].offsetLeft : grid.clientWidth;
      const perView = Math.max(1, Math.floor((grid.clientWidth + 1) / step));
      const target = Math.round(grid.scrollLeft / step) * step + (dir === "left" ? -1 : 1) * perView * step;
      grid.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
    });
    return b;
  }
  function updateArrows(row) {
    const g = row.querySelector(".uns-pins-grid");
    row.toggleAttribute("data-can-left", g.scrollLeft > 4);
    row.toggleAttribute("data-can-right", g.scrollLeft + g.clientWidth < g.scrollWidth - 4);
  }

  // Line the row up with YouTube's feed: same card width, gaps, left/right edges
  // and title fonts as the videos under "Recommended". Measured from the page so
  // it follows YouTube's own responsive layout (and the "Videos per row" setting).
  const LAYOUT_KEY = "__rooted_pins_layout";
  function applyCachedLayout(shelf) {
    let c = null;
    try { c = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "null"); } catch {}
    if (!c || c.w !== innerWidth) return false;
    shelf.style.setProperty("--uns-card-w", c.width + "px");
    shelf.style.setProperty("--uns-gap", c.gap + "px");
    shelf.style.paddingLeft = c.left + "px";
    shelf.style.paddingRight = c.right + "px";
    for (const [k, v] of Object.entries(c.fonts || {})) shelf.style.setProperty(k, v);
    cachedRec = c;
    return true;
  }
  // The "Recommended" heading's spacing from last time, applied as soon as the
  // heading exists, so the feed doesn't start lower and then jump up.
  let cachedRec = null;
  function applyCachedRec(head) {
    if (!cachedRec || cachedRec.w !== innerWidth) return;
    head.style.marginLeft = cachedRec.left + "px";
    if (cachedRec.recMargin) head.style.marginBottom = cachedRec.recMargin;
  }
  // Measuring the feed forces the browser to work out the page layout, so it's
  // only done when something that affects it changed.
  let layoutSig = "";
  function layoutShelf(force = false) {
    const shelf = document.getElementById("uns-pins");
    if (!shelf) return;
    const feedNow = shelf.parentElement?.querySelector("ytd-rich-grid-renderer #contents");
    const sigNow = [innerWidth, location.href, renderedSig.length, feedNow?.childElementCount || 0, shelf.classList.contains("uns-measuring")].join("|");
    if (!force && sigNow === layoutSig) return;
    layoutSig = sigNow;
    const host = shelf.parentElement;
    const hostBox = host.getBoundingClientRect();
    const feed = host.querySelector("ytd-rich-grid-renderer");
    // Measure the feed's card boxes (their width equals the thumbnail's). Using the
    // boxes rather than thumbnails also counts ad cards, which use different markup.
    const thumbs = feed ? [...feed.querySelectorAll("#contents > ytd-rich-item-renderer, #contents ytd-rich-item-renderer")]
      .map(t => t.getBoundingClientRect()).filter(r => r.width > 50) : [];
    let width, gap, left, right;
    // How far the feed's titles sit from the card edge (avatar + gap), so the
    // pinned cards' text lines up with them exactly.
    const firstCard = feed?.querySelector("#contents ytd-rich-item-renderer");
    const textBox = firstCard?.querySelector(".ytLockupMetadataViewModelTextContainer, #meta, #details #meta");
    const avatarBox = firstCard?.querySelector(".ytLockupMetadataViewModelAvatar, yt-decorated-avatar-view-model, #avatar-link");
    if (textBox && avatarBox && avatarBox.getClientRects().length) {
      const g = textBox.getBoundingClientRect().left - avatarBox.getBoundingClientRect().right;
      if (g >= 0 && g < 40) shelf.style.setProperty("--uns-meta-gap", g + "px");
    }
    if (thumbs.length) {
      const row1 = thumbs.filter(r => Math.abs(r.top - thumbs[0].top) < 4);
      width = row1[0].width;
      gap = row1.length > 1 ? row1[1].left - row1[0].right : 16;
      left = row1[0].left - hostBox.left;
      right = hostBox.right - row1[row1.length - 1].right;
    } else {
      // Feed hidden: use YouTube's own items-per-row for the same proportions.
      const perRow = parseInt(feed && getComputedStyle(feed).getPropertyValue("--ytd-rich-grid-items-per-row")) || 3;
      gap = 16; left = right = 24;
      width = (hostBox.width - left - right - gap * (perRow - 1)) / perRow;
    }
    if (width < 120) { layoutSig = ""; return; } // page not laid out yet; try again on the next update
    shelf.style.setProperty("--uns-card-w", width + "px");
    shelf.style.setProperty("--uns-gap", Math.max(0, gap) + "px");
    shelf.style.paddingLeft = left + "px";
    shelf.style.paddingRight = right + "px";
    const rec = document.getElementById("uns-rec-head");
    if (rec) {
      rec.style.marginLeft = left + "px";
      // Same space under "Recommended" as under "Pinned": YouTube pads the top of
      // its feed, so the heading's bottom margin makes up the difference.
      const want = parseFloat(getComputedStyle(shelf.querySelector(".uns-pins-head")).marginBottom) || 16;
      const header = feed?.querySelector("#header");
      const hb = header?.getBoundingClientRect();
      const firstTop = hb && hb.height > 4 ? hb.top : thumbs[0]?.top;
      if (firstTop != null) {
        const gap = firstTop - rec.getBoundingClientRect().bottom;
        const mb = parseFloat(getComputedStyle(rec).marginBottom) || 0;
        if (Math.abs(gap - want) > 1) rec.style.marginBottom = (mb + want - gap) + "px";
      }
    }

    // Same title/channel fonts as the feed's cards.
    const t = feed?.querySelector(".ytLockupMetadataViewModelTitle, #video-title");
    const c = feed?.querySelector(".ytContentMetadataViewModelMetadataText, ytd-channel-name a, #channel-name a");
    // Copied property by property: Firefox gives an empty string for the "font"
    // shorthand, which left the titles at YouTube's tiny 10px base size.
    const copy = (src, name) => {
      if (!src) return;
      const cs = getComputedStyle(src);
      if (!parseFloat(cs.fontSize)) return;
      shelf.style.setProperty(`--uns-${name}-size`, cs.fontSize);
      shelf.style.setProperty(`--uns-${name}-weight`, cs.fontWeight);
      shelf.style.setProperty(`--uns-${name}-lh`, cs.lineHeight);
      shelf.style.setProperty(`--uns-${name}-family`, cs.fontFamily);
    };
    copy(t, "title");
    copy(c, "channel");
    updateArrows(shelf.querySelector(".uns-pins-row"));
    // remember this size for the next visit at this window width, then show the row
    if (thumbs.length) {
      const fonts = {};
      for (const k of ["title", "channel"]) for (const p of ["size", "weight", "lh", "family"]) {
        const v = shelf.style.getPropertyValue(`--uns-${k}-${p}`);
        if (v) fonts[`--uns-${k}-${p}`] = v;
      }
      const mg = shelf.style.getPropertyValue("--uns-meta-gap");
      if (mg) fonts["--uns-meta-gap"] = mg;
      const recMargin = document.getElementById("uns-rec-head")?.style.marginBottom || "";
      try { localStorage.setItem(LAYOUT_KEY, JSON.stringify({ w: innerWidth, width, gap: Math.max(0, gap), left, right, fonts, recMargin })); } catch {}
    }
    shelf.classList.remove("uns-measuring");
  }
  window.addEventListener("resize", () => { clearTimeout(layoutShelf.t); layoutShelf.t = setTimeout(() => layoutShelf(true), 100); });

  // A "Recommended" title between the Pinned row and YouTube's feed, so the two
  // are clearly separate. Skipped when the Home feed is hidden.
  function placeRecommendedHeading(shelf) {
    let head = document.getElementById("uns-rec-head");
    if (!shelf || S().yt_hideHomeFeed) { head?.remove(); return; }
    if (!head) {
      head = el("div", "uns-pins-head", "Recommended");
      head.id = "uns-rec-head";
      applyCachedRec(head);
    }
    if (shelf.nextElementSibling !== head) shelf.after(head);
  }

  let limitTimer;
  function flashLimit() {
    for (const b of document.querySelectorAll(".uns-pin-watch span")) {
      const prev = b.textContent;
      b.textContent = `Max ${MAX} pins`;
      clearTimeout(limitTimer);
      limitTimer = setTimeout(() => { b.textContent = prev; }, 1500);
    }
  }

  // ---- wiring ---------------------------------------------------------------------------
  function update() {
    const path = location.pathname;
    if (path === "/watch") { addWatchButton(); addPanelButton(); refreshPinned(); }
    else document.querySelectorAll(".uns-pin-watch:not(.uns-pin-list), .uns-pin-panel").forEach(b => b.remove());
    if (path === "/playlist" || document.querySelector(".uns-pin-list")) { addPlaylistButton(); refreshPlaylist(); }
    if (path === "/" || document.getElementById("uns-pins")) { renderShelf(); layoutShelf(); }
  }

  ready = load();
  Unscroll.onChange(update);
  document.addEventListener("yt-navigate-start", () => { urlChangedAt = Date.now(); });
  document.addEventListener("yt-navigate-finish", () => { urlChangedAt = Date.now(); renderedSig = ""; update(); });
  Unscroll.onUrlChange(() => { urlChangedAt = Date.now(); renderedSig = ""; refreshedFor = ""; listRefreshedFor = ""; update(); });
  Unscroll.whenBody(() => {
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      // a short delay batches YouTube's bursts of mutations while scrolling, but
      // on Home the Pinned row is drawn right away the first time
      const firstPaint = location.pathname === "/" && pins.length && !document.getElementById("uns-pins");
      if (firstPaint) queueMicrotask(() => { queued = false; update(); });
      else setTimeout(() => { queued = false; update(); }, 150);
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
