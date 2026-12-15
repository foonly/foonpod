# Changelog

### 1.3.1 (2026-12-15)

#### Bug Fixes

- android: upgrade http artwork URLs to https for Coil and MediaMetadata (3718c89)

## 1.3.0 (2026-12-15)

#### Features

- add synced playback activity markers with jump-back UI and retention (0c44976)

#### Documentation

- README: clean up markdown table formatting and styling (c0bb8a7)

### 1.2.1 (2026-12-10)

#### Bug Fixes

- android: use main executor and auto-reconnect in PlayerControllerBridge (b0e0ce4)
- android: dispatch widget playback via MediaController to prevent FGS timeout crashes (93b497f)
- android: harden media service session, wake lock, and Bluetooth resumption (f423c6a)

#### Documentation

- add Web and Android screenshots to README (069ee19)

## 1.2.0 (2026-12-07)

#### Features

- warn Android client when server is on a newer major version (2f9e98d)
- add optional chime sound when auto-skipping ads (5b1d799)

#### Maintenance

- set foonver push to true (e3ef35b)
- agents file (2021f04)

### v1.1.1 (2026-12-07)

## 1.1.0 (2026-12-07)

#### Features

- add dark and light mode support for web and Android (5d9a00a)

## 1.0.0 (2026-12-07)

#### Features

- add Android ad markers, live-scrolling transcript, and reliable timecode sync (BREAKING CHANGE) (fcbd583)

## 0.15.0 (2026-12-07)

#### Features

- add Transcript & Ad Manager with duration sanity check and remove Gemini audio path (4dbe66d)

#### Documentation

- add Android Auto sideloading instructions to README (7f30311)

## 0.14.0 (2026-12-06)

#### Features

- add recent episodes in library and per-subscription episode filters (7bf603f)

## 0.13.0 (2026-12-06)

#### Features

- remove episode from queue when marked as played (716f297)

#### Bug Fixes

- prevent web audio element reset when downloads or callbacks change (e67dc6d)

### 0.12.1 (2026-12-06)

#### Bug Fixes

- set Android widget minWidth/minHeight for true 4x1 sizing (8c1153c)

## 0.12.0 (2026-12-06)

#### Features

- add 4x1 Android home-screen player widget (f21046a)
- add left/right arrow key shortcuts (-15s / +30s) in web player (df9e88f)

#### Bug Fixes

- show actual cached byte size for downloaded web episodes (ef7f626)

## 0.11.0 (2026-12-05)

#### Features

- add bounded LRU server-side audio cache for DAI consistency (9022f8b)

## 0.10.0 (2026-12-05)

#### Features

- add single-use invite code system for friends and family (b879620)

## 0.9.0 (2026-12-05)

#### Features

- add auto-delete played downloads and download manager on web and android (8d80601)

## 0.8.0 (2026-12-05)

#### Features

- auto-mark episodes played within 3 min of end and add web hash routing (a26f963)

## 0.7.0 (2026-12-05)

#### Features

- android: bring Android app to Web parity (Up Next, Continue Listening, Segment Manager, category skips, Now Playing transcript) (0f9781b)

#### Documentation

- add GPL-3.0 license (61b6391)

#### Continuous Integration

- support signed Android release APKs and automatic SemVer versionCode (c6e6524)

## 0.6.0 (2026-12-05)

#### Features

- expand Up Next with full episode controls, Continue Listening, and active highlight (de4da8b)

#### Bug Fixes

- decode HTML entities in RSS titles and descriptions (cc82108)

### 0.5.1 (2026-12-05)

#### Bug Fixes

- prefer Whisper over pre-DAI RSS transcripts and proxy client audio through server stream (481981b)

## 0.5.0 (2026-12-05)

#### Features

- persist Whisper transcripts and add live CC subtitles and searchable transcript drawer (0270441)

#### Bug Fixes

- refine Whisper transcript formatting and LLM ad-detection prompt for hybrid STT+LLM (d7b29e2)

## 0.4.0 (2026-12-05)

#### Features

- add ad segment manager, categories, quotes, delete, and force re-detect (d596c45)

### 0.3.1 (2026-12-05)

#### Bug Fixes

- improve Gemini ad detection with overlapping 15-min chunks and quote grounding (2c6411a)

## 0.3.0 (2026-12-05)

#### Features

- add native Gemini audio ad detection via Files API (5a1c015)

#### Bug Fixes

- reuse cached ad-detection results on manual trigger (23d6d10)

#### Continuous Integration

- deploy and release together on version tags to avoid duplicate builds (172f7e5)

## 0.2.0

#### Features

- add foonver version tracking across server, web, and android (a562148)

#### Misc

- Add Milestone 3: cloud-API ad detection pipeline and UI triggers (06bc470)
- Shift login screen above keyboard and open app from media notification (42344e1)
- Enable password keyboard type and autofill hints on Android login (be9e815)
- Add certbot-ready nginx config and server setup script (ff21fc5)
- Use port 8091 for production deployment on aether.uplink.fi (ec568ae)
- Initial commit: Foonpod server, Web PWA, Android/Auto app, and CI/deploy workflows (6f70128)
