import json
import re
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener


BASE_URL = "https://core.internal.intelpark.ru/api/v1/old_person_v2/"
APP_VERSION = "3.6.2"
MAX_RESPONSE_BYTES = 2 * 1024 * 1024


class UpstreamError(Exception):
    pass


class LoginCodeCooldown(UpstreamError):
    def __init__(self, message, retry_after):
        super().__init__(message)
        self.retry_after = retry_after


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class IntelparkClient:
    def __init__(self, phone, auth_hash=""):
        self.phone = phone
        self.auth_hash = auth_hash
        self.opener = build_opener(NoRedirects())

    def _request(self, operation, *, authenticated=True, method="GET", body=None, **parameters):
        query = {"phone": self.phone, "client": APP_VERSION, **parameters}
        if authenticated:
            query["hash"] = self.auth_hash
        return self._json(f"{BASE_URL}{operation}?{urlencode(query)}", method, body)

    def _json(self, url, method="GET", body=None):
        headers = {"Accept": "application/json", "Accept-Encoding": "identity"}
        if body is not None:
            headers["Content-Type"] = "application/json"
        request = Request(url, json.dumps(body).encode() if body is not None else None, headers, method=method)
        try:
            with self.opener.open(request, timeout=10) as response:
                payload = response.read(MAX_RESPONSE_BYTES + 1)
            if len(payload) > MAX_RESPONSE_BYTES:
                raise UpstreamError("Intelpark response was too large")
            return json.loads(payload)
        except HTTPError as error:
            error.close()
            raise UpstreamError(f"Intelpark returned HTTP {error.code}") from None
        except (URLError, OSError):
            raise UpstreamError("Intelpark connection failed") from None
        except (ValueError, RecursionError):
            raise UpstreamError("Intelpark returned invalid JSON") from None

    def request_code(self):
        result = self._request("get_auth_code", authenticated=False)
        if isinstance(result, dict):
            message = result.get("successMessage")
            if result.get("sent") is True:
                return message if isinstance(message, str) else None
            errors = result.get("errors")
            if isinstance(errors, list):
                details = " ".join(item for item in errors if isinstance(item, str)).strip()
                if details:
                    cooldown = re.search(r"Повторно запросить код можно будет через\s+(\d{1,10})\s+с\.", details)
                    if cooldown:
                        raise LoginCodeCooldown(details[:500], int(cooldown[1]))
                    raise UpstreamError(details[:500])
        raise UpstreamError("Intelpark did not confirm sending the login code")

    def exchange_code(self, code):
        result = self._request("get_auth_hash", authenticated=False, code=code)
        if not isinstance(result, dict):
            raise UpstreamError("Intelpark returned an unexpected login response")
        phone, auth_hash = result.get("phone"), result.get("hash")
        if not isinstance(phone, str) or not phone.isascii() or not phone.isdecimal():
            raise UpstreamError("Intelpark did not return a valid login phone number")
        if not isinstance(auth_hash, str) or not auth_hash or not all(33 <= ord(c) <= 126 for c in auth_hash):
            raise UpstreamError("Intelpark did not return a valid login credential")
        return phone, auth_hash

    def list_gates(self):
        result = self._request("get_gates")
        try:
            if not isinstance(result, list):
                raise TypeError
            return [
                {
                    "id": str(gate["gid"]),
                    "name": gate["name"],
                    "property_id": str(group["oid"]),
                    "property_name": group["name"],
                    "phone": gate.get("phone"),
                    "snapshot_image": gate.get("snapshotImage"),
                    "live_stream": gate.get("liveUrl") if gate.get("liveCam") in ("1", 1) else None,
                }
                for group in result
                for gate in group["gates"]
            ]
        except (KeyError, TypeError):
            raise UpstreamError("Intelpark returned an unexpected gate list") from None

    def open_gate(self, gate_id):
        return self._action("open_gate", gateId=gate_id)["result"]

    def _action(self, operation, **options):
        result = self._request(operation, **options)
        if not isinstance(result, dict) or type(result.get("result")) is not bool:
            raise UpstreamError("Intelpark returned an unexpected action response")
        return result

    def _list(self, operation):
        result = self._request(operation)
        if not isinstance(result, list) or not all(isinstance(item, dict) for item in result):
            raise UpstreamError("Intelpark returned an unexpected list")
        return result

    def check_auth(self):
        result = self._request("check_auth")
        auth = result.get("auth") if isinstance(result, dict) else None
        if isinstance(auth, bool):
            return auth
        if isinstance(auth, str):
            return auth != "unauth"
        raise UpstreamError("Intelpark returned an unexpected account response")

    def list_properties(self):
        return self._list("get_objects")

    def list_passes(self):
        return self._list("pass")

    def create_pass(self, details):
        return self._action("pass", method="PUT", body=details)

    def delete_pass(self, pass_id):
        return self._action("pass", method="DELETE", id=pass_id)

    def list_notifications(self):
        return self._list("notifications")

    def mark_notification_read(self, notification_id):
        return self._action("set_notification_viewed", method="PUT", id=notification_id)

    def delete_notification(self, notification_id):
        return self._action("notifications", method="DELETE", id=notification_id)

    def register_push_token(self, token):
        return self._action("set_push_token", method="PUT", body={"token": token})

    def list_cameras(self):
        result = self._request("get_cameras")
        if not isinstance(result, dict) or not isinstance(result.get("list"), list):
            raise UpstreamError("Intelpark returned an unexpected camera list")
        return result["list"]

    def get_camera(self, camera_id):
        result = self._request("get_cameras", camId=camera_id)
        if not isinstance(result, dict) or str(result.get("camId")) != camera_id:
            raise UpstreamError("Intelpark did not return this camera")
        return result
