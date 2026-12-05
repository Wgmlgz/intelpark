import base64
import hashlib
import hmac
import json
import re
import shutil
import time
from datetime import date
from functools import lru_cache
from http.server import BaseHTTPRequestHandler
from pathlib import Path, PurePosixPath
from urllib.parse import parse_qs, unquote, urlsplit

from .client import IntelparkClient, LoginCodeCooldown, UpstreamError
from .media import MEDIA_TYPES, camera_media, validate_url
from .phone import format_gate_phone, normalize_phone


WEB_ROOT = Path(__file__).with_name("web")
CONSOLE_ROOT = WEB_ROOT / "console"
STATIC_ASSETS = {
    "/demo/index.m3u8": ("demo/index.m3u8", "application/vnd.apple.mpegurl"),
    "/demo/clip.mp4": ("demo/clip.mp4", "video/mp4"),
    "/demo/snapshot.jpg": ("demo/snapshot.jpg", "image/jpeg"),
    **{f"/demo/index{i}.ts": (f"demo/index{i}.ts", "video/mp2t") for i in range(3)},
}
LIST_ROUTES = {
    "/v1/properties": ("properties", "list_properties"),
    "/v1/passes": ("passes", "list_passes"),
    "/v1/notifications": ("notifications", "list_notifications"),
}
GATE_ACTION = re.compile(r"/v1/gates/([0-9]{1,10})/open")
PASS_ITEM = re.compile(r"/v1/passes/([0-9]{1,10})")
NOTIFICATION = re.compile(r"/v1/notifications/([^/]+)(/read)?")
CAMERA = re.compile(r"/v1/cameras/([^/]+)/(live|snapshot|recordings|recording|clip)")
CSP = "default-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
CONSOLE_ASSET = re.compile(r"/_next/static/[A-Za-z0-9_./~-]+")
CONSOLE_MIME = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2"}


@lru_cache(maxsize=1)
def console_document():
    html = (CONSOLE_ROOT / "index.html").read_bytes()
    inline = re.findall(rb"<script\b[^>]*>(.*?)</script>", html, re.DOTALL)
    hashes = ["'sha256-" + base64.b64encode(hashlib.sha256(script).digest()).decode("ascii") + "'" for script in inline if script]
    return html, CSP + "; script-src 'self' " + " ".join(hashes) + "; style-src 'self' 'unsafe-inline'"


class APIError(Exception):
    def __init__(self, status, message, headers=None):
        super().__init__(message)
        self.status = status
        self.headers = headers


def identifier(value):
    value = unquote(value)
    if not value or len(value) > 160 or not value.isprintable() or "/" in value:
        raise APIError(400, "Invalid identifier")
    return value


def integer(value, name, maximum=2_147_483_647):
    if isinstance(value, str) and re.fullmatch(r"[0-9]{1,12}", value):
        value = int(value)
    if type(value) is not int or not 1 <= value <= maximum:
        raise APIError(400, f"Invalid {name}")
    return value


def pass_details(body):
    result = {key: integer(body.get(key), key) for key in ("objectId", "amount")}
    try:
        dates = [date.fromisoformat(body[key]) for key in ("from", "to")]
        if dates[0] > dates[1]:
            raise ValueError
    except (ValueError, KeyError, TypeError):
        raise APIError(400, "Use an ordered pass date range in YYYY-MM-DD format") from None
    result.update(zip(("from", "to"), (day.isoformat() for day in dates)))
    if body.get("phone"):
        result["phone"] = phone_input(body["phone"])
    if body.get("carNumber"):
        plate = body["carNumber"]
        if not isinstance(plate, str) or not 1 <= len(plate.strip()) <= 16 or not plate.isprintable():
            raise APIError(400, "Invalid vehicle plate")
        result["carNumber"] = plate.strip()
    return result


def phone_input(value):
    try:
        return normalize_phone(value)
    except ValueError as error:
        raise APIError(400, str(error)) from None


class API(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(20)

    def log_request(self, code="-", size="-"):
        self.log_message("%s", code)

    def headers_for(self, status, content_type, length=None, headers=None):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        if length is not None:
            self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.end_headers()

    def send_bytes(self, status, body, content_type, headers=None):
        self.headers_for(status, content_type, len(body), headers)
        self.wfile.write(body)

    def respond(self, status, data, headers=None):
        self.send_bytes(status, json.dumps(data).encode(), "application/json", headers)

    def body_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= 16384 or self.headers.get_content_type() != "application/json":
                raise ValueError
            body = json.loads(self.rfile.read(length))
            if isinstance(body, dict):
                return body
        except (ValueError, RecursionError):
            pass
        raise APIError(400, "Expected a JSON object of at most 16 KB")

    def require_method(self, *methods):
        if self.command not in methods:
            allowed = ", ".join(methods)
            raise APIError(405, f"Use {allowed}", {"Allow": allowed})

    def do_GET(self):
        self.dispatch()

    do_POST = do_PUT = do_DELETE = do_GET

    def dispatch(self):
        try:
            path, _, query = self.path.partition("?")
            if path == "/":
                self.require_method("GET")
                if not (CONSOLE_ROOT / "index.html").is_file():
                    raise APIError(404, "The console is available in the Docker build")
                html, policy = console_document()
                return self.send_bytes(200, html, "text/html; charset=utf-8", {"Content-Security-Policy": policy})
            if CONSOLE_ASSET.fullmatch(path):
                self.require_method("GET")
                parts = PurePosixPath(path)
                asset = CONSOLE_ROOT / path.lstrip("/")
                mime = CONSOLE_MIME.get(parts.suffix)
                if ".." in parts.parts or not mime or not asset.is_file():
                    raise APIError(404, "Asset not found")
                return self.send_bytes(200, asset.read_bytes(), mime)
            if path in STATIC_ASSETS:
                self.require_method("GET")
                if path.startswith("/demo/") and self.server.mode != "demo":
                    raise APIError(404, "Route not found")
                asset, mime = STATIC_ASSETS[path]
                return self.send_bytes(200, (WEB_ROOT / asset).read_bytes(), mime, {"Content-Security-Policy": CSP})
            if path == "/health":
                self.require_method("GET")
                return self.respond(200, {"status": "ok", "mode": self.server.mode})
            if path == "/favicon.ico":
                self.require_method("GET")
                return self.send_bytes(204, b"", "image/x-icon")
            if path.startswith("/media/"):
                self.require_method("GET")
                return self.proxy_media(path.removeprefix("/media/"))
            auth = self.headers.get("Authorization", "").encode("utf-8")
            if not hmac.compare_digest(auth, self.server.authorization):
                raise APIError(401, "Bearer token required", {"WWW-Authenticate": "Bearer"})
            result = self.route(path, query)
            return self.respond(201 if self.command == "POST" and path == "/v1/passes" else 200, result)
        except APIError as error:
            return self.respond(error.status, {"error": str(error)}, error.headers)
        except LoginCodeCooldown as error:
            return self.respond(429, {"error": str(error)}, {"Retry-After": str(error.retry_after)})
        except UpstreamError as error:
            return self.respond(502, {"error": str(error)})
        except (BrokenPipeError, ConnectionResetError, TimeoutError):
            self.close_connection = True

    def action_result(self, result, label):
        if result["result"] is not True:
            # The upstream response can contain details for the authorized account holder.
            details = result.get("errors")
            message = " ".join(item for item in details if isinstance(item, str)) if isinstance(details, list) else ""
            raise APIError(409, message or f"Intelpark rejected the {label}")
        return result

    def route(self, path, query):
        with self.server.account_lock:
            client, media_tickets = self.server.client, self.server.media
        if path == "/v1/account":
            self.require_method("GET", "DELETE")
            if self.command == "DELETE":
                self.server.save_account()
                return {"mode": self.server.mode, "configured": False}
            return {"mode": self.server.mode, "configured": client is not None}
        if path in {"/v1/account/code", "/v1/account/login"}:
            self.require_method("POST")
            return self.sign_in(path, self.body_json())
        if client is None:
            raise APIError(409, "Sign in to Intelpark first")
        if path == "/v1/account/check":
            self.require_method("GET")
            return {"authenticated": client.check_auth()}
        if path == "/v1/gates":
            self.require_method("GET")
            return {"gates": [self.gate_summary(gate, media_tickets) for gate in client.list_gates()]}
        if path == "/v1/passes" and self.command == "POST":
            return self.action_result(client.create_pass(pass_details(self.body_json())), "guest pass")
        if path in LIST_ROUTES:
            self.require_method(*(("GET", "POST") if path == "/v1/passes" else ("GET",)))
            key, method = LIST_ROUTES[path]
            return {key: getattr(client, method)()}
        if match := GATE_ACTION.fullmatch(path):
            self.require_method("POST")
            gate_id = integer(match[1], "gate ID")
            if not client.open_gate(gate_id):
                if self.server.mode == "demo":
                    raise APIError(404, "Unknown demo gate")
                raise APIError(409, "Intelpark rejected the open command")
            return {"accepted": True, "mode": self.server.mode}
        if match := PASS_ITEM.fullmatch(path):
            self.require_method("DELETE")
            return self.action_result(client.delete_pass(integer(match[1], "pass ID")), "guest pass removal")
        if match := NOTIFICATION.fullmatch(path):
            notification_id = identifier(match[1])
            if match[2]:
                self.require_method("PUT")
                result = client.mark_notification_read(notification_id)
            else:
                self.require_method("DELETE")
                result = client.delete_notification(notification_id)
            return self.action_result(result, "notification update")
        if path == "/v1/push-token":
            self.require_method("PUT")
            token = self.body_json().get("token")
            if not isinstance(token, str) or not re.fullmatch(r"[!-~]{1,4096}", token):
                raise APIError(400, "Enter a valid Firebase registration token")
            return self.action_result(client.register_push_token(token), "push token registration")
        if path == "/v1/cameras":
            self.require_method("GET")
            return {"cameras": [self.camera_summary(camera) for camera in client.list_cameras()]}
        if match := CAMERA.fullmatch(path):
            self.require_method("GET")
            return self.camera_action(client, media_tickets, identifier(match[1]), match[2], query)
        raise APIError(404, "Route not found")

    def sign_in(self, path, body):
        phone = phone_input(body.get("phone"))
        client = IntelparkClient(phone)
        demo = self.server.mode == "demo"
        if path.endswith("/code"):
            message = "Enter 1234 for the demo account." if demo else client.request_code()
            return {"sent": True, "message": message}
        code = body.get("code")
        if not isinstance(code, str) or not re.fullmatch(r"[0-9]{1,12}", code):
            raise APIError(400, "Enter the numeric SMS code")
        if demo:
            if code != "1234":
                raise APIError(409, "The demo code is 1234")
            if self.server.client is None:
                self.server.save_account(phone)
        else:
            self.server.save_account(*client.exchange_code(code))
        return {"configured": True}

    def gate_summary(self, gate, media_tickets):
        summary = {key: gate[key] for key in ("id", "name", "property_id", "property_name")}
        phone = gate.get("phone")
        if isinstance(phone, str) and phone.strip():
            phone = phone.strip()
            summary["phone"] = phone
            if formatted := format_gate_phone(phone):
                summary["phone_display"], summary["phone_e164"] = formatted
        preview = {}
        expires = int(time.time()) + 900
        snapshot = gate.get("snapshot_image")
        if snapshot:
            if self.server.mode == "demo":
                preview["snapshot_url"] = snapshot
            else:
                try:
                    preview["snapshot_url"] = media_tickets.issue(snapshot, expires)
                except UpstreamError:
                    pass
        if stream := gate.get("live_stream"):
            try:
                parts = validate_url(stream)
                playlist = parts._replace(path=f"{parts.path.rstrip('/')}/index.m3u8")
                preview["live_url"] = media_tickets.issue(playlist.geturl(), expires)
            except UpstreamError:
                pass
        if preview:
            if self.server.mode == "live":
                preview["expires_at"] = expires
            summary["preview"] = preview
        return summary

    def camera_summary(self, camera):
        if not isinstance(camera, dict) or not isinstance(camera.get("camId"), (str, int)):
            raise UpstreamError("Intelpark returned an unexpected camera entry")
        return {"id": str(camera["camId"]), "name": camera.get("camName"), "property_name": camera.get("objectName"),
                "has_snapshot": bool(camera.get("snapshot")), "has_video": bool(camera.get("stream"))}

    def camera_action(self, client, media_tickets, camera_id, action, query):
        start = end = None
        if action in {"recordings", "recording", "clip"}:
            inputs = parse_qs(query)
            start = integer(inputs.get("from", [None])[0], "start timestamp")
            end = integer(inputs.get("to", [None])[0], "end timestamp")
            if not 0 < end - start <= 86400:
                raise APIError(400, "Choose a time range of up to 24 hours")
        if self.server.mode == "demo":
            if camera_id != "demo":
                raise APIError(404, "Unknown demo camera")
            if action == "recordings":
                return {"recordings": [{"ranges": [{"from": start, "duration": min(end - start, 6)}]}]}
            asset = {"snapshot": "snapshot.jpg", "clip": "clip.mp4"}.get(action, "index.m3u8")
            return {"url": f"/demo/{asset}"}
        camera = client.get_camera(camera_id)
        media = camera_media(client, camera, action, start, end)
        if action == "recordings":
            return {"recordings": media}
        if not media:
            raise APIError(404, "Camera does not offer this media")
        now = int(time.time())
        valid_till = camera.get("streamTokenValidTill")
        expires = now + 900
        if action != "snapshot" and type(valid_till) is int and valid_till > 0:
            expires = min(expires, valid_till)
            if expires <= now:
                raise UpstreamError("Intelpark returned an expired camera token")
        return {"url": media_tickets.issue(media, expires, download=action == "clip"), "expires_at": expires}

    def proxy_media(self, ticket):
        media = self.server.media
        source = media.resolve(ticket)
        if source is None:
            raise APIError(404, "Media link has expired or is invalid")
        url, expires, download = source
        suffix = PurePosixPath(urlsplit(url).path).suffix.lower()
        with media.open(url, None if suffix == ".m3u8" else self.headers.get("Range")) as response:
            if suffix == ".m3u8" or response.headers.get_content_type() in {"application/vnd.apple.mpegurl", "application/x-mpegurl"}:
                playlist = media.playlist(response, url, expires)
                return self.send_bytes(200, playlist, "application/vnd.apple.mpegurl")
            headers = {name: response.headers[name] for name in ("Content-Range", "Accept-Ranges") if name in response.headers}
            mime = MEDIA_TYPES.get(suffix, "application/octet-stream")
            if mime.startswith("image/"):
                mime = response.headers.get_content_type()
                if mime not in {"image/jpeg", "image/png", "image/webp"}:
                    raise UpstreamError("The camera returned an unsupported image format")
            elif response.headers.get_content_type() in {"image/jpeg", "image/png", "image/webp"}:
                mime = response.headers.get_content_type()
            if download:
                headers["Content-Disposition"] = 'attachment; filename="intelpark-clip.mp4"'
            self.headers_for(response.status, mime, response.headers.get("Content-Length"), headers)
            try:
                shutil.copyfileobj(response, self.wfile, length=64 * 1024)
            except OSError:
                self.close_connection = True
