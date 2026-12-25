# RoomDial Plus

Turn a spare Android phone into a landscape display for Spotify, Philips Hue and a retro selfie camera. RoomDial follows playback on your existing speaker. Keep your usual music source connected to it.

This project all started because me and my roommates got two prepaid Android phones for $30 *(total)* at our local Kroger and I'd rather do **anything** but my homework. If you somehow fall into the very specific niche of:
1. Having a cheap unused Android phone or two that you're okay with gluing to the wall
2. Owning Philips Hue lights with a Hue Bridge and are annoyed with not having a manual switch <sub>(since you're too stubborn to pay $30 for an official switch from Philips, and taking out your own phone all the time is a hassle)</sub>
3. Loving the design of the Spotify Car Thing and wished you had one before it got discontinued
4. Hosting parties where you think having a little old-school filtered selfie cam is cool
5. Being reasonably competent with technology

**Then this is exactly what you need.**
<sub>Also if you wanna just nab one of these functions and add your own tiles, feel free to fork the repo.</sub>

**Android 9+** · **Desktop preview** · [Privacy](PRIVACY.md) · [MIT license](LICENSE)

![Standard view with Blue Hour artwork, a highlighted lyric, spectrum and playback controls](docs/standard.png)

## Navigate the display

Swipe up through **Now Playing → Lighting → Selfie → Now Playing**. Swipe down to go back. Start away from the seek and brightness sliders. On Lighting, swipe left or right or use the arrows to change rooms and zones. The three dots open settings and shortcuts for switching screens.

**Display** lets you choose Now Playing or Lighting at startup and set the inactivity timeout. The camera opens only when you navigate to it.

## Try it in a browser

The silent demo runs without a Spotify account, microphone, or extra Python packages. Use Python 3.9 or newer.

1. Extract the project and open a terminal in the folder containing this README.
2. Run the command below, or double-click **Start_PC.cmd** on Windows.
3. Open [the local preview](http://127.0.0.1:8765/) if the browser doesn't open automatically. Keep the terminal running. Press Ctrl+C to stop.

```powershell
python preview.py
```

On macOS or Linux, use `python3 preview.py` if needed. Use Chrome or Edge for folder access. The preview listens on the local machine only.

Try **Next** to switch between the two demo tracks. *Night Drive* demonstrates a left-to-right lyric fill. *Blue Hour* highlights individual words. Seek into the final 20 seconds to preview **Up Next**.

## Set up the display

- **Standard view** shows album colors, playback controls, timestamps, a progress bar, and an optional lyric line. Open settings with the three dots.
- **Minimalist mode** enlarges the title and spectrum and hides controls. Tap the icon beside the microphone to enter it. Tap the cover, then **Exit minimalist mode** to leave.
- **Room microphone** draws the spectrum from ambient sound. With headphones, the microphone may pick up little music. The simulated spectrum is available in demo mode.
- **Lyrics** expand when both the microphone and simulated spectrum are off. Turn off lyrics to give the spectrum the full area.
- **Idle clock** dims the interface after two minutes paused. Tap to wake. Re-enable the microphone after returning from idle or another app.

![Minimalist view of Night Drive with a larger spectrum and no playback controls](docs/minimal.png)

## Build for Android

Open the repository root in Android Studio. Use JDK 17, Android SDK Platform 35, and the included Gradle 8.9 wrapper. The Android Gradle plugin version is 8.7.3. Let Gradle sync, select a device or emulator, and run the `app` configuration. The first build needs internet access for dependencies.

For a debug APK on Windows, run

```powershell
.\gradlew.bat assembleDebug
```

On macOS or Linux, run `./gradlew assembleDebug`. If the executable bit was lost during extraction, use `sh gradlew assembleDebug`. The output is `app/build/outputs/apk/debug/app-debug.apk`. A local build uses your signing key. Android requires a matching signing key to update an existing installation. Uninstalling the old app erases local data.

The app runs in landscape, keeps the screen awake while in the foreground, and uses Android System WebView. The phone works independently of the desktop preview. There is no boot service or background player.

## Connect Spotify

1. Create your own app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) with Web API access. Use an account that has access to that app. Playback controls require Premium.
2. Register the exact redirect URI for each platform you use.

   | Platform | Redirect URI |
   | --- | --- |
   | Desktop preview | `http://127.0.0.1:8765/` |
   | Android phone or emulator | `roomdial-wall://callback` |

3. Choose **Settings → Spotify → Add profile**. Enter a unique name and the **Client ID**, then select **Connect**. Sign in through Spotify. On Android, allow the browser to return to RoomDial.
4. Start music on a Spotify device. Changes in RoomDial control that session. Playback updates arrive periodically, so remote changes can take a few seconds to appear.

For each additional listener, repeat step 3 and verify the account shown by Spotify. Profiles may use different Client IDs or share one developer app if each account has access. If Spotify automatically signs in the previous listener, sign out of Spotify in the phone browser before connecting the new profile. Tap a saved name to switch playback sessions. The edit button lets you rename, reconnect or remove a profile.

RoomDial uses authorization code with PKCE. Never put a client secret, password, or token in this repository. See [Privacy and permissions](PRIVACY.md) for the requested scopes and storage details.

## Timed lyrics and queue cache

![Lyrics settings in the shared RoomDial settings panel](docs/settings.png)

Open **Settings → Lyrics**. Use **Import lyrics** to load local UTF-8 files you have permission to display, up to 256 KiB per file. RoomDial matches manual imports using embedded artist/title tags (LRC `[ar:]`/`[ti:]` or YAML `metadata`) or an `Artist - Title` filename, checking the first artist and full artist list against the track title.

| Format | Example filename | Display |
| --- | --- | --- |
| Standard or enhanced LRC | `Artist - Title.lrc` | Line sweep or word-timed character wave |
| Lyricsfile YAML | `Artist - Title.lyricsfile.yaml` | Line sweep or word-timed character wave |
| TTML | `Artist - Title.ttml` | Timed paragraphs and spans |

Line-timed lyrics use a smooth left-to-right gradient sweep. Word-timed lyrics animate character by character with a subtle lift and glow. During instrumental gaps of at least 6 seconds, lyrics-only mode displays a pulsing note icon, while spectrum mode hides the lyric area to give the bars more room. The TTML importer supports a subset of the format (excluding `DOCTYPE` declarations and skipping background, translation, and romanization roles), so overlapping voices, translations, and relative timing may not display correctly.

When matching local imports, RoomDial checks YAML (`.yaml`, `.yml`, `.lyricsfile`), TTML, and LRC in that order and prefers word-timed files over line-timed ones. Manual imports are stored separately from the online cache in local storage (remove them with **Clear lyrics** and confirm). They take priority over online results, except that word-timed online lyrics can upgrade a line-timed local import.

### Local lyrics folder

On Android or a supported desktop browser, select **Choose folder**. Pick a dedicated directory and allow read access. Put files directly in it, named by `Artist - Title` or Spotify track ID plus a supported extension. RoomDial looks for current and queued tracks. **Clear cache** lets you rescan edited files on the next lookup. Selecting or disconnecting a folder clears the automatic cache and keeps your original files and manual imports.

### Optional online lyrics (LRCLIB)

Enable **Fetch synced lyrics online from LRCLIB** (off by default) to download and display synced lyrics automatically. Local lyrics work without it.

RoomDial queries [LRCLIB](https://lrclib.net/docs) with the track title and first artist, identifying itself via the `Lrclib-Client` and `Lrclib-App-Id` headers using `projectURL` and `lrclibAppId` in [catalog.js](app/src/main/assets/catalog.js). Update those values if you fork or redistribute your own build (never put a server-side `Lrclib-Api-Key` in client code). Matches must be non-instrumental and within 2 seconds of the track duration, prioritizing matching album names. RoomDial prefers word-timed records (trying `lyricsfile` YAML before `syncedLyrics` LRC), falls back to line-timed synced lyrics, and skips unsynced tracks.

When a folder or online lookup is enabled and **Show synced lyrics** is on, RoomDial checks the Spotify queue early (when more than 27 seconds remain) and again in the last 27 seconds when possible to preload the next track. Downloaded lyrics are stored in IndexedDB up to **50 MiB** (excluding database overhead), evicting the least recently used entries first. Tracks with no synced match are cached as unavailable for **7 days** to avoid repeated lookups. Use **Clear cache** to wipe both downloaded lyrics and cached misses.

## Philips Hue

![Lighting controls with a large power button, scene color, brightness and room arrows](docs/lighting.png)

The Android app can use either connection under **Settings → Hue**. The PC preview uses simulated lights. No always-on PC or Home Assistant server is required.

- **Hue Cloud** works across separate networks when your bridge is online and linked to the Hue account. Choose **Sign in with Hue**, enter the secret for your registered Hue app in the Android dialog and approve access in the browser. The callback is `roomdial-wall://hue-callback`. The personal build keeps the previous public client ID in `Cloud.java`. Developers using a different registration must change that ID before building.
- **Local Bridge** requires a reachable bridge on a trusted network. Enter its IP, press the physical link button, then tap **Pair**. Use Hue Cloud if network isolation blocks the connection.

Expand **Rooms and zones** to select what appears. Choose a scene once per room or zone so RoomDial can recall its saved brightness on power-up. Brightness adjustments preserve the saved preset. Recognized scenes request dynamic playback on recall, power-up and dimming. Unsupported bridges or scenes can fall back to a static scene. The accent reflects a representative scene or bulb color. Controls update immediately and revert if a command fails.

## Selfie

Open **Selfie camera** or swipe up from Lighting. Allow the front camera on first use. Tap the shutter for a mirrored 640 × 480 JPEG with a grainy retro filter. **DATE** adds a stamp and **3 SEC** starts a countdown. Android 10+ saves to **Pictures/RoomDial**. Android 9 prompts for a location and desktop browsers download the image. Leave with a swipe, the close button or Android Back. Leaving this screen or backgrounding the app stops capture and releases the camera. Tap **Start camera** to resume a paused preview.

## Development

The desktop and Android versions share [the web interface](app/src/main/assets/). The [Android activity](app/src/main/java/dev/roomdial/app/MainActivity.java) handles permissions, file access, and the sign-in callback. [preview.py](preview.py) serves the interface locally.

For the optional browser smoke test, start the desktop preview, then run these commands in a second terminal from the repository root.

```powershell
python -m pip install playwright
python -m playwright install chromium
python tests/smoke.py
```

The browser suite uses simulated Spotify accounts, catalog results, folder entries, Hue bridges and a camera. It covers sign-in, profiles, playback controls, lyric parsing, queue changes, cache persistence, gestures, scene recall and camera release. Check Android permissions, actual sign-in and hardware behavior on a phone before deployment.

## License and credits

RoomDial's original code is available under the [MIT License](LICENSE). Bundled components retain their own licenses. See [third-party notices](THIRD_PARTY_NOTICES.md).

RoomDial is an independent project. Spotify, Philips Hue and LRCLIB do not sponsor or endorse it. The project license grants no rights to third-party music, lyrics, artwork, or services. Review the [Spotify Developer Policy](https://developer.spotify.com/policy) and applicable provider terms before distributing an integration.
