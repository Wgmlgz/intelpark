import re
import secrets
import time
from collections import OrderedDict
from pathlib import PurePosixPath
from threading import Lock
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qsl, quote, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import Request, build_opener

from .client import NoRedirects, UpstreamError


MAX_PLAYLIST_BYTES = 2 * 1024 * 1024
TICKET_LIMIT = 8192
URI_ATTRIBUTE = re.compile(r'(?<=\bURI=")[^"]+(?=")')
MEDIA_TYPES = {
    ".m4s": "video/iso.segment", ".mp4": "video/mp4", ".ts": "video/mp2t",
    ".aac": "audio/aac", ".vtt": "text/vtt", ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
}


def video_url(camera, name):
    stream, token = camera.get("stream"), camera.get("streamToken")
    if not isinstance(stream, str) or not isinstance(token, str) or not token:
        raise UpstreamError("Camera has no stream credentials")
    return f"{stream.rstrip('/')}/{name}?{urlencode({'token': token})}"


def camera_media(client, camera, action, start=None, end=None):
    if action == "live":
        return video_url(camera, "index.m3u8")
    if action == "snapshot":
        return camera.get("snapshot")
    if action == "recording":
        return video_url(camera, f"index-{start}-{end - start}.m3u8")
    if action == "clip":
        stream_id = PurePosixPath(urlsplit(video_url(camera, "index.m3u8")).path).parent.name
        name = f"archive-{start}-{end - start}.mp4"
        return f"https://video0.intelpark.ru/{quote(stream_id, safe='')}/{name}?{urlencode({'token': camera['streamToken']})}"
    url = video_url(camera, "recording_status.json")
    validate_url(url)
    data = client._json(f"{url}&{urlencode({'from': start, 'to': end})}")
    if not isinstance(data, list):
        raise UpstreamError("Intelpark returned unexpected recording availability")
    return data


def validate_url(url):
    try:
        parts = urlsplit(url)
        host = parts.hostname or ""
        if (parts.scheme == "https" and (host == "intelpark.ru" or host.endswith(".intelpark.ru"))
                and parts.port in (None, 443) and parts.username is None and parts.password is None
                and not parts.fragment and "\\" not in parts.netloc):
            return parts
    except (ValueError, TypeError, AttributeError):
        pass
    raise UpstreamError("The camera returned an unsupported media URL")


class MediaTickets:
    def __init__(self):
        self.lock = Lock()
        self.tickets = OrderedDict()
        self.identifiers = {}
        self.opener = build_opener(NoRedirects())

    def issue(self, url, expires, *, download=False):
        validate_url(url)
        key = (url, expires, download)
        with self.lock:
            ticket = self.identifiers.get(key)
            if ticket is None:
                ticket = secrets.token_urlsafe(24)
                self.identifiers[key] = ticket
                self.tickets[ticket] = key
                if len(self.tickets) > TICKET_LIMIT:
                    _, old = self.tickets.popitem(last=False)
                    del self.identifiers[old]
            else:
                self.tickets.move_to_end(ticket)
        return f"/media/{ticket}"

    def resolve(self, ticket):
        with self.lock:
            key = self.tickets.get(ticket)
            if key is not None and key[1] > time.time():
                self.tickets.move_to_end(ticket)
                return key
        return None

    def open(self, url, byte_range):
        validate_url(url)
        headers = {"Accept-Encoding": "identity"}
        if byte_range and re.fullmatch(r"bytes=(?:[0-9]+-[0-9]*|-[0-9]+)", byte_range):
            headers["Range"] = byte_range
        try:
            return self.opener.open(Request(url, headers=headers), timeout=15)
        except HTTPError as error:
            error.close()
            raise UpstreamError(f"Intelpark media returned HTTP {error.code}") from None
        except (URLError, OSError):
            raise UpstreamError("Intelpark media connection failed") from None

    def playlist(self, response, base, expires):
        raw = response.read(MAX_PLAYLIST_BYTES + 1)
        if len(raw) > MAX_PLAYLIST_BYTES or not raw.startswith(b"#EXTM3U"):
            raise UpstreamError("Intelpark returned an invalid HLS playlist")
        parent = urlsplit(base)

        def proxied(uri):
            parts = validate_url(urljoin(base, uri))
            query = parse_qsl(parts.query, keep_blank_values=True)
            if parts.netloc == parent.netloc and not any(key == "token" for key, _ in query):
                token = urlencode([(key, value) for key, value in parse_qsl(parent.query) if key == "token"])
                parts = parts._replace(query="&".join(filter(None, (parts.query, token))))
            return self.issue(urlunsplit(parts), expires)

        try:
            lines = raw.decode("utf-8").splitlines()
        except UnicodeDecodeError:
            raise UpstreamError("Intelpark returned an invalid HLS playlist") from None
        return ("\n".join(
            URI_ATTRIBUTE.sub(lambda match: proxied(match[0]), line) if line.startswith("#")
            else proxied(line.strip()) if line.strip() else line for line in lines
        ) + "\n").encode()
