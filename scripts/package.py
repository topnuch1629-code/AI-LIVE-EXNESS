"""Build the private function asset. Never write a download under public/."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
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


def local_release():
    out = io.BytesIO()
    with ZipFile(out, "w") as bundle:
        for name in FILES:
            path = ROOT / ("demo-agent" if name != "LICENSE" else ".") / name
            raw = path.read_bytes()
            if name.endswith(".cmd"):
                raw = raw.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            bundle.writestr(ZipInfo(PREFIX + name), raw, compress_type=ZIP_DEFLATED)
    return out.getvalue()


def main():
    module = ROOT / "netlify/lib/kit.mjs"
    module.parent.mkdir(exist_ok=True)
    module.write_text("export default ''\n")
    context = os.environ.get("CONTEXT")
    if context == "production":
        try:
            raw = production_release(os.environ)
        except Exception:
            raise SystemExit("Production stopped. Check the protected MT5 release and branch.") from None
    elif os.environ.get("NETLIFY") == "true" and context != "dev":
        raise SystemExit("Only production builds from main are enabled.")
    elif not context and (ROOT / "demo-agent").is_dir():
        raw = local_release()
    else:
        print("Local build without the private MT5 download.")
        return
    module.write_text("export default '" + base64.b64encode(raw).decode("ascii") + "'\n")
    print("Server-only MT5 package assembled.")


if __name__ == "__main__":
    main()
