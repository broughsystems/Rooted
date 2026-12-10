<p align="center"><img src="icons/icon.svg" width="96" alt="Rooted icon"></p>

<h1 align="center">Rooted</h1>

A Firefox extension that removes the bloated parts of social media designed to keep you scrolling. Everything is a toggle in the toolbar menu, and any setting can be locked so your own rules are hard to break.

Works on Firefox for desktop and Android.

**Install:** [Rooted on Firefox Add-ons](https://addons.mozilla.org/firefox/addon/rooted-focus/)

## Open source

Rooted is fully open source under the MIT license, and all of its code is readable in this repo. There's no build step, minifying or bundling, so the files here are exactly what runs in your browser: the code in this repo matches the version published on Firefox Add-ons.

## Privacy

Rooted collects no data and never contacts any server of its own. It has one permission, `storage`, for your settings. It only runs on youtube.com and reddit.com.

* Settings and pinned videos sync between your computers through Firefox Sync (`storage.sync`). Settings can be exported to a JSON file.
* Locks, your last video speed and the channel pictures of pinned videos stay on the device (`storage.local`).
* The Pinned row on YouTube Home shows thumbnails and channel pictures from YouTube's own image servers (`i.ytimg.com`, `yt3.ggpht.com`), the same places YouTube loads them from.
* A copy of your on/off settings is cached in the page's own `localStorage` so hidden elements don't flash on load. It contains only your toggle choices.

## Running from source

1. Clone this repo.
2. In Firefox, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…** and pick `manifest.json`.
3. After editing, click **Reload** on the extension and reload the YouTube or Reddit tab.

Or, with Node installed: `npx web-ext run` opens a fresh Firefox profile with the extension loaded and reloads it whenever you save.

To build a zip: `npx web-ext build`. To lint: `npx web-ext lint`.

## Contributing

YouTube and Reddit change their page layouts often, so selectors break. If something stops being hidden, open an issue with a screenshot and, if you can, the element's tag name or `aria-label` from the inspector.

## AI disclosure

This extension was built with heavy AI assistance. After running into malicious extensions in the past, I wanted one whose code I fully understand. I've personally reviewed the code to make sure it's safe to use, and it's published here so anyone can do the same.

## License

[MIT](LICENSE)
