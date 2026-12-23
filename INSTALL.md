# Installing TubeNest on a Fire TV Stick (Vega OS)

Vega OS has **no way to install an app by downloading it on the TV**: there is no "unknown sources"
switch or Downloader-style installer. Sideloaded apps (`.vpkg` files) can only be sent to a stick
that is in **Developer Mode**, from a computer running Amazon's **Vega SDK**. This guide covers the
whole process, once per stick.

You need:

- a Fire TV Stick running **Vega OS**,
- a free **Amazon Developer account** (https://developer.amazon.com),
- a computer with **Linux, macOS, or Windows + WSL (Ubuntu)**, on the **same Wi-Fi** as the stick.

---

## 1. Download the app package

From the repo's **Releases** page, download the package for your stick:

| File | For |
|---|---|
| `tubenest-vega-<version>-armv7.vpkg` | most Fire TV Sticks (32-bit, e.g. Fire TV Stick 4K Select). **Try this first.** |
| `tubenest-vega-<version>-aarch64.vpkg` | 64-bit Vega devices |

Not sure? After step 5 run `vega device shell` and then `uname -m` (`armv7l` = armv7, `aarch64` = aarch64).

## 2. Install the Vega SDK on the computer

Follow Amazon's guide: https://developer.amazon.com/docs/vega/0.24/install-vega-sdk
(it lists the Node.js / build-tool prerequisites). The installer is one command:

```bash
curl -fsSL https://sdk-installer.vega.labcollab.net/get_vvm.sh | bash && source ~/vega/env
vega --version
```

Amazon officially supports **macOS and Ubuntu**. On Windows, **WSL with Ubuntu** is not officially
supported but works for this purpose (it's what this app was built with): run
`wsl --install -d Ubuntu` in PowerShell, then do everything below inside Ubuntu.

## 3. Turn on Developer Options on the stick

1. On the TV: **Settings → My Fire TV → About**.
2. Highlight the first item (the device name) and press the **center/OK button 7 times**.
   You'll see a message that you're now a developer.
3. Go back: **Settings → My Fire TV → Developer Options** now appears.

## 4. Enable Developer Mode (links the stick to your developer account)

1. On the computer, sign in to your Amazon Developer account (a browser window opens):
   ```bash
   vega devmode login
   ```
2. On the TV: **Developer Options → Developer Mode → Continue**. The TV shows a
   **6-character code** (valid for about 5 minutes).
3. On the computer, enter that code:
   ```bash
   vega devmode enable-device --code ABC123
   ```
   You should see *"Device enabled successfully"*. The stick **restarts**; afterwards
   **Developer Options → Developer Mode** shows *Enabled*.

> On WSL, `vega devmode login` may fail with a keyring / "org.freedesktop.secrets" error. Install
> and start a keyring, then retry:
> `sudo apt install -y gnome-keyring dbus-x11` and run the login inside
> `dbus-run-session -- bash -c 'printf "" | gnome-keyring-daemon --unlock; vega devmode login'`.

## 5. Connect the computer to the stick (over Wi-Fi)

1. On the TV: **Developer Options** → set the debugging connection to **network / TCP-IP**
   (wording varies by version).
2. Find the stick's IP address: **Settings → My Fire TV → About → Network** (e.g. `192.168.1.50`).
3. Connect and check:
   ```bash
   vega exec vda connect 192.168.1.50:5555
   vega device list
   ```
   The stick should be listed. If you get *"No route to host"*, wake the TV/stick and try again.

(USB also works on sticks with a data-capable port: plug in and skip the `connect` step.)

## 6. Send the package to the stick and install it

```bash
vega device install-app --packagePath ~/Downloads/tubenest-vega-<version>-armv7.vpkg
vega device launch-app --appName com.abhay.tubenest.main
```

The app appears in **Your Apps & Channels** as **TubeNest**. To reach it quickly, highlight
it, press **☰ → Move**, and put it at the front of the row.

**Updating later:** run the same `install-app` command with the newer `.vpkg`. Your uploaded videos
are kept. (Uninstalling the app deletes them.)

**Uninstalling:**
```bash
vega device uninstall-app --appName com.abhay.tubenest.main
```

### Moving from YouTube TV (Ad-skip)

Versions up to 0.4 used the app ID `com.abhay.yttv`. The stick treats TubeNest as a different app, so
it installs next to the old one and starts empty: sign in to YouTube again and upload your videos
again. Once they are in TubeNest, remove the old app (this deletes the videos inside it):

```bash
vega device uninstall-app --appName com.abhay.yttv.main
```

Don't keep both open: they use the same port for uploads.

## 7. Using it

- **YouTube** works as usual, with ads skipped and SponsorBlock segments jumped over.
- **Add your own videos:** for the first 15 seconds the YouTube home screen shows a link such as
  `http://192.168.1.50:8080`. Open it on a phone or PC on the same Wi-Fi (or press **☰** on the remote
  and scan the QR code). Upload videos there; thumbnails are made automatically while that page is open.
- **Watch them:** press **☰** → *My Videos* → pick a video → **OK**.
- **Subtitles or different audio (optional):** on the upload page, open *Optional: subtitles or different audio*,
  choose an `.srt` / `.vtt` and/or `.mp3`, then choose the video. For a video that is already on the stick, use
  *Add subtitles* / *Add audio* under its name. During playback **☰** turns the subtitles on and off.
  **OK** = play/pause, **◀ / ▶** = 10 s, **▼** = next video, **Back** = close.
  **▲** changes loop all / shuffle / repeat one / play once (also a button at the top of the list).
- **While watching YouTube:** the gear button or **☰** opens quality, shuffle / repeat, audio
  language, subtitles, speed and skip settings.
- The app must be **open on the TV** while uploading. MP4 (H.264) plays best.

## Troubleshooting

| Problem | Fix |
|---|---|
| `install-app` says *Package version decrease* | A newer build is already installed; uninstall it first or use a newer package. |
| `vega device list` shows nothing | Re-run `vega exec vda connect <ip>:5555`; check the stick is awake and on the same Wi-Fi. |
| `enable-device` fails | The code expired (get a new one), or your account hit Amazon's 20-device limit. |
| Video plays sound but no picture / won't play | Use H.264 MP4; 4K HEVC phone recordings aren't supported. |
| "Network unavailable" screen covers everything | Vega OS needs internet to open any app; keep Wi-Fi with internet connected. |

Amazon's references: [Enable Developer Mode](https://developer.amazon.com/docs/vega/2.0/developer-mode) ·
[Run your app on a Fire TV device](https://developer.amazon.com/docs/vega/0.24/run-apps)
