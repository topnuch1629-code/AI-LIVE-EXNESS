from pathlib import Path
from io import BytesIO
from zipfile import ZipFile,ZIP_DEFLATED,ZipInfo
from base64 import b64encode
root=Path(__file__).resolve().parents[1]
# A clean public checkout has no restricted download. Clear any stale artifact.
module=root/'netlify/lib/kit.mjs'
module.parent.mkdir(exist_ok=True)
module.write_text("export default ''\n")
if not (root/'demo-agent').is_dir():
    print("Building the website without the private MT5 download.")
    raise SystemExit(0)
out=BytesIO()
with ZipFile(out,'w') as z:
    for name in ('Start.cmd','agent.py','requirements.txt','README.md','test_agent.py','LICENSE'):
        raw=(root/('demo-agent' if name!='LICENSE' else '.')/name).read_bytes()
        if name.endswith('.cmd'):raw=raw.replace(b'\r\n',b'\n').replace(b'\n',b'\r\n')
        z.writestr(ZipInfo('Gemini-MT5-Starter/'+name),raw,compress_type=ZIP_DEFLATED)
module.write_text("export default '"+b64encode(out.getvalue()).decode()+"'\n")
