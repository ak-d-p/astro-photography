import unittest
from score import LENGTHS, score


def fixture(n):
    return dict(planned=n, elapsed_s=n, frames=[
        dict(id=i+1, saved=True, used=True, updated=True, blocked=False,
             predicted_blur=False, blur=False, exposure_s=.95) for i in range(n)])


class Bench(unittest.TestCase):
    def test_lengths(self):
        for n in LENGTHS:
            run = fixture(n)
            m = score(run)['metrics']
            self.assertEqual(m['efficiency']['status'], 'pass')
            self.assertEqual(m['craft']['status'], 'not tested')
            run['frames'].pop()
            self.assertEqual(score(run)['metrics']['complete']['status'], 'fail')

    def test_boundaries(self):
        run = fixture(10)
        run.update(setup_s=180, pointing_deg=1, recovery_s=60,
                   craft=[True]*9+[False], noise=[[1, 4], [4, 2], [8, 2.1]])
        run['frames'][0].update(used=False, blur=True, blocked=True)
        out = score(run)
        self.assertEqual(out['first_non_improving_sample'], 8)
        for key in ('craft', 'pointing_deg', 'blur_accuracy', 'usable'):
            self.assertEqual(out['metrics'][key]['status'], 'pass')
        for key in ('setup_s', 'recovery_s', 'reasons', 'live'):
            self.assertEqual(out['metrics'][key]['status'], 'fail')

    def test_bad_evidence(self):
        run = fixture(20)
        run['elapsed_s'] = 1
        with self.assertRaises(ValueError):
            score(run)
        run['elapsed_s'] = 20
        run['frames'][1]['id'] = 1
        with self.assertRaises(ValueError):
            score(run)

    def test_skeptic(self):
        run = fixture(10)
        for row in run['frames']:
            row.update(exposure_s=.09, used=False, reason=True)
        run['elapsed_s'] = 1
        m = score(run)['metrics']
        self.assertEqual(m['efficiency']['status'], 'pass')
        self.assertEqual(m['blur_accuracy']['status'], 'not tested')
        self.assertEqual(m['reasons']['status'], 'fail')
        run['noise'] = [[1, 3]]
        with self.assertRaises(ValueError):
            score(run)
        run['frames'][0].pop('used')
        with self.assertRaises(ValueError):
            score(run)
