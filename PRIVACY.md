# Privacy and permissions

RoomDial runs on the display. The desktop preview serves local assets on the loopback interface. The Android app runs the interface in a WebView. RoomDial does not run an analytics or advertising service.

## Data leaving the device

| Feature | Recipient and data |
| --- | --- |
| Spotify sign-in | Spotify receives the client ID, redirect URI, authorization request and PKCE exchange. You sign in on Spotify's site. |
| Playback | Spotify receives authenticated state, queue and control requests. Spotify image servers serve album art. |
| Optional lyric lookup | LRCLIB receives the track title and first artist for current and queued tracks, a public client header and app ID, and requests for matching records. Album and duration checks run locally. RoomDial never sends Spotify tokens to LRCLIB. |
| Local Hue | The paired bridge receives authorized group and scene requests over HTTPS. Pair on a trusted network. RoomDial remembers the public key presented during pairing and checks it on later connections. |
| Hue Cloud | Philips Hue receives the authorization exchange, refresh requests and lighting queries and commands. Your developer secret is used to authenticate with Hue. |

Online lyric lookup is off by default. Like other network services, providers can see connection details such as the requesting IP address. A file picker connected to cloud storage may retrieve files from that provider.

## Permissions and storage

- Spotify uses `user-read-playback-state` and `user-modify-playback-state`. Anyone with access to the unlocked display can use the saved profiles, lights and camera. There is no settings PIN.
- The browser profile or Android WebView holds settings, Spotify profile names, client IDs, authorization tokens and manual imports in local storage. The Spotify tokens have no separate hardware-backed vault. Profiles share the same lyrics, cache and display settings.
- The optional microphone calculates the spectrum locally. RoomDial does not save or transmit captured audio. Backgrounding the app or entering the idle clock stops it. Let people in the room know when it is active.
- The front camera is requested when you enter Selfie. Leaving the screen or backgrounding the app stops capture. RoomDial saves a JPEG only when you use the shutter. Photos are available in the gallery, the chosen save location or browser downloads. Check your device's automatic photo backup settings.
- A connected lyrics folder grants read access to its contents. Choose a dedicated directory. IndexedDB holds cached lyrics, unavailable results and, on supported desktop browsers, the directory handle. Android persists the selected folder permission.
- Android stores the local bridge address, key and pin in private preferences. The Hue Cloud secret and tokens are encrypted using an Android Keystore key. The personal build contains the registered public Hue client ID. Keep the developer secret out of source control.

## Remove your data

1. Open **Settings → Spotify**. Edit a profile and confirm **Remove** to clear its credentials on this display. Switching to Demo retains profiles. Revoke access separately under [Spotify connected apps](https://www.spotify.com/account/apps/).
2. Under **Lyrics**, **Disconnect** forgets the folder and clears automatic results. **Clear cache** keeps the connection. **Clear lyrics** requires confirmation and removes manual imports. These actions leave your original files intact.
3. Under **Hue**, use **Disconnect** in cloud mode or **Forget** in local mode. Revoke remote access separately with Philips Hue.
4. Clear the Android app's storage or the desktop preview origin's site data for a full reset. The two installations store data independently. Delete saved selfies separately in your gallery or downloads.

Keep tokens, developer secrets, authorization callback URLs and private lyrics out of bug reports and screenshots.
