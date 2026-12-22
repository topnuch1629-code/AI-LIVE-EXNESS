"""Read-only Netlify export. Run outside the web checkout with a private Drive folder."""
import csv
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from datetime import datetime, timezone

STORE = 'arena-contacts-v1'
CURRENT = 'members.csv'
HISTORY = 'consent-history.csv'


def utc(at):
    return datetime.fromtimestamp(at / 1000, timezone.utc).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def csv_bytes(rows):
    out = io.StringIO(newline='')
    writer = csv.writer(out, quoting=csv.QUOTE_ALL)
    for row in rows:
        writer.writerow(["'" + v if v.lstrip().startswith(('=', '+', '-', '@')) else v for v in row])
    return out.getvalue().encode('utf-8-sig')


def tables(cache):
    records = []
    for info in cache.values():
        events = info['events']
        if not events:
            raise ValueError()
        for event in events:
            if not re.fullmatch(r'[^@\s\x00-\x1f]+@[^@\s\x00-\x1f]+', event['email']):
                raise ValueError()
            if event['action'] not in ('accepted', 'updated', 'address_changed') or event['method'] not in ('google', 'email'):
                raise ValueError()
            if not all(type(event[k]) is bool for k in ('terms', 'news', 'marketing')):
                raise ValueError()
            records.append(event)
    records.sort(key=lambda v: v['at'])
    headings = ['อีเมล', 'วิธีสมัคร', 'ยอมรับเงื่อนไข', 'รับข่าวสาร', 'รับการตลาด', 'เวอร์ชันเงื่อนไข', 'แก้ไขล่าสุด UTC']
    history = [headings + ['เหตุการณ์']]
    latest, accepted = {}, {}
    for event in records:
        email = event['email']
        date = utc(event['at'])
        if event['action'] == 'accepted':
            accepted[email] = date
        flags = ['ใช่' if event['terms'] and event[k] else 'ไม่' for k in ('terms', 'news', 'marketing')]
        row = [email, event['method']] + flags + [event['version'], date]
        history.append(row + [event['action']])
        latest[email] = row + [accepted.get(email, '')]
    return {CURRENT: csv_bytes([headings + ['วันที่ยอมรับ UTC']] + list(latest.values())),
            HISTORY: csv_bytes(history)}


def replace_if_changed(path, data):
    if path.is_symlink():
        raise ValueError()
    if path.exists() and path.read_bytes() == data:
        return
    # Write beside the destination so failed writes leave the previous CSV intact.
    with tempfile.NamedTemporaryFile(dir=path.parent, prefix='.sync-', delete=False) as tmp:
        try:
            tmp.write(data)
            tmp.close()
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def sync(folder, base, run):
    cache = base / 'members-cache.local'
    previous = json.loads(cache.read_bytes()) if cache.exists() else {}
    index = json.loads(run('blobs:list', STORE, '--json'))
    if index.get('directories') or index.get('next_cursor'):
        raise ValueError()
    updated = {}
    for blob in index['blobs']:
        key, etag = blob['key'], blob['etag']
        if not re.fullmatch('member-[0-9a-f]{64}', key) or not etag or key in updated:
            raise ValueError()
        prior = previous.get(key, {})
        # Recheck changed objects on the next run in case the index led the read.
        if prior.get('etag') == etag and prior.get('confirmed'):
            updated[key] = previous[key]
        else:
            with tempfile.TemporaryDirectory(dir=base) as tmp:
                dest = Path(tmp) / 'record'
                run('blobs:get', STORE, key, '--output', str(dest))
                events = json.loads(dest.read_bytes())['events']
                old_events = prior.get('events', [])
                if events[:len(old_events)] != old_events:
                    raise ValueError()
                updated[key] = dict(etag=etag, events=events,
                                    confirmed=prior.get('etag') == etag and events == old_events)
    if previous.keys() - updated.keys():
        # Don't erase a contact on an incomplete listing. Reconcile deletions manually.
        raise ValueError()
    files = tables(updated)
    for name, data in files.items():
        replace_if_changed(folder / name, data)
    replace_if_changed(cache, json.dumps(updated).encode())


def drive_folder(path, folder_id):
    directory = Path(path)
    if directory.is_symlink():
        raise ValueError()
    directory.stat()
    attr = subprocess.run(['/usr/bin/xattr', '-p', 'com.google.drivefs.item-id#S', str(directory)],
                          capture_output=True, text=True, timeout=15, check=True)
    if attr.stdout.strip() != folder_id:
        raise RuntimeError()
    return directory


def main(cli, site_id, folder_id, path):
    os.umask(0o077)
    base = Path.cwd()
    if base.stat().st_mode & 0o077 or json.loads((base / '.netlify/state.json').read_bytes())['siteId'] != site_id:
        raise ValueError()
    def run(*args):
        return subprocess.run([cli, *args], capture_output=True, timeout=210, check=True,
                              env=dict(os.environ, NETLIFY_SITE_ID=site_id, NETLIFY_CLI_TELEMETRY_DISABLED='1',
                                       NETLIFY_CLI_DISABLE_UPDATE_NOTIFIER='true', CI='1')).stdout
    sync(drive_folder(path, folder_id), base, run)


if __name__ == '__main__':
    try:
        main(*sys.argv[1:])
    except Exception as exc:
        print(utc(datetime.now().timestamp() * 1000), type(exc).__name__, file=sys.stderr)
        sys.exit(1)
