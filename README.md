# Foonpod

Version 1.2.0

Self-hosted podcast metadata & sync server (**Go + SQLite**) with a **TypeScript / React PWA** desktop client and a native **Kotlin / Jetpack Compose / Media3 Android & Android Auto** app.

## Screenshots

### Web (PWA)

|                                        Library                                        |                                       Up Next Queue                                       |                                             Live Transcript                                             |
| :-----------------------------------------------------------------------------------: | :---------------------------------------------------------------------------------------: | :-----------------------------------------------------------------------------------------------------: |
| <img src="docs/screenshots/web-library.webp" alt="Foonpod Web Library" width="280" /> | <img src="docs/screenshots/web-queue.webp" alt="Foonpod Web Up Next Queue" width="280" /> | <img src="docs/screenshots/web-transcript.webp" alt="Foonpod Web Player with Transcript" width="280" /> |

### Android

|                                            Library                                            |                                       Episodes & Ad-Skip                                        |                                             Player & Transcript                                             |
| :-------------------------------------------------------------------------------------------: | :---------------------------------------------------------------------------------------------: | :---------------------------------------------------------------------------------------------------------: |
| <img src="docs/screenshots/android-library.webp" alt="Foonpod Android Library" width="240" /> | <img src="docs/screenshots/android-episodes.webp" alt="Foonpod Android Episodes" width="240" /> | <img src="docs/screenshots/android-player.webp" alt="Foonpod Android Player with Transcript" width="240" /> |

## Architecture

- **`server/`**: Pure-Go single binary (`modernc.org/sqlite`, `chi`, `gofeed`, zero CGO). Manages subscriptions, background RSS polling (ETag / `If-Modified-Since`), Last-Write-Wins delta sync (`/api/v1/sync`), synced playback queue, episode skip-segments (`ad` / `chapter`), and a Range-aware CORS pass-through audio stream proxy.
- **`web/`**: React + Vite + Tailwind CSS PWA embedded into the Go binary. Downloads episodes locally in browser Cache Storage, integrates with Linux desktop media keys (Media Session / MPRIS), and auto-skips ad segments.
- **`android/`**: Native Android app (`dev.foonly.foonpod`) with Media3 `MediaLibraryService` for Android Auto (4 tabs: **Up Next**, **Continue**, **Library**, **Downloaded**), Room offline cache, direct audio downloads, Wi-Fi auto-download for the Queue, and WorkManager background sync.
- **`api/openapi.yaml`**: Versioned `/api/v1` contract shared across Web and Android.
- **`deploy/`**: `systemd` unit and `nginx` reverse proxy configuration for `foonpod.foonly.dev`.

## Local Development

```bash
make dev-server     # Go API on http://localhost:8080
make dev-web        # Vite PWA on http://localhost:5173 (proxies /api -> :8080)
make build          # Single binary with embedded PWA -> bin/foonpod
make build-android  # Dockerized Gradle build + unit tests -> bin/foonpod-debug.apk
docker compose up --build
```

## Android Auto

Because Foonpod is sideloaded (installed from a GitHub Release APK or built locally) rather than installed via the Google Play Store, Android Auto hides it from the car launcher by default. To enable sideloaded apps in Android Auto:

1. Open **Settings → Connected devices → Connection preferences → Android Auto** on your phone (or search for **Android Auto** in Settings).
2. Scroll to the bottom and tap **Version** (or **Version and permission info**) **10 times** until prompted to enable developer settings, then tap **OK**.
3. Tap the **⋮** menu in the top-right corner and open **Developer settings**.
4. Scroll down and enable **Unknown sources**.
5. _(Optional)_ Return to Android Auto settings, open **Customize launcher**, and verify that **Foonpod** is checked.
6. Reconnect to your car (or restart Android Auto) for Foonpod to appear in the launcher.

## Deploying to Your Linux Server (`foonpod.foonly.dev`)

### 1. One-Time Server Setup

On your server:

```bash
# Create service user and data directory
sudo useradd --system --home-dir /var/lib/foonpod --shell /usr/sbin/nologin foonpod
sudo mkdir -p /var/lib/foonpod
sudo chown foonpod:foonpod /var/lib/foonpod

# Install systemd unit and nginx config (from deploy/)
sudo cp deploy/foonpod.service /etc/systemd/system/foonpod.service
sudo systemctl daemon-reload
sudo systemctl enable foonpod

sudo cp deploy/nginx.conf /etc/nginx/sites-available/foonpod.foonly.dev
sudo ln -s /etc/nginx/sites-available/foonpod.foonly.dev /etc/nginx/sites-enabled/
sudo certbot --nginx -d foonpod.foonly.dev
sudo nginx -t && sudo systemctl reload nginx
```

### 2. GitHub Actions Automated Deploy

Allow your SSH deploy user to install the binary and restart the service without a password (`/etc/sudoers.d/foonpod-deploy`):

```text
<deploy-user> ALL=(root) NOPASSWD: /usr/bin/install -m 0755 /tmp/foonpod /usr/local/bin/foonpod, /usr/bin/systemctl restart foonpod
```

Add these **Repository Secrets** in GitHub (**Settings → Secrets and variables → Actions**):

| Secret           | Description                              |
| ---------------- | ---------------------------------------- |
| `DEPLOY_HOST`    | Server hostname or IP                    |
| `DEPLOY_USER`    | SSH username                             |
| `DEPLOY_SSH_KEY` | Private SSH key authorized on the server |
| `DEPLOY_PORT`    | _(Optional)_ SSH port (defaults to `22`) |

Every push to `main` builds the embedded Linux `amd64` binary and deploys it to your server automatically. Pushing a tag like `v1.2.0` also publishes a GitHub Release with both the Linux server binary and the Android APK.

## Versioning & Releases

Releases are managed with `foonver` via `make release` (`foonver auto --push`):

- **Android app updates = major bump**: Any change that requires updating the Android app must be marked as a breaking change in its commit message (e.g., `feat!:` / `fix!:` or a `BREAKING CHANGE:` footer) so that the **major** version is bumped.

## Environment Variables

| Variable                       | Default                                               | Description                                                                           |
| ------------------------------ | ----------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `FOONPOD_ADDR`                 | `:8080`                                               | HTTP listen address                                                                   |
| `FOONPOD_DB_PATH`              | `./foonpod.db`                                        | Path to SQLite database                                                               |
| `FOONPOD_POLL_INTERVAL`        | `30m`                                                 | Background RSS refresh interval                                                       |
| `FOONPOD_ALLOW_REGISTRATION`   | `false`                                               | Allow additional user signups after the first user                                    |
| `FOONPOD_ADMIN_USER`           | _(empty)_                                             | Optional bootstrap username on empty DB                                               |
| `FOONPOD_ADMIN_PASSWORD`       | _(empty)_                                             | Optional bootstrap password on empty DB                                               |
| `FOONPOD_STATIC_DIR`           | _(empty)_                                             | Optional override directory for web assets                                            |
| `FOONPOD_CORS_ORIGINS`         | `*`                                                   | `Access-Control-Allow-Origin` header value                                            |
| `FOONPOD_STT_API_KEY`          | _(empty)_                                             | API key for Whisper-compatible STT (fallback if Gemini key not set; defaults to Groq) |
| `FOONPOD_STT_API_URL`          | `https://api.groq.com/openai/v1/audio/transcriptions` | Whisper STT endpoint                                                                  |
| `FOONPOD_STT_MODEL`            | `whisper-large-v3-turbo`                              | Whisper STT model                                                                     |
| `FOONPOD_LLM_API_KEY`          | _(falls back to STT key)_                             | API key for OpenAI-compatible chat completions LLM                                    |
| `FOONPOD_LLM_API_URL`          | `https://api.groq.com/openai/v1/chat/completions`     | Chat completions endpoint (Groq / OpenAI / Gemini / Ollama)                           |
| `FOONPOD_LLM_MODEL`            | `llama-3.3-70b-versatile`                             | LLM model used for ad classification                                                  |
| `FOONPOD_AD_DETECT_AUTO_QUEUE` | `true`                                                | Auto-analyze episodes when added to Up Next queue                                     |

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
