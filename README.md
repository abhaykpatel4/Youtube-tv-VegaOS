# TubeNest

A lightweight YouTube TV experience for Fire TV Vega OS, with SponsorBlock, automatic ad skipping and local video playback.

TubeNest is made only for Fire TV devices running **Vega OS** (Amazon's Linux-based Fire TV OS, not
Android). It wraps `youtube.com/tv` in a WebView and adds a few things the stock app doesn't have:

- **Ad skipping** – video ads and sponsored tiles are removed.
- **SponsorBlock** – sponsors, self-promo, "like & subscribe" reminders, intros and end screens are
  skipped using the public [SponsorBlock](https://sponsor.ajay.app) data; previews, non-music parts
  and filler are optional. Each one can be switched in *Settings → Skip settings*.
- **Player options** – the gear button (or **☰** during a video) opens quality, shuffle / repeat /
  loop playlist, audio language, subtitles, speed and skip settings.
- **Cleaner menu** – Shorts, Podcasts, Live, Movies & TV, Gaming and Sports are hidden; Watch later
  and History are in the menu; every item (plus News) can be switched on or off in
  *Settings → Left menu*; YouTube's settings page is trimmed. *Settings → About TubeNest* shows the version.
- **Home screen** – smaller video rows so more fit, a larger search bar and a clock with seconds.
- **My Videos** – upload your own videos to the Fire Stick from a phone or PC on the same Wi-Fi
  and play them on the TV:
  - a built-in web server (port `8080`) runs while the app is open;
  - the YouTube home screen shows the upload link for 15 seconds after opening, and **☰** opens *My Videos* with a QR code;
  - the upload page (phone/PC) uploads, lists and deletes videos and makes thumbnails;
  - optional extras for a video: subtitles (`.srt` / `.vtt`) and an `.mp3` that plays instead of the video's own sound;
  - playback uses Vega's native media player (OK = play/pause, ◀ ▶ = 10 s, ▼ = next, Back = close);
  - **▲** switches between loop all, shuffle, repeat one and play once.

> Not affiliated with or endorsed by Google or YouTube. "YouTube" is a trademark of Google LLC.
> This is a personal project; use it in line with YouTube's Terms of Service.

## Screenshots

| | |
|---|---|
| ![Home screen](docs/screenshots/home.jpg) Home | ![Left menu](docs/screenshots/menu.jpg) Left menu |
| ![Search](docs/screenshots/search.jpg) Search | ![Player options](docs/screenshots/player-options.jpg) Player options |
| ![Skip settings](docs/screenshots/skip-settings.jpg) Skip settings | ![Left menu settings](docs/screenshots/left-menu-settings.jpg) Left menu settings |
| ![My Videos](docs/screenshots/my-videos.jpg) My Videos | ![Upload page](docs/screenshots/upload-page.jpg) Upload page (phone / PC) |
| ![About TubeNest](docs/screenshots/about.jpg) About TubeNest | |

Sample content: open movies by the [Blender Foundation / Blender Studio](https://studio.blender.org/films/).

## Is this what you're looking for?

A sideloaded YouTube app for the **Amazon Fire TV Stick** (Firestick) on **Vega OS**, such as the
Fire TV Stick 4K Select, with ad skipping, SponsorBlock and playback of your own videos. People who
use **SmartTube**, **NewPipe**, **SnapTube** or **ReVanced** on Android often look for something
similar here, because Android apps (APKs) don't run on Vega OS. TubeNest is a separate project, not
connected to any of them, and it does not download videos from YouTube.

## Install

Download the `.vpkg` from **Releases** and follow **[INSTALL.md](INSTALL.md)**: it walks through
enabling Developer Mode on the stick and sending the package from a computer.

## Repository layout

| Folder | What it is |
|---|---|
| `app/` | The React Native for Vega app (WebView, injected YouTube script, My Videos, native player). |
| `app/youtube/youtube.js` | The script injected into YouTube; `embed.js` turns it into `src/youtubeScript.ts` on every build. |
| `native-server/` | `@amazon-devices/sockserver`, a small C++ turbo module: threaded HTTP server for upload / list / delete / range streaming, and the device's Wi-Fi IP. |
| `tools/make_icons.py` | Generates the app icon and splash screen (Pillow). |

## Building

Requirements: the [Vega SDK](https://developer.amazon.com/docs/vega/latest/) (Linux / WSL), Node.js,
and a Fire TV Stick with Vega OS in developer mode.

```bash
# 1. Build and pack the native server module
cd native-server
npm install
npm run build
npm pack --ignore-scripts          # -> amazon-devices-sockserver-0.1.1.tgz

# 2. Build the app (it depends on the packed .tgz above)
cd ../app
npm install
npm run build:release              # -> build/armv7-release/tubenest_armv7.vpkg

# 3. Install on the stick (connected with `vega exec vda connect <stick-ip>:5555`)
vega device install-app --packagePath build/armv7-release/tubenest_armv7.vpkg
vega device launch-app --appName com.abhay.tubenest.main
```

Use `install-app` for updates (raise `build-number` in `manifest.toml`): it keeps uploaded
videos. Uninstalling the app deletes them.

> Up to v0.4 this project was called **Youtube-tv-VegaOS** and the app *YouTube TV (Ad-skip)*
> (`com.abhay.yttv`). See [INSTALL.md](INSTALL.md#moving-from-youtube-tv-ad-skip) for moving over.

## Notes and limits

- **Formats:** H.264 MP4 plays best. Phone 4K HEVC "high tier" recordings are not decoded by the
  stick's player.
- **Cleartext HTTP:** the native player only reaches the local server because `manifest.toml`
  allows cleartext to `127.0.0.1` / `localhost` (`[network-traffic-policy.cleartext]`).
- **Video layer:** Vega draws video below the app window, so the player keeps every view
  transparent and unmounts the WebView while playing.
- **Remote's YouTube button:** it opens the App Store entry for YouTube's store ID, so it can't be
  pointed at a sideloaded app. Pin this app in *Your Apps* instead.
- **Offline:** Vega OS blocks all apps with a system "network unavailable" screen when there is
  no internet. Saved videos play locally (almost no data) but the stick needs a connection.
- **Security:** the upload page has no password; anyone on the same Wi-Fi can use it while the
  app is open.
