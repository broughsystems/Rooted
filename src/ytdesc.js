/* Ads and self-promotion in YouTube descriptions.

   A description is one block of text where only line breaks separate the lines,
   so single lines can't be hidden with CSS alone. When a line needs hiding,
   YouTube's own text is hidden (left untouched, so YouTube keeps working with it)
   and a copy without those lines is shown in its place. Clicks on links in the
   copy are passed to the matching link in YouTube's text, so timestamps, channel
   links and redirects behave exactly as before.

   Lines are sorted by what they say and where their links go:
   - ad: discount codes, "% off", deals, sponsors, affiliate links, known sponsors,
     and shout-outs ("thank you to X: link")
   - kept: links that belong with the video (sources, papers, docs, downloads,
     GitHub, Wikipedia, credits), unless they carry a code or known advertiser
   - promo: the creator's own socials, newsletter, merch, Patreon, "follow me"   */
(() => {
  const S = () => Unscroll.get();

  // Clear ad wording: enough on its own.
  const AD_RE = new RegExp([
    "\\b(use|with|enter) (my |the |our )?(code|coupon)\\b", "\\bpromo ?code\\b",
    "\\b\\d{1,3}\\s?% (off|discount)\\b", "\\bcoupon\\b", "\\bsponsor(ed|s|ing|ship)?\\b", "\\baffiliate\\b",
    "\\bfree trial\\b", "\\bmoney.back guarantee\\b", "\\boff your first\\b", "\\bpaid promotion\\b",
    "\\bthanks? (to )?\\S+ for sponsoring\\b", "\\bas an amazon associate\\b"
  ].join("|"), "i");
  // "code PEWDIEPIE": a code in capitals (case-sensitive on purpose).
  const CODE_RE = /\b[Cc]ode:?\s+"?[A-Z0-9]{3,}\b/;
  // Weaker wording: only counts on a line that also links outside YouTube.
  const AD_WEAK_RE = /\b(discount|deals?|black friday|cyber monday|sale|exclusive|get \d+ (extra |free |bonus )?(months?|weeks?|days?)|free shipping|commission|use my link|sign up)\b/i;
  // Shout-outs: "Big thank you to Cortical Labs: link". Only with an outside link.
  const SHOUTOUT_RE = /\b(thanks?( you)?( so much| again)?|shout ?outs?( to)?|big (thanks|shout ?out)) (to )?(?!you\b|everyone\b|all\b|my (patrons|supporters|members)\b)\S+|\b(brought to you by|in partnership with|partnered with|made possible by|supported by|presented by|powered by|courtesy of|check out (our friends|my friends) at)\b/i;
  // Useful links that belong with the video. Weak signs (deal, thank you…)
  // never hide these; only clear ad signs (a code, a known advertiser) do.
  const USEFUL_RE = /\b(sources?|references?|citations?|papers?|study|studies|research|article|docs|documentation|download|repo(sitory)?|source code|github|mentioned (in|on) (the|this) video|links? from (the|this) video|resources?|further reading|datasets?|credits?|footage|music by|art by|animation by|edited by|editor|thumbnail by|songs?|tracklist|map|guide|wiki|transcript|slides|notes|chapters|timestamps)\b/i;
  const USEFUL_HOSTS = /(^|\.)(github\.com|gitlab\.com|codeberg\.org|sourceforge\.net|wikipedia\.org|wikimedia\.org|arxiv\.org|doi\.org|scholar\.google\.com|pubmed\.ncbi\.nlm\.nih\.gov|ncbi\.nlm\.nih\.gov|nature\.com|science\.org|sciencedirect\.com|springer\.com|jstor\.org|archive\.org|stackoverflow\.com|readthedocs\.io|python\.org|mozilla\.org|gnu\.org|kernel\.org|archlinux\.org|nexusmods\.com|steamcommunity\.com|store\.steampowered\.com|[a-z0-9-]+\.(gov|edu|ac\.uk))$/i;

  // Advertisers that show up in descriptions again and again.
  const AD_HOSTS = /(^|\.)(nordvpn|nordpass|expressvpn|surfshark|incogni|saily|hostinger|squarespace|skillshare|audible|joinhoney|manscaped|betterhelp|brilliant|ground\.news|athleticgreens|drinkag1|displate|hellofresh|factor75|ridge|raidshadowlegends|plarium|operagx|aura|rocketmoney|privateinternetaccess|curiositystream|dashlane|helixsleep|mudwtr|liquid-iv|ladderlife|policygenius|ritual|blinkist|magicspoon|gamersupps|gfuel|raycon|noom|storyworth|bitdefender|cometeer|mintmobile|kiwico|ekster|hims|shopify|wix|nebula)\.(com|tv|io|co|net|app|gg|me)$/i;
  const AFFILIATE_HOSTS = /(^|\.)(amzn\.to|amzn\.eu|geni\.us|shareasale\.com|go\.skimresources\.com|howl\.me|rstyle\.me|shopmy\.us)$/i;
  const PROMO_HOSTS = /(^|\.)(tiktok\.com|instagram\.com|twitter\.com|x\.com|twitch\.tv|facebook\.com|fb\.com|discord\.gg|discord\.com|patreon\.com|snapchat\.com|threads\.net|bsky\.app|kick\.com|linktr\.ee|beacons\.ai|substack\.com|beehiiv\.com|ko-fi\.com|buymeacoffee\.com|teespring\.com|spreadshop\.com|fourthwall\.com|creator-spring\.com|merchbar\.com|spotify\.com|music\.apple\.com|podcasts\.apple\.com|soundcloud\.com|bandcamp\.com|reddit\.com|linkedin\.com|tumblr\.com|onlyfans\.com|cameo\.com|throne\.com|streamelements\.com|streamlabs\.com)$/i;
  const PROMO_RE = /\b(follow (me|us)|subscribe|newsletter|merch|patreon|socials?:|my (tiktok|instagram|insta|twitter|twitch|discord|podcast|store|shop|website|second channel)|official .{0,40}(tiktok|instagram|stream|twitter|twitch|discord)|second channel|clips channel|join (the|my|our) (discord|community|membership)|business (inquiries|enquiries|email)|support (me|the channel)|live on (twitch|kick|youtube|tiktok)|(streams?|streaming) (on|at) (twitch|kick)|new (videos?|uploads?|episodes?) every|uploads? every)\b/i;

  // Where a link really goes (YouTube wraps outside links in /redirect?q=…).
  function dest(href) {
    try {
      const u = new URL(href, location.origin);
      if (/youtube\.com$/.test(u.hostname) && u.pathname === "/redirect") return new URL(u.searchParams.get("q"));
      return u;
    } catch { return null; }
  }
  function urlKind(u) {
    const host = u.hostname.replace(/^www\./, "");
    if (AD_HOSTS.test(host) || AFFILIATE_HOSTS.test(host) || /[?&](tag|aff|affiliate|ref|ref_id|aff_id)=/.test(u.search)) return "ad";
    if (PROMO_HOSTS.test(host)) return "promo";
    return null;
  }
  function linkKind(a) {
    const u = dest(a.getAttribute("href") || "");
    return u ? urlKind(u) : null;
  }
  // Addresses typed as plain text ("twitch.tv/ohnepixel"), which YouTube doesn't
  // turn into links.
  const TEXT_URL_RE = /(?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:com|tv|gg|io|co|net|org|me|app|ee|ai|us|uk|de|fm|link|shop|store|xyz)(?:\/[^\s)]*)?/gi;
  function textUrls(text) {
    const out = [];
    for (const m of text.matchAll(TEXT_URL_RE)) {
      if (/@/.test(text[m.index - 1] || "")) continue; // part of an email address
      try { out.push(new URL(/^https?:/i.test(m[0]) ? m[0] : "https://" + m[0])); } catch {}
    }
    return out;
  }
  const isYouTube = u => /(^|\.)(youtube\.com|youtu\.be)$/.test(u.hostname);
  function useful(text, urls) {
    return USEFUL_RE.test(text) || urls.some(u => USEFUL_HOSTS.test(u.hostname.replace(/^www\./, "")));
  }
  function classify(text, links) {
    const urls = [...links.map(a => dest(a.getAttribute("href") || "")).filter(Boolean), ...textUrls(text)];
    const kinds = urls.map(urlKind);
    if (kinds.includes("ad") || AD_RE.test(text) || CODE_RE.test(text)) return "ad";
    const outsideLink = urls.some(u => !isYouTube(u) && urlKind(u) !== "promo");
    if (outsideLink && !useful(text, urls) && (AD_WEAK_RE.test(text) || SHOUTOUT_RE.test(text))) return "ad";
    if (kinds.includes("promo") || PROMO_RE.test(text)) return "promo";
    return null;
  }

  // ---- splitting YouTube's text into lines ------------------------------------------
  // Each line is a list of pieces (copies of YouTube's spans), plus its text and links.
  function splitLines(host) {
    const lines = [];
    let cur = { pieces: [], text: "", links: [] };
    const end = () => { lines.push(cur); cur = { pieces: [], text: "", links: [] }; };
    let linkIdx = 0;
    const add = (node, text, links) => {
      cur.pieces.push(node);
      cur.text += text;
      cur.links.push(...links);
      if (text.endsWith("\n")) end();
    };
    for (const child of host.childNodes) {
      const text = child.textContent;
      const anchors = child.nodeType === 1 ? [...(child.matches("a") ? [child] : child.querySelectorAll("a"))] : [];
      const plain = child.nodeType === 3 || (anchors.length === 0 && child.children.length === 0);
      if (plain && text.includes("\n")) {
        // split plain text at each line break, keeping the break with its line
        for (const part of text.split(/(?<=\n)/)) {
          const piece = child.nodeType === 3 ? document.createTextNode(part) : child.cloneNode(false);
          if (child.nodeType === 1) piece.textContent = part;
          add(piece, part, []);
        }
      } else {
        const copy = child.cloneNode(true);
        const copies = copy.nodeType === 1 ? (copy.matches("a") ? [copy] : [...copy.querySelectorAll("a")]) : [];
        copies.forEach(a => a.setAttribute("data-uns-link", String(linkIdx++)));
        add(copy, text, anchors);
      }
    }
    if (cur.pieces.length) end();
    return lines;
  }

  function wantedKinds() {
    const s = S();
    if (s.yt_enabled === false || s.yt_hideDescription) return [];
    return [s.yt_hideDescAds && "ad", s.yt_hideDescPromos && "promo"].filter(Boolean);
  }

  // host: YouTube's text to replace. source: where the lines come from (the
  // collapsed preview borrows from the full description, see run()).
  function processHost(host, kinds, source = host, maxLines = 0) {
    const sig = kinds.join() + "|" + host.textContent + "|" + (source === host ? "" : source.textContent);
    const existing = host.__unsCopy;
    if (host.__unsSig === sig && (!existing || existing.isConnected && existing.previousSibling === host)) return;
    host.__unsSig = sig;
    existing?.remove();
    host.__unsCopy = null;
    host.removeAttribute("uns-desc-orig");
    if (!kinds.length) return;

    const blank = l => !l.text.trim();
    const hides = ls => ls.map(l => !blank(l) && kinds.includes(classify(l.text, l.links)));
    // Leave YouTube's text alone when nothing in it needs hiding.
    if (!hides(splitLines(host)).some(Boolean)) return;
    const lines = splitLines(source);
    const hide = hides(lines);
    // Blank lines: keep the spacing between the lines that stay, and drop the
    // gaps the hidden lines leave behind.
    let shownIdx = lines.map((l, i) => i).filter(i => !blank(lines[i]) && !hide[i]);
    // The collapsed preview keeps only its first few lines, like YouTube's own.
    if (maxLines && shownIdx.length > maxLines) {
      shownIdx.slice(maxLines).forEach(i => { hide[i] = true; });
      shownIdx = shownIdx.slice(0, maxLines);
    }
    lines.forEach((l, i) => { if (blank(l)) hide[i] = true; });
    for (let k = 1; k < shownIdx.length; k++) {
      const from = shownIdx[k - 1], to = shownIdx[k];
      const between = [];
      for (let i = from + 1; i < to; i++) between.push(i);
      const blanks = between.filter(i => blank(lines[i]));
      if (!blanks.length) continue;
      if (blanks.length === between.length) { blanks.forEach(i => { hide[i] = false; }); continue; }
      // a hidden line was in between: keep the blank run right before the next
      // shown line, or the first one if there is none there
      let i = to - 1;
      if (!blank(lines[i])) { hide[blanks[0]] = false; continue; }
      while (i > from && blank(lines[i])) { hide[i] = false; i--; }
    }
    const copy = host.cloneNode(false);
    copy.setAttribute("uns-desc-copy", "");
    lines.forEach((l, i) => { if (!hide[i]) copy.append(...l.pieces); });
    // the last shown line shouldn't end with a break
    const last = copy.lastChild;
    if (last && last.textContent.endsWith("\n")) last.textContent = last.textContent.replace(/\n+$/, "");
    copy.addEventListener("click", e => {
      const a = e.target.closest?.("a[data-uns-link]");
      if (!a) return;
      const orig = source.querySelectorAll("a")[+a.dataset.unsLink];
      if (!orig?.isConnected) return;
      e.preventDefault();
      e.stopPropagation();
      orig.click();
    }, true);
    host.after(copy);
    host.__unsCopy = copy;
    host.setAttribute("uns-desc-orig", "");
  }

  // Buttons under the description (IG, TikTok, Twitch…) and "Sponsor" chapters.
  function markExtras() {
    for (const a of document.querySelectorAll("ytd-watch-metadata ytd-video-description-infocards-section-renderer a")) {
      const box = a.closest("button-view-model, yt-button-shape, ytd-button-renderer") || a;
      box.toggleAttribute("uns-desc-promo", linkKind(a) === "promo");
    }
    for (const ch of document.querySelectorAll("ytd-watch-metadata ytd-macro-markers-list-item-renderer")) {
      const title = ch.querySelector("h4, #details h4, .macro-markers")?.textContent || "";
      ch.toggleAttribute("uns-desc-ad", /\b(sponsor(ed|s|ship)?|ad read|ad)\b/i.test(title));
    }
  }

  function run() {
    const kinds = wantedKinds();
    const HOST = "yt-attributed-string > span.ytAttributedStringHost:not([uns-desc-copy])";
    for (const ex of document.querySelectorAll("ytd-watch-metadata ytd-text-inline-expander")) {
      const full = ex.querySelector("#expanded " + HOST);
      for (const host of ex.querySelectorAll(HOST)) {
        const preview = full && host !== full && host.closest("#snippet, #attributed-snippet-text");
        processHost(host, kinds, preview ? full : host, preview ? 2 : 0);
      }
    }
    // copies whose original was replaced by YouTube
    for (const copy of document.querySelectorAll("[uns-desc-copy]"))
      if (!copy.previousSibling || copy.previousSibling.__unsCopy !== copy) copy.remove();
    markExtras();
  }

  Unscroll.onChange(run);
  Unscroll.whenBody(() => {
    run();
    let queued = false;
    // Only video pages have descriptions, and only changes inside the video's
    // info box matter, so the rest of YouTube's page changes are ignored.
    new MutationObserver(records => {
      if (queued || !location.pathname.startsWith("/watch")) return;
      if (!records.some(r => (r.target.nodeType === 1 ? r.target : r.target.parentElement)?.closest?.("ytd-watch-metadata"))) return;
      queued = true;
      queueMicrotask(() => { queued = false; run(); });
    }).observe(document.body, { childList: true, subtree: true });
    // catches the info box appearing after a page change
    setInterval(() => { if (location.pathname.startsWith("/watch")) run(); }, 1000);
  });
})();
