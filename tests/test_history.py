import json
import unittest
from scripts.sync_history import project, protect

CLOSED = dict(team='OpenAI', side='SELL', sym='TEST', when=500, end=700, entry=1.23456,
              exit=1.23567, net=-0.29, vol=4, login='omit', position_id='omit')


def sample(*rows, stamp=750):
    return project(dict(asof=stamp, deals=list(rows)), 800)


class ArchiveTests(unittest.TestCase):
    def test_closed_projection_only(self):
        data = sample(CLOSED, dict(CLOSED, end=0, net=None, exit=None))
        self.assertEqual(data['teams']['OpenAI'], [dict(side='SELL', symbol='TEST', opened=500000,
                         closed=700000, entry=1.23456, exit=1.23567, cents=-29)])
        self.assertNotIn('omit', json.dumps(data))
        self.assertEqual(data['teams']['Claude'], [])

    def test_reject_malformed(self):
        for change in [dict(sym='../TEST'), dict(team='other'), dict(when=710), dict(end=850),
                       dict(net=float('inf')), dict(net=0.001), dict(exit=None), dict(entry=0)]:
            with self.assertRaises(ValueError):
                sample(dict(CLOSED, **change))

    def test_reject_regressions_and_allow_new_fills(self):
        source = sample(CLOSED, dict(CLOSED, end=710))
        previous = protect({}, source)
        with self.assertRaises(ValueError):
            protect(previous, sample(CLOSED))
        with self.assertRaises(ValueError):
            protect(previous, sample(CLOSED, dict(CLOSED,end=710), stamp=749))
        protect(previous, sample(CLOSED, dict(CLOSED,end=710), dict(CLOSED,end=760), stamp=780))
