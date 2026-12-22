import csv
import json
from pathlib import Path
import tempfile
import unittest
from scripts.sync_members import sync, CURRENT, HISTORY


class Exports(unittest.TestCase):
    def test_private_csv_consent_and_updates(self):
        key = 'member-' + 'a' * 64
        index = {'blobs': []}
        events = []
        reads = []

        def run(action, store, *args):
            self.assertEqual(store, 'arena-contacts-v1')
            if action == 'blobs:list':
                return json.dumps(index)
            self.assertEqual(args[:2], (key, '--output'))
            reads.append(key)
            Path(args[-1]).write_text(json.dumps({'events': events, 'private': 'never-export'}))

        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            def export():
                sync(folder, folder, run)
                return list(csv.reader((folder / CURRENT).read_text(encoding='utf-8-sig').splitlines()))
            self.assertEqual(len(export()), 1)
            row = dict(at=1000, email='=test@example.org', action='accepted', method='google',
                       version='1', terms=True, news=False, marketing=True)
            events.append(row)
            index['blobs'] = [dict(key=key, etag='1')]
            result = export()[1]
            self.assertEqual(result[:5], ["'=test@example.org", 'google', 'ใช่', 'ไม่', 'ใช่'])
            self.assertEqual(result[-1], '1970-01-01T00:00:01.000Z')
            export()
            export()
            self.assertEqual(len(reads), 2)
            events.append(dict(row, action='updated', at=2000, marketing=False))
            index['blobs'][0]['etag'] = '2'
            self.assertEqual(export()[1][4], 'ไม่')
            hist = (folder / HISTORY).read_text()
            self.assertEqual(len(hist.splitlines()), 3)
            for private in [key, 'never-export']:
                self.assertNotIn(private, hist)
            index['blobs'] = []
            with self.assertRaises(ValueError):
                export()
            self.assertEqual((folder / HISTORY).read_text(), hist)
