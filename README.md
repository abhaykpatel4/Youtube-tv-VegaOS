# Youtube-tv-VegaOS

A personal Fire TV Stick app for **Vega OS** (Amazon's Linux-based Fire TV OS) that wraps
`youtube.com/tv` in a WebView and adds a few things the stock app doesn't have:

- **Ad skipping** – video ads are muted and skipped automatically; ad banners are hidden.
- **SponsorBlock** – sponsor, self-promo and "like & subscribe" segments are skipped using the
  public [SponsorBlock](https://sponsor.ajay.app) API.
- **Cleaner menu** – Shorts, Podcasts, Live, Movies & TV, Gaming and Sports are hidden.
- **My Videos** – upload your own videos to the Fire Stick from a phone or PC on the same Wi-Fi
  and play them on the TV:
  - a built-in web server (port `8080`) runs while the app is open;
  - the YouTube home screen shows the upload link, and **☰** opens *My Videos* with a QR code;
  - the upload page (phone/PC) uploads, lists and deletes videos and makes thumbnails;
  - playback uses Vega's native media player (OK = play/pause, ◀ ▶ = 10 s, Back = close).

> Not affiliated with or endorsed by Google or YouTube. "YouTube" is a trademark of Google LLC.
> This is a personal project; use it in line with YouTube's Terms of Service.

## Install

Download the `.vpkg` from **Releases** and follow **[INSTALL.md](INSTALL.md)**: it walks through
enabling Developer Mode on the stick and sending the package from a computer.

## Repository layout

| Folder | What it is |
|---|---|
| `app/` | The React Native for Vega app (WebView, injected YouTube script, My Videos, native player). |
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
npm run build:release              # -> build/armv7-release/yttv_armv7.vpkg

# 3. Install on the stick (connected with `vega exec vda connect <stick-ip>:5555`)
vega device install-app --packagePath build/armv7-release/yttv_armv7.vpkg
vega device launch-app --appName com.abhay.yttv.main
```

Use `install-app` for updates (raise `build-number` in `manifest.toml`): it keeps uploaded
videos. Uninstalling the app deletes them.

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
