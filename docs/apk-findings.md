# Дворецкий for Android 3.6.2

The supplied XAPK contains `com.ionicframework.intelpark3867145` version `3.6.2` (build `141`) with a base APK and Android resource splits. REA reported 6,811 classes. The base APK SHA-256 is `7c3f424fffa5813128075f0e8a7de18a76902639e30743d72b6976a2d60051fe`.

## Login and gates

The Android client configures Retrofit with `https://core.internal.intelpark.ru/api/`. Its `ApiService` interface declares these operations under `v1/old_person_v2/`. The phone-based app flow sends `client=3.6.2` and a phone number of the form `7XXXXXXXXXX`.

| Operation | Upstream request | Observed app behavior |
| --- | --- | --- |
| Request a login code | `GET get_auth_code`, with `phone` and `client` | Checks the response's `sent` flag |
| Exchange a code | `GET get_auth_hash`, with `phone`, `code`, and `client` | Stores the returned `phone` and `hash` for later requests |
| Verify a session | `GET check_auth`, with `phone`, `hash`, and `client` | Checks the session on startup. The interface also declares a `phid` variant. |
| List gates | `GET get_gates`, with `phone`, `hash`, and `client` | Loads properties (`oid`, `name`) with nested gates (`gid`, `name`, and related metadata) |
| Open a gate | `GET open_gate`, with `gateId`, `phone`, `hash`, and `client` | Parses the selected gate ID as an integer, then reads a boolean `result` and an `errors` list |

`BarriersFragment`, the Android widget, and the Android Auto entry point all use `openGate` for the gate action. The app code inspected provides no separate close or position operation. Whether the controller closes automatically, or how any specific installation handles a second command, remains unknown. The gateway exposes `POST` for its local open route and does not retry the upstream command.

## Other app features

Gate cards load the `snapshotImage` JPEG returned by `get_gates`. Selecting the image opens the same snapshot at a larger size, or plays `<liveUrl>/index.m3u8` when `liveCam` is `1`. The gate payload also has a `snapshot` MP4 field. The independent camera list is populated by `get_cameras`.

| Feature | Observed upstream route or behavior |
| --- | --- |
| Properties | `GET get_objects` |
| Guest passes | `GET`, `PUT`, and `DELETE pass` |
| Notifications | `GET` and `DELETE notifications`, plus `PUT set_notification_viewed` |
| Push registration | `PUT set_push_token` |
| Cameras | `GET get_cameras` for listing and `camId` lookup. The camera payload gives a snapshot URL, stream base URL, a stream token, and its expiry. `VideoActivity` requests `<stream>/index.m3u8?token=…` for live HLS and refreshes the token through the camera lookup. |
| Recordings | The camera's stream host serves `recording_status.json` with `token`, `from`, and `to` in Unix seconds. Playback requests `index-<start>-<duration>.m3u8`. `ApiVideo` describes MP4 downloads at `https://video0.intelpark.ru/<stream-id>/archive-<start>-<duration>.mp4`. |

## Evidence and verification

- REA package inventory `ev_fa2503096dc99443c0770d22cda4f430bd08b9e22c809c2329a06d6c1cb70749` and `ApiService` class inventory `ev_f6b6a4aa712f8e1b53c018e1493c72f9af981b6cf49acaea432ddd0a9b2dc3d4` identify the artifact and available methods.
- Retrofit annotations, UI call sites, and response fields came from local JADX class source. The declarations in `ApiService` are abstract, so REA's method inspection reports no body for those methods.
- A credential-free request to the upstream host's root returned HTTP 404 over verified HTTPS. The account flow and physical gate behavior still need live validation with the user's account.
