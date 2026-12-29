# JellySort

A modern, portable Windows & Linux desktop app for creating and renaming folders and files for movies (MKV/MP4 and more), TV shows, and subtitles (SRT) specifically for **Jellyfin** *(not Plex)*.

> **Note:** JellySort is 100% AI-coded (no human-written code), built by a fan of Jellyfin.

## Download
Grab the latest release from the [Releases](https://github.com/yorai1212/JellySort/releases) page:
- **Windows:** Download standalone **`JellySort.exe`** — no installer required. Place it inside its own folder (for example, `D:\Apps\JellySort\`) and double-click to run.
- **Linux:** Download **`JellySort.AppImage`** (portable — works on most distros; mark as executable with `chmod +x` and run) or **`.deb`** (Debian / Ubuntu / Linux Mint).

## Screenshots *(from v1.0)*

### TV Shows Library (Auto-Scanned with Cached Posters)
![TV Shows Library](screenshots/tv-library.jpg)

### TV Show View — Seasons, Specials & Spoiler-Safe Blurred Episode Titles
![TV Show Videos](screenshots/tv-videos.jpg)

### Split Subtitle Renaming & Language Highlighting
![TV Show Subtitles](screenshots/tv-subtitles.jpg)

### Movie View & Preview
![Movie View](screenshots/movie-view.jpg)

### First-Time Welcome Guide
![Welcome Guide](screenshots/welcome.jpg)

### Settings
![Settings](screenshots/settings.jpg)

## Features
- **Strict database split:** TMDB for Movies only, TheTVDB for TV Shows only—never mixed.
- **Auto-scans your library:** Displays your existing Movies and TV Shows with cached posters, quick filtering, and sorting (`A–Z`, `Year`, `Recently added`, `Missing subs`).
- **Search by name or ID:** Live search as you type, exact ID lookup (`tmdbid-180` / `tvdbid-402910`), and **Force Search** for short titles like *IT* or *Up*.
- **Split Video & Subtitle renaming:** Independent Video and Subtitle lists for TV Shows, **Smart Sort**, full-row live drag-to-reorder, `Start at E` offset, and `2-part` multi-episode support.
- **Spoiler-safe episode titles:** Episode titles start blurred by default—click any individual episode to reveal or re-hide it, or toggle per show.
- **Safe & reversible:** Overwrite conflict protection, swap/case-only rename support, and selective **Undo Last** preview.
- **Clean & portable:** On Windows and Linux `.AppImage`, all settings and cached poster links stay inside `./data/` right next to the app (`.deb` installs use `~/.config/jellysort`). Nothing is ever written into your Movies or TV Shows folders except the media folders you choose to create.

## About & Real-World Testing
I use Jellyfin a lot, and I built JellySort with Google's Antigravity (no human-written code, just AI) because I wanted an easy way to rename files and folders and organize everything properly according to Jellyfin's documentation.

I tested this setup by watching a lot of shows and movies using **[Wholphin](https://github.com/damontecres/Wholphin)** on my TV (Sony A90K), and found this formatting to be the most reliable. With this structure, Jellyfin recognizes and matches movies and TV shows accurately without accidentally picking the wrong title, and properly loads external `.srt` subtitles (using language tags and `.default` so Jellyfin automatically plays videos with your external subtitles instead of picking internal tracks built into the video file). Everything also matches cleanly against **TMDB** for movies and **TheTVDB** (Aired Order) for TV shows.

Jellyfin's documentation can be found here:
- https://jellyfin.org/docs/general/server/media/movies (for movies)
- https://jellyfin.org/docs/general/server/media/shows (for shows)

> **Testing status:** JellySort still needs more testing! I personally test on **Windows** with **English** movies and TV shows. **Linux builds** (`.AppImage` and `.deb`) are compiled automatically via GitHub Actions and haven't been personally tested on Linux yet—if you run into any Linux quirks, other languages, or edge cases, please open an Issue!

## Naming Rules (Built for Jellyfin)
- **Movies (TMDB only — never TVDB):**
  - Folder: `Title (Year) [tmdbid-ID]`
  - Video: `Title (Year).mkv` *(or `.mp4`, `.avi`, etc. — keeps your original video format)*
  - Subtitle: `Title (Year).<lang>.default.srt` *(optional `.default` toggle)*
- **TV Shows (TheTVDB only — never TMDB):**
  - Folder: `Show Name (Year) [tvdbid-ID]`
  - Season folders: `Season 01`, `Season 02`, ... *(always 2 digits)*
  - Specials folder: `Specials`
  - Video: `Show Name S01E01.mkv` *(or `.mp4`, `.avi`, etc.; supports `2-part` multi-episodes like `S01E01-E02` and custom starting episode numbers)*
  - Subtitle: `Show Name S01E01.<lang>.default.srt` *(optional `.default` toggle)*

## First-Time Setup & Getting Your API Keys
1. Launch `JellySort.exe` and open **Settings** from the bottom-left sidebar.
2. Add your own API keys:
   - **TMDB (Movies — free):** Create a free account at [themoviedb.org](https://www.themoviedb.org/), visit **[themoviedb.org/settings/api](https://www.themoviedb.org/settings/api)**, and copy either your **API Read Access Token** or your **API Key**.
   - **TheTVDB (TV Shows — v4 API key):** Visit **[thetvdb.com/api-information](https://www.thetvdb.com/api-information)** (or **[thetvdb.com/dashboard/account/apikeys](https://thetvdb.com/dashboard/account/apikeys)** once signed in) and copy your **v4 API Key**.
3. Browse to your local **Movies** and **TV Shows** root folders and click **Save Settings**.

## Legal & Attribution
- **No Piracy:** JellySort is strictly a local folder-creation and file-renaming utility for **legally obtained personal media** (such as personal DVD/Blu-ray rips or DRM-free purchases). JellySort does **not** download, stream, host, or search for media files, and does not support or condone piracy in any form.
- **TMDB:** This product uses the TMDB API but is not endorsed or certified by TMDB.
- **TheTVDB:** TV show metadata and artwork are provided by TheTVDB. This product is not affiliated with, endorsed by, or certified by TheTVDB.
- **Independent Fan Project:** JellySort is an independent, fan-made open-source tool and is not an official product of Jellyfin, TMDB, or TheTVDB.
- Licensed under the [MIT License](LICENSE) — provided "as-is" without warranty.

## Building from Source
```bash
npm install
npm run tauri dev
```
Build standalone executable:
```bash
npm run tauri build -- --no-bundle
```
