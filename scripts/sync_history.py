"""One-way, low-frequency copy of settled competition trades for AI Arena Trades.

Run separately from the broadcaster, in a private directory with Netlify CLI
already authenticated. No network request is made for unchanged input.
"""
from collections import Counter
from decimal import Decimal
from pathlib import Path
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import time

TEAMS = ('Gemini', 'Claude', 'Grok', 'OpenAI')
STORE = 'arena-trade-archive-v1'
KEY = 'closed'
LIMIT = 500


def valid_num(n, floor, ceiling):
    return type(n) in (int, float) and math.isfinite(n) and floor < n < ceiling


def project(book, now):
    stamp = book['asof']
    if type(stamp) is not int or not 0 < stamp <= now + 60:
        raise ValueError('invalid revision')
    groups = {team: [] for team in TEAMS}
    for row in book['deals']:
        if row['end'] == 0:
            continue
        team, symbol, side = row['team'], row['sym'], row['side']
        start, end = row['when'], row['end']
        if team not in TEAMS or not re.fullmatch('[A-Za-z0-9_]{1,24}', symbol) or side not in ('BUY','SELL'):
            raise ValueError('invalid market')
        if type(start) is not int or type(end) is not int or not 0 < start <= end <= min(now, stamp + 60):
            raise ValueError('invalid execution time')
        if not all(valid_num(row[k], 0, 1e9) for k in ('entry', 'exit')) or not valid_num(row['net'], -1e9, 1e9):
            raise ValueError('invalid amount')
        cents = Decimal(str(row['net'])) * 100
        if cents != int(cents):
            raise ValueError('unrecognized P&L precision')
        # Whitelist fields before crossing the machine boundary.
        groups[team].append(dict(symbol=symbol, side=side, opened=start * 1000,
                                 closed=end * 1000, entry=row['entry'], exit=row['exit'],
                                 cents=int(cents)))
    if not any(groups.values()):
        raise ValueError('empty archive')
    for trades in groups.values():
        trades.sort(key=lambda r: (r['closed'],r['opened']), reverse=True)
    return {'asOf':stamp * 1000, 'teams':{k:v[:LIMIT] for k,v in groups.items()}}


def encode(data):
    return json.dumps(data, separators=(',',':'), sort_keys=True, allow_nan=False).encode()


def fingerprint(row):
    return hashlib.sha256(encode(row)).hexdigest()


def protect(previous, archive):
    # Never replace a good archive with a truncated or older source.
    if previous.get('asOf', 0) > archive['asOf']:
        raise ValueError('stale source')
    state = {'asOf':archive['asOf'], 'teams':{}}
    for team, rows in archive['teams'].items():
        old = previous.get('teams', {}).get(team, [])
        keys = [[r['closed'],fingerprint(r)] for r in rows]
        required = Counter(k for t,k in old if len(rows) < LIMIT or t > rows[-1]['closed'])
        if required - Counter(k for t,k in keys):
            raise ValueError('missing earlier fills')
        state['teams'][team] = keys
    return state


def run(source, cli, site, folder):
    if json.loads((folder / '.netlify/state.json').read_bytes()).get('siteId') != site:
        raise ValueError('site mismatch')
    if not source.is_file() or source.stat().st_size > 64 * 1024 * 1024:
        raise ValueError('unavailable input')
    raw = source.read_bytes()  # the existing exporter atomically replaces this file
    digest = hashlib.sha256(raw).hexdigest()
    marker = folder / 'archive-state.local'
    previous = json.loads(marker.read_bytes()) if marker.exists() else {}
    if digest == previous.get('digest'):
        return
    archive = project(json.loads(raw), int(time.time()))
    state = protect(previous, archive)
    state['digest'] = digest
    env = dict(os.environ, NETLIFY_SITE_ID=site, NETLIFY_CLI_TELEMETRY_DISABLED='1',
               NETLIFY_CLI_DISABLE_UPDATE_NOTIFIER='true', CI='1')
    def invoke(args):
        subprocess.run([str(cli), *args], env=env, cwd=folder, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, check=True, timeout=210)
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        path, check = Path(tmp) / 'copy', Path(tmp) / 'check'
        path.write_bytes(encode(archive))
        invoke(['blobs:set', STORE, KEY, '--input', str(path), '--force'])
        invoke(['blobs:get', STORE, KEY, '--output', str(check)])
        if json.loads(check.read_bytes()) != archive:
            raise ValueError('readback mismatch')
        path.write_bytes(encode(state))
        path.replace(marker)


if __name__ == '__main__':
    os.umask(0o077)
    try:
        run(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3], Path.cwd())
    except Exception as exc:
        print('History sync held',type(exc).__name__,file=sys.stderr)
        sys.exit(1)
