"""Validation only for historical private starter archives. Never builds or publishes an archive."""
import base64
import hashlib
import io
import json
from zipfile import ZipFile

FILES = ("Start.cmd", "agent.py", "requirements.txt", "README.md", "test_agent.py", "LICENSE")
PREFIX = "Gemini-MT5-Starter/"
RELEASE_SHA = "8d0795b6de76100b9af7e329d48431d330f45f78607e6401353f4d2c793eb5a1"


def production_release(env, digest=RELEASE_SHA):
    if env.get("BRANCH") != "main":
        raise ValueError("Unexpected production branch")
    chunks = []
    for n in range(1, 4):
        item = json.loads(env[f"ARENA_PRIVATE_RELEASE_{n}"])
        if item["part"] != n or item["sha256"] != digest:
            raise ValueError("Inconsistent package parts")
        chunks.append(item["zip"])
    raw = base64.b64decode("".join(chunks), validate=True)
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("Unexpected kit digest")
    with ZipFile(io.BytesIO(raw)) as bundle:
        names = sorted(PREFIX + name for name in FILES)
        if sorted(bundle.namelist()) != names or bundle.testzip() is not None:
            raise ValueError("Incomplete starter")
    return raw
