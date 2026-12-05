# Intelpark gate API

A Docker-hosted HTTP API and web console for the Intelpark Дворецкий Android app. It covers gate access, cameras and recordings, properties, guest passes, notifications, and account login.

## Run the demo

On a fresh checkout, create the local configuration and start the container.

```sh
(umask 077; set -C; test ! -e .env && test ! -L .env && mkdir -p .intelpark &&
  { cat .env.example
    printf 'INTELPARK_API_TOKEN=%s\n' "$(openssl rand -hex 32)"
    printf 'INTELPARK_UID=%s\nINTELPARK_GID=%s\n' "$(id -u)" "$(id -g)"
  } > .intelpark/.env && ln -s .intelpark/.env .env)
docker compose up --build -d --wait
```

The project’s `.env` links to the single private configuration file at `.intelpark/.env`. Docker mounts that directory so the console can update the file atomically without mounting the rest of the checkout. The stored UID and GID let the container write it as the host owner.

Open `http://127.0.0.1:8080/` and paste `INTELPARK_API_TOKEN` from `.env` to unlock the console. Demo mode uses synthetic video and simulated data. The demo SMS code is `1234`, and changes to demo passes and notifications last until the service restarts or the demo account is reset.

The console uses shadcn/ui’s default dark theme, regardless of your system appearance. Docker builds the Next.js console with `npm ci` and `next build` before starting the service. The build exports static files from `frontend/out`, and the Python gateway serves those files on the same origin as the API without a Node.js runtime.

```sh
. ./.env
curl -fsS http://127.0.0.1:8080/health
curl -fsS -H "Authorization: Bearer $INTELPARK_API_TOKEN" \
  http://127.0.0.1:8080/v1/gates
curl -fsS -X POST -H "Authorization: Bearer $INTELPARK_API_TOKEN" \
  http://127.0.0.1:8080/v1/gates/1/open
```

| Route | Result |
| --- | --- |
| `GET /health` | Container liveness and API mode |
| `GET /v1/gates` | Gate and property IDs and names, with a dial-in number and temporary preview URLs where Intelpark supplies them |
| `POST /v1/gates/{id}/open` | Command acceptance, with HTTP 409 if Intelpark rejects it |
| `GET /v1/properties` | Properties linked to the account, including pass settings and balance where returned |
| `GET /v1/passes`, `POST /v1/passes`, `DELETE /v1/passes/{id}` | List, create, and delete guest passes |
| `GET /v1/notifications`, `PUT /v1/notifications/{id}/read`, `DELETE /v1/notifications/{id}` | List, mark as read, and delete notifications |
| `PUT /v1/push-token` | Register a Firebase device token already issued for use with Intelpark |
| `GET /v1/cameras` | Cameras available to the account |
| `GET /v1/cameras/{id}/live`, `GET /v1/cameras/{id}/snapshot` | Fetch a temporary URL for live HLS or a camera snapshot |
| `GET /v1/cameras/{id}/recordings`, `/recording`, `/clip` | Find recording ranges, get an archive HLS URL, or get an MP4 download URL |
| `GET /v1/account`, `GET /v1/account/check`, `DELETE /v1/account` | Get local account status, check the saved login with Intelpark, or sign out locally |
| `POST /v1/account/code`, `POST /v1/account/login` | Request an SMS code and exchange it for a saved Intelpark login |

Every `/v1` request uses `Authorization: Bearer <INTELPARK_API_TOKEN>`. Guest pass creation accepts `objectId`, `amount`, `from`, and `to` (`YYYY-MM-DD` dates), plus optional `phone` and `carNumber`. The pass and account endpoints accept formatted `+7` phone numbers, including spaces, parentheses, and dashes. `/login` also accepts `code` as a string. Push registration accepts `token`.

Recording endpoints use `from` and `to` query parameters in Unix seconds, with a maximum span of 24 hours per call. Media responses include `url`, plus `expires_at` for live Intelpark media. Use the URL relative to the gateway origin. The gateway proxies approved HTTPS Intelpark media hosts and returns short-lived links that can be used without the bearer token. An expired media link can be replaced using the corresponding authenticated camera endpoint. The web console refreshes playback credentials automatically.

A gate’s `preview` can contain `snapshot_url` and, when live viewing is enabled for that gate, `live_url`. These views come from the gate list and can be available when `/v1/cameras` is empty. Gate cards and enlarged snapshot views refresh every five seconds while the tab is visible.

Select **Open all gates** and confirm to send an open command to each listed gate in parallel. The console reports how many commands were accepted and names the gates it couldn’t confirm. Select **Gate info** to copy or call a gate’s dial-in number. Intelpark requires the call to come from a registered phone number. Drag the handles on gate cards to change their order. The order is saved in the current browser and also supports keyboard reordering.

## Use your Intelpark account

1. Set `INTELPARK_MODE=live` in `.env`, then run `docker compose up -d --wait`.
2. Unlock the console, open **Account**, and sign in with the phone number and SMS code used by Дворецкий. The gateway writes the returned phone number and credential to `.env` alongside the existing settings.
3. Use **Gates** to find your gates or **Cameras** to see the feeds available to your account. **Account** lists your properties and their balances.

If you already have an SMS code, enter your phone number and the code directly in **Account**. For terminal setup, install `requirements.txt` in a Python virtual environment and run `python3 -m intelpark login` to save the login in `.env`, then restart the running gateway with `docker compose restart api`. Signing out in the console removes `INTELPARK_PHONE` and `INTELPARK_HASH` from that file.

Push registration forwards an existing Firebase token. The browser console displays the notifications available through the Intelpark API.

An accepted command reports the server's acknowledgement. Physical position is unknown. A connection failure can leave the result of an open request unknown, so check the gate before repeating it. See the [APK findings](docs/apk-findings.md) for what the app exposes around closing, passes, notifications, and cameras.

## Project layout

| Path | Contents |
| --- | --- |
| `intelpark/` | HTTP API, onboarding command, Intelpark client, and camera proxy |
| `frontend/` | Next.js and shadcn/ui console with HLS.js playback |
| `intelpark/web/demo/` | Generated demo media |
| `Dockerfile`, `compose.yaml` | Container build and service configuration |
| `sources/` | Local APK or XAPK inputs |
| `scripts/rea-android` | Pinned REA CLI launcher for Android inspection |
| `.analysis/` | Local provider JAR, extracted APK, and generated evidence |

## Reproduce the APK inspection

The launcher uses `rea-agents@6.8.0`, Node.js, and Java 17 or newer. Set `JAVA_HOME` if Java is outside your shell path. The launcher also detects the Homebrew `openjdk@25` installation on Apple Silicon.

On a fresh checkout with the XAPK in `sources/`, download and verify the provider, then extract the base APK.

```sh
mkdir -p .analysis/apk .analysis/tools
jar=.analysis/tools/jadx-headless-mcp-0.7.1-all.jar
curl -fsSL https://github.com/1013503897/jadx-headless-mcp/releases/download/v0.7.1/jadx-headless-mcp-0.7.1-all.jar -o "$jar"
printf '%s  %s\n' 6e5eacf500b64292bfb73c49797c1958f6ee44646e43e868039ae7feb573ff75 "$jar" | shasum -a 256 -c -

apk="$PWD/.analysis/apk/com.ionicframework.intelpark3867145.apk"
unzip -p sources/*.xapk com.ionicframework.intelpark3867145.apk > "$apk"
sh scripts/rea-android inspect-android-package "$apk" --format json > .analysis/package.json
sh scripts/rea-android inspect-android-class "$apk" \
  com.ionicframework.intelpark3867145.data.remote.ApiService --format json > .analysis/ApiService.json
```
