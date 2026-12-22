/*
 * Single source of truth for every setting. The options page is generated from
 * this, and content scripts use it for defaults.
 *
 *  key        storage key; toggles become <html data-uns-KEY> attributes the CSS keys off
 *  type       "toggle" (default) | "number" | "select"
 *  master     site-wide on/off switch; when off, every other setting for that site is inactive
 *  coveredBy  parent toggle that already hides everything this one does;
 *             while the parent is on, this row is greyed out (Unhook-style)
 */
// Menu groups: sites with the same "group" share one top-level tab in the menu,
// with a second row of tabs to pick the site. New sites only need group set.
var UNSCROLL_GROUPS = {
  distraction: { title: "Distractions" }
};

var UNSCROLL_SCHEMA = {
  youtube: {
    title: "YouTube",
    group: "distraction",
    prefix: "yt_",
    sections: [
      {
        title: "General",
        items: [
          { key: "yt_enabled", label: "Rooted on YouTube", desc: "Turns every YouTube option on this page on or off at once.", default: true, master: true }
        ]
      },
      {
        title: "Home and Subscriptions",
        items: [
          { key: "yt_hideHomeFeed", label: "Hide the recommended feed on Home", desc: "Home becomes a blank page with just the search bar.", default: false },
          { key: "yt_homeToSubs", label: "Redirect Home to Subscriptions", desc: "Logo and Home button go straight to your subscriptions.", default: false },
          { key: "yt_limitHome", label: "Limit recommended videos", desc: "Home shows only a few rows of recommendations and stops loading more as you scroll.", default: true, coveredBy: "yt_hideHomeFeed" },
          { key: "yt_limitHomeRows", type: "select", label: "Rows to show", desc: "How many rows of recommended videos Home keeps. On a phone you get the same number of videos a computer shows in these rows.", default: "3", needs: "yt_limitHome",
            options: [["1", "1 row"], ["2", "2 rows"], ["3", "3 rows"], ["4", "4 rows"], ["5", "5 rows"]] },
          { key: "yt_hideHomeChips", label: "Hide the topic chip bar", desc: "The 'All / Music / Gaming…' row at the top of Home.", default: true, coveredBy: "yt_hideHomeFeed" },
          { key: "yt_hideHomeShelves", label: "Hide extra shelves", desc: "Breaking news, Playables, 'Explore more topics' and other inserted rows.", default: true, coveredBy: "yt_hideHomeFeed" },
          { key: "yt_hideMostRelevant", label: "Hide \"Most relevant\" on Subscriptions", desc: "The picked-for-you shelf above your latest subscription videos, so the page is just the newest uploads.", default: true },
          { key: "yt_hidePosts", label: "Hide community posts", desc: "Text, image and poll posts from channels mixed into Home and Subscriptions (common on mobile).", default: true },
          { key: "yt_gridColumns", type: "select", label: "Videos per row", desc: "Home, Subscriptions and channel grids (desktop only).", default: "auto",
            options: [["auto", "YouTube default"], ["3", "3"], ["4", "4"], ["5", "5"], ["6", "6"], ["7", "7"]] }
        ]
      },
      {
        title: "Pinned videos",
        items: [
          { key: "yt_pins", label: "Show pinned videos on Home", desc: "Videos, playlists and courses you pin appear in a row at the top of Home, even when the Home feed is hidden.", default: true },
          { key: "yt_pinButtons", label: "Show the Pin button", desc: "A Pin button next to Like while you're watching a video, and next to Save on playlist and course pages.", default: true }
        ]
      },
      {
        title: "Shorts",
        items: [
          { key: "yt_hideShorts", label: "Hide Shorts everywhere", desc: "Shelves on Home, Subscriptions and search, the sidebar entry, channel tabs and notifications.", default: true },
          { key: "yt_redirectShorts", label: "Open Shorts in the normal player", desc: "Any /shorts/ link opens as a regular /watch video, so there's no swipe feed.", default: true }
        ]
      },
      {
        title: "While watching",
        items: [
          { key: "yt_hideRelated", label: "Hide recommended videos sidebar", desc: "The 'up next' column beside the player.", default: true },
          { key: "yt_hideEndscreen", label: "Hide end screen and end cards", desc: "The grid of videos at the end, and the cards creators pin over the last seconds.", default: true },
          { key: "yt_disableAutoplay", label: "Turn off autoplay", desc: "Switches the autoplay toggle off each time a video loads.", default: true },
          { key: "yt_hideInterruptions", label: "Hide the \"Experiencing interruptions?\" pop-up", desc: "The message YouTube shows when playback stalls or it notices an ad blocker. Playback isn't affected.", default: true },
          { key: "yt_nonStop", label: "Auto-dismiss 'Video paused. Continue watching?'", desc: "Clicks the prompt for you and resumes playback (YoutubeNonStop).", default: true },
          { key: "yt_hideLiveChat", label: "Hide live chat", default: false },
          { key: "yt_hideMerch", label: "Hide merch, tickets and offers", default: true },
          { key: "yt_hideMembersFirst", label: "Hide 'Members first' and hype labels", desc: "The membership and hype-points tags in the views/date line.", default: true }
        ]
      },
      {
        title: "Buttons under the video",
        items: [
          { key: "yt_hideJoin", label: "Hide Join buttons", desc: "Channel membership buttons, under videos and on channel pages.", default: true },
          { key: "yt_hideBtnShare", label: "Hide Share", default: true },
          { key: "yt_hideBtnAsk", label: "Hide Ask (AI)", desc: "The sparkle button that asks YouTube's AI about the video. The search box also goes back to saying just \"Search\".", default: true },
          { key: "yt_hideBtnSave", label: "Hide Save", default: false },
          { key: "yt_hideBtnOther", label: "Hide Download, Clip, Thanks and Hype", default: true },
          { key: "yt_hideBtnMore", label: "Hide the ⋯ menu", desc: "The three-dot menu (Report, Transcript and others).", default: true }
        ]
      },
      {
        title: "Description",
        items: [
          { key: "yt_hideDescription", label: "Hide the description", desc: "The description text and everything under \"…more\". The full view count and upload date stay.", default: false },
          { key: "yt_hideDescAds", label: "Hide ads in the description", desc: "Sponsor lines with discount codes, deals and affiliate links, and \"Sponsor\" chapters.", default: true, coveredBy: "yt_hideDescription" },
          { key: "yt_hideDescPromos", label: "Hide self-promotion in the description", desc: "Lines pointing to the creator's TikTok, Instagram, Twitch, newsletter, merch or Patreon, and the social buttons under the description.", default: true, coveredBy: "yt_hideDescription" },
          { key: "yt_hideHowMade", label: "Hide \"How this was made\"", desc: "The section under the description about auto-dubbing, AI use and altered content.", default: true, coveredBy: "yt_hideDescription" },
          { key: "yt_hideHashtags", label: "Hide hashtags", desc: "The #tags after the upload date and above the title.", default: true }
        ]
      },
      {
        title: "Comments",
        items: [
          { key: "yt_hideComments", label: "Hide comments", default: false },
          { key: "yt_hidePinned", label: "Hide pinned comment", desc: "Removes the pinned comment on every video.", default: false, coveredBy: "yt_hideComments" },
          { key: "yt_hidePinnedAds", label: "Hide pinned sponsor comments (experimental)", desc: "Hides the pinned comment when it links somewhere outside YouTube or reads like an ad (promo codes, \"sponsored by\", discounts).", default: true, coveredBy: "yt_hidePinned" },
          { key: "yt_hideCommentGifs", label: "Hide GIFs in comments", desc: "GIFs and pictures in comments. A comment that is only a GIF is hidden whole.", default: true, coveredBy: "yt_hideComments" }
        ]
      },
      {
        title: "Top bar and search",
        items: [
          { key: "yt_hideNotifications", label: "Hide the notification bell", default: true },
          { key: "yt_hideVoiceSearch", label: "Hide voice search", desc: "The microphone button next to the search bar.", default: true },
          { key: "yt_hideSearchShelves", label: "Hide inserted rows in search results", desc: "'People also watched', 'For you', 'Previously watched' and similar.", default: true }
        ]
      },
      {
        title: "Sidebar",
        items: [
          { key: "yt_hideExplore", label: "Hide the Explore section", desc: "Trending, Music, Gaming, News, Sports and so on.", default: true },
          { key: "yt_hideMoreFromYT", label: "Hide the More section", desc: "YouTube TV, YouTube Labs, Charts, Podcasts, Memberships and the other links under \"More\" (or \"More from YouTube\") in the full sidebar.", default: true },
          { key: "yt_hideReportHistory", label: "Hide Report history", desc: "The Report history entry in the sidebar.", default: true },
          { key: "yt_hideGuideFooter", label: "Hide the sidebar footer links", desc: "About, Press, Copyright, Terms, Privacy and the rest at the bottom of the sidebar.", default: true }
        ]
      },
      {
        title: "Focus",
        items: [
          { key: "yt_hideWatched", label: "Hide videos you've already started", desc: "Anything with a red progress bar under the thumbnail.", default: false },
          { key: "yt_monochrome", label: "Monochrome YouTube", desc: "The whole page in grayscale, videos included.", default: false },
          { key: "yt_grayscaleThumbs", label: "Grayscale thumbnails", desc: "Takes the colour out of thumbnails; they regain colour on hover.", default: false, coveredBy: "yt_monochrome" },
          { key: "yt_hideViewCounts", label: "Hide view counts", desc: "On videos, in grids, search, the sidebar and \"watching now\" on streams.", default: false },
          { key: "yt_hideLikeCounts", label: "Hide like counts", desc: "The number on the Like button and on comments. The buttons still work.", default: false },
          { key: "yt_hideChannelPics", label: "Hide channel pictures", desc: "Profile pictures next to videos, under the player, in comments and in the sidebar. Your own account picture stays.", default: false }
        ]
      }
    ]
  },

  reddit: {
    title: "Reddit",
    group: "distraction",
    prefix: "rd_",
    sections: [
      {
        title: "General",
        items: [
          { key: "rd_enabled", label: "Rooted on Reddit", desc: "Turns every Reddit option on this page on or off at once.", default: true, master: true }
        ]
      },
      {
        title: "Feeds",
        items: [
          { key: "rd_hideHomeFeed", label: "Hide Home feed", desc: "The front page shows no posts; search and subreddits still work.", default: true },
          { key: "rd_hideSubFeed", label: "Hide subreddit feeds", desc: "Subreddit pages show only the header. Individual posts still open.", default: false },
          { key: "rd_hideHighlights", label: "Hide community highlights", desc: "The pinned carousel at the top of subreddits.", default: true, coveredBy: "rd_hideSubFeed" },
          { key: "rd_hidePromoted", label: "Hide promoted posts", default: true },
          { key: "rd_hideRelated", label: "Hide 'related posts' under threads", desc: "The 'More posts you may like' section.", default: true }
        ]
      },
      {
        title: "Posts and comments",
        items: [
          { key: "rd_hideComments", label: "Hide comments", default: false },
          { key: "rd_hideCommentScores", label: "Hide comment vote counts", desc: "Vote buttons stay; only the numbers go.", default: false, coveredBy: "rd_hideComments" },
          { key: "rd_hidePostScores", label: "Hide post vote counts", default: false }
        ]
      },
      {
        title: "Search",
        items: [
          { key: "rd_hideSearch", label: "Hide the search bar", default: false },
          { key: "rd_hideSearchRecent", label: "Hide Recent searches", desc: "Your recent searches in the search dropdown, including while you type.", default: true, coveredBy: "rd_hideSearch" },
          { key: "rd_hideTrending", label: "Hide Trending searches", desc: "Trending searches in the search dropdown, including while you type.", default: true, coveredBy: "rd_hideSearch" },
          { key: "rd_hideSearchSuggestions", label: "Hide suggested searches", desc: "The suggestions with a magnifier icon that appear while you type. Community results stay.", default: false, coveredBy: "rd_hideSearch" },
          { key: "rd_hideSuggestedCommunities", label: "Hide suggested communities", desc: "The r/ communities that appear while you type.", default: false, coveredBy: "rd_hideSearch" },
          { key: "rd_hideTrendingCommunities", label: "Hide Trending Communities", desc: "The 'Trending Communities' list in the search dropdown.", default: true, coveredBy: "rd_hideSearch" },
          { key: "rd_hideAnswers", label: "Hide Reddit Answers (AI)", desc: "The AI summary at the top of search results and the Ask tab.", default: true }
        ]
      },
      {
        title: "Left sidebar",
        items: [
          { key: "rd_hideLeftSidebar", label: "Hide the whole left sidebar", default: false },
          { key: "rd_hidePopular", label: "Hide Popular", desc: "Also redirects /r/popular to Home.", default: true, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideNews", label: "Hide News", desc: "Also redirects /news to Home.", default: true, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideExplore", label: "Hide Explore", desc: "Also redirects /explore to Home.", default: true, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideAll", label: "Hide r/All", desc: "Also redirects /r/all to Home.", default: true, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideCustomFeeds", label: "Hide Custom Feeds", default: true, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideRecent", label: "Hide Recent subreddits", default: true, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideCommunities", label: "Hide Communities list", default: false, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideGames", label: "Hide Games on Reddit", desc: "The games drawer in the sidebar and the badge on the menu button.", default: true, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideStartCommunity", label: "Hide 'Start a community'", default: true, coveredBy: "rd_hideLeftSidebar" },
          { key: "rd_hideResources", label: "Hide Resources and footer links", desc: "About, Advertise, Help, Blog, Careers, Best of Reddit, rules and policies at the bottom of the sidebar.", default: true, coveredBy: "rd_hideLeftSidebar" }
        ]
      },
      {
        title: "Right sidebar",
        items: [
          { key: "rd_hideRightSidebar", label: "Hide the whole right sidebar", default: true },
          { key: "rd_hideRecentPosts", label: "Hide Recent Posts", default: true, coveredBy: "rd_hideRightSidebar" },
          { key: "rd_hidePopularCommunities", label: "Hide Popular Communities", default: true, coveredBy: "rd_hideRightSidebar" }
        ]
      },
      {
        title: "Focus",
        items: [
          { key: "rd_monochrome", label: "Monochrome Reddit", desc: "The whole page in grayscale, images and videos included.", default: false }
        ]
      },
      {
        title: "Layout and pop-ups",
        items: [
          { key: "rd_useOld", label: "Always use old.reddit.com", desc: "Redirects to the old, denser layout. The feed, sidebar, comment and score toggles also apply there.", default: false },
          { key: "rd_hideAppPrompts", label: "Hide 'Open in app' prompts", desc: "Reddit's banners and pop-ups pushing the app (mostly on mobile).", default: true }
        ]
      }
    ]
  }
,

  speed: {
    title: "Video speed",
    prefix: "vs_",
    sections: [
      {
        title: "General",
        items: [
          { key: "vs_enabled", label: "Video speed controller", desc: "Speed badge and shortcuts on YouTube and Reddit videos (Video Speed Controller).", default: true, master: true }
        ]
      },
      {
        title: "Controller",
        items: [
          { key: "vs_showController", label: "Show the speed badge on videos", desc: "Top-left corner; hover it for − / + and skip buttons, double-click the number to type a speed (max 8×). V hides it for the current video.", default: true },
          { key: "vs_shortcuts", label: "Keyboard shortcuts", desc: "S slower · D faster · R reset · Z back · X forward · G preferred speed · V show/hide. Shift+key also works.", default: true },
          { key: "vs_rememberSpeed", label: "Remember speed between videos", desc: "Off: every video starts at 1×.", default: true }
        ]
      },
      {
        title: "Amounts",
        items: [
          { key: "vs_step", type: "select", label: "Speed step (S / D)", default: "0.1",
            options: [["0.05", "0.05×"], ["0.1", "0.1×"], ["0.25", "0.25×"], ["0.5", "0.5×"]] },
          { key: "vs_preferred", type: "select", label: "Preferred speed (G)", default: "1.8",
            options: [["1.25", "1.25×"], ["1.5", "1.5×"], ["1.75", "1.75×"], ["1.8", "1.8×"], ["2", "2×"], ["2.5", "2.5×"], ["3", "3×"]] },
          { key: "vs_seek", type: "select", label: "Skip amount (Z / X)", default: "10",
            options: [["5", "5 s"], ["10", "10 s"], ["15", "15 s"], ["30", "30 s"]] }
        ]
      }
    ]
  },
  volume: {
    title: "Volume",
    prefix: "vo_",
    sections: [
      {
        title: "General",
        items: [
          { key: "vo_enabled", label: "Volume control", desc: "One volume level for every video on YouTube and Reddit, on top of the site's own volume slider.", default: true, master: true }
        ]
      },
      {
        title: "Level",
        items: [
          { key: "vo_level", type: "range", min: 0, max: 600, step: 10, unit: "%", default: 100, label: "Volume",
            desc: "0% mutes, 100% is normal, up to 600% for quiet videos. Very high levels can make loud videos distort. Starts after your first click or key press on the page." }
        ]
      }
    ]
  }
};

function unscrollDefaults() {
  const out = {};
  for (const site of Object.values(UNSCROLL_SCHEMA))
    for (const sec of site.sections)
      for (const it of sec.items) out[it.key] = it.default;
  return out;
}

/*
 * Storage layout
 *   storage.sync  settings          : follows you between computers via Firefox Sync
 *   storage.local vsSpeed           : last video speed (per computer)
 *   storage.sync  ytPins, ytPinsAt  : videos and playlists pinned to YouTube Home, and when
 *                                     they were last saved; a copy is always kept in
 *                                     storage.local too, and the newer copy wins
 *   storage.local ytPinAvatars      : channel pictures of pinned videos (per computer)
 */
async function unscrollLoadSettings() {
  let synced;
  try { synced = (await browser.storage.sync.get("settings")).settings; } catch {}
  if (synced) return synced;
  // first run on the sync version: carry over what was stored locally
  const local = (await browser.storage.local.get("settings")).settings;
  if (local) { try { await browser.storage.sync.set({ settings: local }); } catch {} }
  return local || null;
}

async function unscrollSaveSettings(settings) {
  try { await browser.storage.sync.set({ settings }); }
  catch { await browser.storage.local.set({ settings }); }
}

// ---- pinned videos ------------------------------------------------------------
// Saved to both storage areas with a timestamp, so a failed or out-of-date sync
// copy can never replace newer pins, and an update or sync hiccup loses nothing.
async function unscrollLoadPins() {
  let sync = {}, local = {};
  try { sync = await browser.storage.sync.get(["ytPins", "ytPinsAt"]); } catch {}
  try { local = await browser.storage.local.get(["ytPins", "ytPinsAt"]); } catch {}
  const ok = v => Array.isArray(v.ytPins);
  if (ok(sync) && ok(local)) return (local.ytPinsAt || 0) > (sync.ytPinsAt || 0) ? local.ytPins : sync.ytPins;
  return ok(sync) ? sync.ytPins : ok(local) ? local.ytPins : [];
}

async function unscrollSavePins(pins) {
  const data = { ytPins: pins, ytPinsAt: Date.now() };
  await browser.storage.local.set(data);
  try { await browser.storage.sync.set(data); } catch {}
}
