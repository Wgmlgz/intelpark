import os
import tempfile
from fcntl import LOCK_EX, flock
from pathlib import Path

from dotenv import dotenv_values
from dotenv.parser import parse_stream


CREDENTIAL_KEYS = {"INTELPARK_PHONE", "INTELPARK_HASH"}


def read_settings(path):
    if path.is_file():
        return dotenv_values(path, interpolate=False)
    return {}


def quote(value):
    return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'"


def save_credentials(path, phone=None, auth_hash=None, *, replace=True):
    path = path.resolve()
    directory = os.open(path.parent, os.O_RDONLY)
    temporary = None
    try:
        flock(directory, LOCK_EX)
        entries = []
        if path.is_file():
            with path.open(encoding="utf-8", newline="") as current:
                entries = list(parse_stream(current))
        if not replace and any(entry.key in CREDENTIAL_KEYS and entry.value for entry in entries):
            raise FileExistsError("An Intelpark login is already saved in .env")
        retained = "".join(entry.original.string for entry in entries if entry.key not in CREDENTIAL_KEYS)
        if phone:
            if not (isinstance(phone, str) and phone.isascii() and phone.isdecimal()
                    and isinstance(auth_hash, str) and auth_hash and all(33 <= ord(c) <= 126 for c in auth_hash)):
                raise ValueError("Invalid Intelpark credentials")
            if retained and not retained.endswith("\n"):
                retained += "\n"
            retained += f"INTELPARK_PHONE={quote(phone)}\nINTELPARK_HASH={quote(auth_hash)}\n"
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(retained)
            handle.flush()
            os.fsync(handle.fileno())
        temporary.replace(path)
        temporary = None
    finally:
        try:
            if temporary is not None:
                temporary.unlink(missing_ok=True)
        finally:
            os.close(directory)
