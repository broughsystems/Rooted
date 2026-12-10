/* Reddit: page-type detection, redirects, and shadow-DOM vote counts. */
(() => {
  const S = () => Unscroll.get();

  // ---- Page type (so CSS can target Home vs. subreddit feeds) ---------------
  function pageType(p = location.pathname) {
    p = p.toLowerCase();
    if (/^\/(best|hot|new|top|rising|controversial)?\/?$/.test(p)) return "home";
    if (p.startsWith("/r/popular")) return "popular";
    if (p.startsWith("/r/all")) return "all";
    if (p.startsWith("/search") || /^\/r\/[^/]+\/search/.test(p)) return "search";
    if (/^\/r\/[^/]+\/comments\//.test(p) || /^\/r\/[^/]+\/s\//.test(p)) return "post";
    if (/^\/r\/[^/]+(\/(hot|new|top|rising|controversial))?\/?$/.test(p)) return "subreddit";
    return "other";
  }
  function setPageType() {
    const type = pageType();
    const prev = document.documentElement?.getAttribute("data-uns-page");
    document.documentElement?.setAttribute("data-uns-page", type);
    if (type === "home") markHomeFeed();
    else if (prev === "home") watchForNewPage();
  }

  // ---- Home feed stays hidden during navigation ------------------------------
  // Tag the feed while on Home. When you navigate away the URL changes before the
  // new page arrives; the tag keeps the old feed hidden until it is removed or
  // replaced by the new page's content.
  const HOME_FEED_SEL = "shreddit-feed, #siteTable, body.listing-page .nav-buttons";
  function markHomeFeed() {
    for (const el of document.querySelectorAll(HOME_FEED_SEL)) el.setAttribute("uns-home-feed", "");
  }
  function unmarkHomeFeed() {
    for (const el of document.querySelectorAll("[uns-home-feed]")) el.removeAttribute("uns-home-feed");
  }
  let leaveTimer = null;
  function watchForNewPage() {
    clearTimeout(leaveTimer);
    const started = Date.now();
    const check = () => {
      if (pageType() === "home") return;                       // came back to Home
      const tagged = document.querySelectorAll("[uns-home-feed]");
      // New content: a feed or post that isn't part of the old Home feed
      const fresh = [...document.querySelectorAll("shreddit-feed, shreddit-post, shreddit-subreddit-header, #siteTable")]
        .some(el => !el.hasAttribute("uns-home-feed") && !el.closest("[uns-home-feed]"));
      if (!tagged.length || fresh || Date.now() - started > 5000) { unmarkHomeFeed(); return; }
      leaveTimer = setTimeout(check, 100);
    };
    check();
  }

  // ---- Redirects --------------------------------------------------------------
  function redirectIfNeeded() {
    const s = S();
    const p = location.pathname.toLowerCase();
    const host = location.hostname;

    if (s.rd_useOld && host !== "old.reddit.com" && !p.startsWith("/media") && !p.startsWith("/gallery")) {
      location.replace("https://old.reddit.com" + location.pathname + location.search + location.hash);
      return true;
    }
    if (s.rd_hidePopular && p.startsWith("/r/popular")) return go("/");
    if (s.rd_hideAll && /^\/r\/all(\/|$)/.test(p)) return go("/");
    if (s.rd_hideExplore && p.startsWith("/explore")) return go("/");
    if (s.rd_hideNews && /^\/news(\/|$)/.test(p)) return go("/");
    return false;
  }
  function go(path) { location.replace(path); return true; }

  // ---- Vote counts inside shadow DOM --------------------------------------
  // shreddit-post and shreddit-comment-action-row render their vote buttons in
  // open shadow roots, which page CSS can't reach. We inject one stylesheet per
  // shadow root, mark the vote cluster, and toggle a host attribute.
  const SHADOW_CSS = `
    :host([uns-hide-score]) [uns-vote] faceplate-number,
    :host([uns-hide-score]) [uns-vote] > span:not(:has(button)) { visibility: hidden !important; }
  `;
  const prepared = new WeakSet();

  function rootOf(el) { return el.openOrClosedShadowRoot || el.shadowRoot || null; }

  function markVoteCluster(scope) {
    for (const up of scope.querySelectorAll("button[upvote]")) {
      let el = up.parentElement;
      while (el && el !== scope && !el.querySelector("button[downvote]")) el = el.parentElement;
      if (el && el !== scope) el.setAttribute("uns-vote", "");
    }
  }

  function prepare(host) {
    const root = rootOf(host);
    if (!root) return false;
    if (!prepared.has(host)) {
      const style = document.createElement("style");
      style.textContent = SHADOW_CSS;
      root.appendChild(style);
      prepared.add(host);
    }
    markVoteCluster(root);
    markVoteCluster(host); // some builds slot the buttons into light DOM
    return true;
  }

  function applyScores() {
    const s = S();
    const hidePost = !!s.rd_hidePostScores;
    const hideComment = !!(s.rd_hideCommentScores && !s.rd_hideComments);
    const targets = [
      ["shreddit-post", hidePost],
      ["shreddit-comment-action-row", hideComment],
      ["shreddit-comment", hideComment]
    ];
    for (const [tag, hide] of targets) {
      for (const host of document.querySelectorAll(tag)) {
        if (hide) {
          if (prepare(host)) host.setAttribute("uns-hide-score", "");
          // light-DOM fallback
          host.querySelectorAll("[uns-vote] faceplate-number").forEach(n => (n.style.visibility = "hidden"));
        } else if (host.hasAttribute("uns-hide-score")) {
          host.removeAttribute("uns-hide-score");
          host.querySelectorAll("[uns-vote] faceplate-number").forEach(n => (n.style.visibility = ""));
        }
      }
    }
  }

  // ---- Left-nav items inside shadow DOM ------------------------------------
  // left-nav-top-section renders Home/Popular/News/Explore in a shadow root,
  // so page CSS can't reach them. Keep one <style> inside it, rebuilt from settings.
  const SHADOW_NAV = [
    ["rd_hidePopular", '#popular-posts, li:has(> a[href*="/r/popular"]), faceplate-tracker:has(#popular-posts)'],
    ["rd_hideNews", '#news-posts, li:has(> a[href*="/news"]), faceplate-tracker:has(#news-posts)'],
    ["rd_hideExplore", '#explore-communities, li:has(> a[href*="/explore"]), faceplate-tracker:has(#explore-communities)'],
    ["rd_hideAll", '#all-posts, li:has(> a[href*="/r/all"]), faceplate-tracker:has(#all-posts)']
  ];
  const navStyles = new WeakMap();

  function applyShadowNav() {
    const s = S();
    const css = SHADOW_NAV.filter(([k]) => s[k]).map(([, sel]) => `${sel} { display: none !important; }`).join("\n");
    for (const host of document.querySelectorAll("left-nav-top-section")) {
      const root = rootOf(host);
      if (!root) continue;
      let style = navStyles.get(host);
      if (!style || !style.isConnected) {
        style = document.createElement("style");
        style.setAttribute("data-unscroll", "");
        root.appendChild(style);
        navStyles.set(host, style);
      }
      if (style.textContent !== css) style.textContent = css;
    }
  }

  // ---- Resources / footer block in the left sidebar --------------------------
  // Find the "Resources" heading and mark its top-level block plus everything
  // after it (Best of Reddit, rules, policies). CSS hides [uns-resources].
  function markResources() {
    const nav = document.querySelector("reddit-sidebar-nav#left-sidebar nav, #left-sidebar nav, reddit-sidebar-nav nav");
    if (!nav) return;
    let label = null;
    const walker = document.createTreeWalker(nav, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (/^\s*resources\s*$/i.test(walker.currentNode.textContent)) { label = walker.currentNode.parentElement; break; }
    }
    if (!label) return;
    // The section itself: its expandable wrapper, else its top-level block in the nav.
    let block = label.closest("faceplate-expandable-section-helper");
    if (!block || !nav.contains(block)) {
      block = label;
      while (block.parentElement && block.parentElement !== nav) block = block.parentElement;
    }
    const mark = el => el.setAttribute("uns-resources", "");
    mark(block);
    const prev = block.previousElementSibling;
    if (prev && prev.tagName === "HR") mark(prev);
    // Everything after it (Best of Reddit, rules, policies) at each level up to
    // the nav, without touching the containers that also hold earlier sections.
    for (let el = block; el && el !== nav; el = el.parentElement)
      for (let sib = el.nextElementSibling; sib; sib = sib.nextElementSibling) mark(sib);
  }

  // ---- Divider lines ----------------------------------------------------------
  // Once sections are hidden their <hr> separators stack up. Keep a divider only
  // when something visible sits between it and the previous divider, and drop
  // dividers left at the very top or bottom.
  const isShown = el => {
    // display:contents wrappers have no box of their own; look at their children
    if (getComputedStyle(el).display === "contents") return [...el.children].some(isShown);
    return el.getClientRects().length > 0 && el.offsetHeight > 0;
  };
  function tidyDividers() {
    const nav = document.querySelector("reddit-sidebar-nav#left-sidebar nav, #left-sidebar nav, reddit-sidebar-nav nav");
    if (!nav) return;
    const containers = new Set([...nav.querySelectorAll("hr")].map(hr => hr.parentElement));
    for (const box of containers) {
      let contentSince = false;   // visible content since the last kept divider
      let anyContent = false;     // visible content anywhere before this point
      let lastKept = null;
      for (const el of box.children) {
        if (el.tagName === "HR") {
          const keep = contentSince && anyContent;
          el.toggleAttribute("uns-hr-hidden", !keep);
          if (keep) { lastKept = el; contentSince = false; }
        } else if (isShown(el)) {
          contentSince = anyContent = true;
        }
      }
      // trailing divider with nothing after it
      if (lastKept && !contentSince) lastKept.setAttribute("uns-hr-hidden", "");
    }
  }

  // ---- "Open in app" prompts --------------------------------------------------
  // Reddit's app-promo elements are custom tags named xpromo-*; CSS can't match a
  // tag-name prefix, so mark them here and let CSS hide [uns-xpromo].
  function markAppPrompts() {
    for (const el of document.body.getElementsByTagName("*"))
      if (el.localName.startsWith("xpromo") && !el.hasAttribute("uns-xpromo")) el.setAttribute("uns-xpromo", "");
    // the promo sheet also locks page scrolling; undo that if it's hidden
    if (S().rd_hideAppPrompts && document.body.style.overflow === "hidden" && document.querySelector("[uns-xpromo]"))
      document.body.style.overflow = "";
  }

  // ---- Search dropdown sections -------------------------------------------------
  // The dropdown (Recent / Trending / Trending Communities) is rendered inside
  // reddit-search-large's shadow DOM, which page CSS and MutationObservers can't
  // see. Find each section by its heading text and hide the heading plus its items.
  // [setting, heading text, heading id pattern]. Reddit's headings (Dec 2026):
  //   div#section_0_pipeline_0_recent_query      "Recent"
  //   div#section_0_pipeline_1_trending_query    "Trending"
  //   div#subreddit_typeahead_section            "Trending Communities"
  // all inside ul#reddit-trending-searches-partial-container in the shadow root.
  const SEARCH_SECTIONS = [
    // order matters: "Trending Communities" must be tested before "Trending"
    ["rd_hideTrendingCommunities", /^trending communities$/i, /subreddit_typeahead_section/],
    ["rd_hideTrending", /^trending( today| searches| now)?$/i, /trending_query/],
    ["rd_hideSearchRecent", /^recent( searches)?$/i, /recent_query/]
  ];
  const hiddenBySearch = new Set();

  function* shadowRootsUnder(root) {
    yield root;
    for (const el of root.querySelectorAll("*")) {
      const sr = el.openOrClosedShadowRoot || el.shadowRoot;
      if (sr) yield* shadowRootsUnder(sr);
    }
  }
  function sectionOf(text, id) {
    for (const [key, re] of SEARCH_SECTIONS) if (text && re.test(text)) return key;
    // Heading text changed? Fall back to the id, but only for a short heading
    // (the communities id may also be used while typing, for real suggestions).
    for (const [key, , idRe] of SEARCH_SECTIONS) if (id && idRe.test(id) && text && text.length < 40 && /recent|trending/i.test(text)) return key;
    return null;
  }
  function hideEl(el) {
    if (!hiddenBySearch.has(el)) { el.style.setProperty("display", "none", "important"); hiddenBySearch.add(el); }
  }

  function applySearchSections() {
    const s = S();
    const wanted = new Set(SEARCH_SECTIONS.map(([k]) => k).filter(k => s[k] && !s.rd_hideSearch));
    // restore everything first, then re-hide what's wanted (cheap: a few dozen nodes)
    for (const el of hiddenBySearch) if (el.isConnected) el.style.removeProperty("display");
    hiddenBySearch.clear();
    applyTypeaheadRules();
    if (!wanted.size) return;

    for (const host of document.querySelectorAll("reddit-search-large, faceplate-search-input, search-dynamic-id-cache-controller")) {
      for (const root of shadowRootsUnder(host.openOrClosedShadowRoot || host.shadowRoot || host)) {
        // headings: elements whose own text is exactly a section label
        const headings = [];
        for (const el of root.querySelectorAll("*")) {
          const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim();
          const key = sectionOf(own, el.id);
          // Only headings in the empty-search list; Reddit keeps an old hidden
          // "Recent" heading around while you type, which must not take the
          // typing suggestions down with it.
          if (key && el.closest("#reddit-trending-searches-partial-container")) headings.push({ el, key });
        }
        const others = h => headings.filter(x => x !== h).map(x => x.el);
        for (const h of headings) {
          if (!wanted.has(h.key)) continue;
          // Grow from the heading to the largest block that contains no other heading:
          // the whole section when Reddit groups heading + items in one container.
          let block = h.el;
          // Never grow into the part holding the search box itself.
          while (block.parentElement && !others(h).some(o => block.parentElement.contains(o)) &&
                 !block.parentElement.matches("#reddit-trending-searches-partial-container, #search-dropdown-results-container") &&
                 !block.parentElement.querySelector("input, textarea, form")) block = block.parentElement;
          hideEl(block);
          // Flat layout (heading and items as siblings): hide following siblings
          // up to the next heading.
          for (let sib = block.nextElementSibling; sib; sib = sib.nextElementSibling) {
            if (others(h).some(o => sib === o || sib.contains(o))) break;
            hideEl(sib);
          }
        }
      }
    }
  }

  // While typing, Reddit shows one flat list (ul#reddit-typeahead-results-partial-container)
  // where each suggestion is marked only by its icon: clock = your recent searches,
  // trend = trending, search = suggested search; communities have no icon. A style inside the shadow root
  // hides recent/trending ones; host attributes switch the rules on and off.
  const TYPEAHEAD_CSS = `
    :host([uns-hide-recent]) li:has(svg[icon-name="clock"]),
    :host([uns-hide-trending]) li:has(svg[icon-name="trend"]),
    :host([uns-hide-trending]) li:has(svg[icon-name="trending"]),
    :host([uns-hide-suggested]) li:has(svg[icon-name="search"]),
    :host([uns-hide-communities]) li[data-testid="search-sdui-typeahead-suggestion"] { display: none !important; }
  `;
  function applyTypeaheadRules() {
    const s = S();
    for (const host of document.querySelectorAll("reddit-search-large")) {
      const root = host.openOrClosedShadowRoot || host.shadowRoot;
      if (root && !root.querySelector("style[data-unscroll-typeahead]")) {
        const st = document.createElement("style");
        st.setAttribute("data-unscroll-typeahead", "");
        st.textContent = TYPEAHEAD_CSS;
        root.appendChild(st);
      }
      const hideRecent = !!(s.rd_hideSearchRecent && !s.rd_hideSearch);
      const hideTrending = !!(s.rd_hideTrending && !s.rd_hideSearch);
      const hideSuggested = !!(s.rd_hideSearchSuggestions && !s.rd_hideSearch);
      host.toggleAttribute("uns-hide-suggested", hideSuggested);
      const hideCommunities = !!(s.rd_hideSuggestedCommunities && !s.rd_hideSearch);
      host.toggleAttribute("uns-hide-communities", hideCommunities);
      host.toggleAttribute("uns-hide-recent", hideRecent);
      host.toggleAttribute("uns-hide-trending", hideTrending);
      // Same thing directly on the items (works even if :host()/:has() styles don't apply).
      if (!root) continue;
      for (const li of root.querySelectorAll("#reddit-typeahead-results-partial-container li")) {
        const icon = li.querySelector("svg[icon-name]")?.getAttribute("icon-name") || "";
        const community = li.getAttribute("data-testid") === "search-sdui-typeahead-suggestion";
        if ((hideRecent && icon === "clock") || (hideTrending && /^trend(ing)?$/.test(icon)) ||
            (hideSuggested && icon === "search") || (hideCommunities && community)) hideEl(li);
      }
    }
  }

  // Watch the search box's shadow root directly. MutationObserver callbacks run
  // before the browser paints, so sections are hidden before they're ever shown.
  const watchedSearchRoots = new WeakSet();
  function watchSearchRoots() {
    for (const host of document.querySelectorAll("reddit-search-large")) {
      const root = host.openOrClosedShadowRoot || host.shadowRoot;
      if (!root || watchedSearchRoots.has(root)) continue;
      watchedSearchRoots.add(root);
      // childList + characterData only: our own style changes (attributes) don't retrigger it
      new MutationObserver(() => applySearchSections())
        .observe(root, { childList: true, subtree: true, characterData: true });
      applySearchSections();
    }
  }

  // ---- Wiring -------------------------------------------------------------
  setPageType();
  redirectIfNeeded();
  Unscroll.onChange(() => {
    setPageType(); redirectIfNeeded(); applyScores(); applyShadowNav(); applySearchSections();
    requestAnimationFrame(tidyDividers); // after the new CSS has applied
  });
  Unscroll.onUrlChange(() => { setPageType(); redirectIfNeeded(); });

  Unscroll.whenBody(() => {
    setPageType();
    applyScores();
    applyShadowNav();
    markResources();
    markAppPrompts();
    requestAnimationFrame(tidyDividers);
    watchSearchRoots();
    // Safety net in case a shadow root is attached after we looked (rare):
    // re-check while the search box is in use.
    const searchActive = () => !!document.querySelector("reddit-search-large:focus-within, faceplate-search-input:focus-within") ||
      document.activeElement?.closest?.("reddit-search-large, search-dynamic-id-cache-controller");
    setInterval(() => { watchSearchRoots(); if (searchActive()) applySearchSections(); }, 500);
    document.addEventListener("focusin", () => { watchSearchRoots(); applySearchSections(); }, true);
    let queued = false;
    new MutationObserver(() => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; if (pageType() === "home") markHomeFeed(); applyScores(); applyShadowNav(); markResources(); markAppPrompts(); tidyDividers(); watchSearchRoots(); });
    }).observe(document.body, { childList: true, subtree: true });
  });
})();
