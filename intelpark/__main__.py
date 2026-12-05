import argparse
import getpass
import os
import re
from http.server import ThreadingHTTPServer
from pathlib import Path
from threading import Lock

from .api import API, APIError
from .client import IntelparkClient, UpstreamError
from .config import CREDENTIAL_KEYS, read_settings, save_credentials
from .demo import DemoClient
from .media import MediaTickets
from .phone import normalize_phone


def config_path():
    return Path(os.environ.get("INTELPARK_CONFIG_FILE", ".env"))


class Server(ThreadingHTTPServer):
    def __init__(self, address, mode, token, config_file, phone, auth_hash):
        self.mode = mode
        self.authorization = f"Bearer {token}".encode("ascii")
        self.config_file = config_file
        self.account_lock = Lock()
        self.media = MediaTickets()
        self.client = None
        if mode == "demo":
            self.client = DemoClient()
        elif phone and auth_hash:
            self.client = IntelparkClient(phone, auth_hash)
        super().__init__(address, API)

    def save_account(self, phone=None, auth_hash=None):
        with self.account_lock:
            if self.mode == "demo":
                self.client = DemoClient() if phone else None
                return
            try:
                save_credentials(self.config_file, phone, auth_hash)
            except (OSError, ValueError):
                raise APIError(500, "Could not save your Intelpark login") from None
            self.media = MediaTickets()
            self.client = IntelparkClient(phone, auth_hash) if phone else None


def serve(host, port):
    config_file = config_path()
    settings = read_settings(config_file)
    mode = os.environ.get("INTELPARK_MODE", settings.get("INTELPARK_MODE") or "demo")
    token = os.environ.get("INTELPARK_API_TOKEN", settings.get("INTELPARK_API_TOKEN") or "")
    if not re.fullmatch(r"[!-~]{24,}", token or ""):
        raise SystemExit("Set INTELPARK_API_TOKEN to at least 24 printable ASCII characters without spaces")
    if mode not in {"demo", "live"}:
        raise SystemExit("INTELPARK_MODE must be demo or live")
    credentials = settings if config_file.is_file() else os.environ
    phone, auth_hash = credentials.get("INTELPARK_PHONE"), credentials.get("INTELPARK_HASH")
    with Server((host, port), mode, token, config_file, phone, auth_hash) as server:
        print(f"Intelpark API listening on {host}:{port} in {mode} mode", flush=True)
        server.serve_forever()


def login():
    config_file = config_path()
    settings = read_settings(config_file)
    if any(settings.get(key) for key in CREDENTIAL_KEYS):
        raise SystemExit("An Intelpark login is already saved in .env")
    try:
        phone = normalize_phone(input("Intelpark phone number: "))
    except ValueError as error:
        raise SystemExit(str(error)) from None
    client = IntelparkClient(phone)
    if message := client.request_code():
        print(message)
    code = getpass.getpass("Intelpark login code: ").strip()
    if not re.fullmatch(r"[0-9]+", code):
        raise SystemExit("Enter the numeric login code")
    phone, auth_hash = client.exchange_code(code)
    save_credentials(config_file, phone, auth_hash, replace=False)
    print(f"Saved Intelpark credentials to {config_file}")


def main():
    parser = argparse.ArgumentParser(description="Intelpark API and web UI")
    commands = parser.add_subparsers(dest="command", required=True)
    server = commands.add_parser("serve", help="Run the HTTP API and web UI")
    server.add_argument("--host", default="127.0.0.1")
    server.add_argument("--port", default=8080, type=int)
    commands.add_parser("login", help="Log in with the normal Intelpark phone-code flow")
    args = parser.parse_args()
    try:
        if args.command == "login":
            login()
        else:
            serve(args.host, args.port)
    except (UpstreamError, FileExistsError) as error:
        raise SystemExit(str(error)) from None
    except KeyboardInterrupt:
        raise SystemExit(130) from None


if __name__ == "__main__":
    main()
