<p align="center"><img src="icons/icon.svg" width="96" alt="Rooted icon"></p>

# Rooted

A Firefox extension that removes the parts of YouTube and Reddit designed to keep you scrolling, and keeps the parts you came for. Everything is a toggle in the toolbar menu, and any setting can be locked so your own rules are hard to break.

Works on Firefox for desktop and Android.

**Install:** [Rooted on Firefox Add-ons](https://addons.mozilla.org/firefox/search/?q=Rooted)

## Features

**YouTube**
* Hide Shorts everywhere; Shorts links open in the normal player
* Hide community posts on Home and Subscriptions
* Redirect Home to Subscriptions, or hide the Home feed entirely
* Hide recommended videos (the video and comments are then centered), end screens, comments, live chat and merch
* Hide the buttons under videos: Share, Ask (AI), Save, Download/Clip/Thanks/Hype, the ⋯ menu, and Join
* Hide the description while keeping the full view count and upload date
* Hide pinned comments, or only the ones that read like sponsor ads (experimental)
* Turn off autoplay; auto-dismiss "Video paused. Continue watching?"
* Hide view counts and like counts; monochrome mode; grayscale thumbnails; videos per row

**Reddit**
* Hide the Home feed, subreddit feeds, promoted posts and "Open in app" prompts
* Clean up the left sidebar item by item: Popular, News, Explore, Games, Resources and more
* Hide Recent, Trending and Trending Communities in the search dropdown
* Hide comments or vote counts; monochrome mode; optional old.reddit redirect

**Video speed** (YouTube and Reddit)
* Speed badge on videos; double-click it to type a speed (up to 8×)
* Shortcuts: `S`/`D` slower/faster, `R` reset, `Z`/`X` skip back/forward, `G` preferred speed, `V` show/hide

**Locks**
Lock any setting and it can't be changed again until the extension is removed and reinstalled.

## Privacy

Rooted collects no data and makes no network requests. It has one permission, `storage`, for your settings. It only runs on youtube.com and reddit.com.

* Settings sync between your computers through Firefox Sync (`storage.sync`) and can be exported to a JSON file.
* Locks and your last video speed stay on the device (`storage.local`).
* A copy of your on/off settings is cached in the page's own `localStorage` so hidden elements don't flash on load. It contains only your toggle choices.

## How it works

Settings are mirrored onto the page as `data-uns-*` attributes on `<html>`, and the bundled CSS hides elements based on those attributes. Where CSS alone can't do it, small content scripts:

* tag elements that can only be identified by their label or text (action buttons, view counts, pinned sponsor comments),
* reach into Reddit's shadow DOM (sidebar, vote counts, search dropdown) to hide things page CSS can't see,
* handle redirects, autoplay, the "Continue watching?" prompt and the speed controller.

| File | What it does |
|---|---|
| `manifest.json` | Extension manifest (MV3). |
| `src/schema.js` | Every setting: label, description, default. The settings menu is generated from it. Also the storage helpers. |
| `src/core.js` | Loads settings and mirrors them onto `<html>` attributes. Shared by both sites. |
| `src/youtube.js` / `src/youtube.css` | YouTube logic and hiding rules. |
| `src/reddit.js` / `src/reddit.css` | Reddit logic and hiding rules. |
| `src/speed.js` | Video speed controller. |
| `src/background.js` | Opens the settings page on first install. |
| `options/` | The settings menu (toolbar popup and full page) and locks. |

There is no build step: the code in this repo is exactly what ships in the extension.

## Running from source

1. Clone this repo.
2. In Firefox, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `manifest.json`.
3. After editing, click **Reload** on the extension and reload the YouTube or Reddit tab.

Or, with Node installed: `npx web-ext run` opens a fresh Firefox profile with the extension loaded and reloads it whenever you save.

To build a zip: `npx web-ext build`. To lint: `npx web-ext lint`.

## Contributing

YouTube and Reddit change their page layouts often, so selectors break. If something stops being hidden, open an issue with a screenshot and, if you can, the element's tag name or `aria-label` from the inspector.

## AI disclosure

This extension was built almost entirely with AI assistance. After running into malicious extensions in the past, I wanted one whose code I fully understand. I've personally reviewed the code to make sure it's safe to use, and it's published here so anyone can do the same.

## License

[MIT](LICENSE)
