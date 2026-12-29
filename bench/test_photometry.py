"""Synthetic fixtures exercise calculations only, never campaign results."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

import numpy as np

if __package__:
    from .photometry import compare
else:
    from photometry import compare


POS = [(96, 96), (22, 22), (167, 22), (22, 167), (167, 167)]


def synthetic(sigma=2, width=1.1):
    y, x = np.mgrid[:194, :194]
    data = 100 + np.random.default_rng(13).normal(0, sigma, x.shape)
    for cx, cy in POS:
        data += 500*np.exp(-0.5*(((x-cx)/width)**2 + ((y-cy)/1.1)**2))
    return data


class PhotometryTest(unittest.TestCase):
    def test_factor_two_noise_and_shape(self):
        data = synthetic()
        report = compare(data, synthetic(4), POS, 1024)
        self.assertAlmostEqual(report["all"]["median_sky_snr_ratio"], 2, delta=0.03)
        self.assertEqual(report["all"]["paired_shapes"], 5)
        report = compare(data, synthetic(width=1.7), POS, 1024)
        for region, summary in report["regions"].items():
            if region != "field":
                self.assertEqual(summary["paired_shapes"], 1)
                self.assertLess(summary["median_ellipticity_ours"], 0.06)
                self.assertGreater(summary["median_ellipticity_rival"], 0.20)

    def test_uncatalogued_and_missing(self):
        a, b = synthetic(), synthetic()
        a[68, 51] = 370
        a[88:105, 88:105] = 100
        report = compare(a, b, POS, 1024)
        self.assertIn([51, 68], report["audit"]["ours"]["unmatched_xy"])
        self.assertEqual(report["audit"]["ours"]["catalogue_without_peak"], 1)
        self.assertLess(report["stars"][0]["ours"]["sky_snr"], 5)

    def test_exclusions(self):
        a, b = synthetic(), synthetic()
        a[22, 22] = 1024
        report = compare(a, b, POS + [(2, 88), (95, 96)], 1024)
        self.assertEqual(report["exclusions"]["ours"], {"saturated": 1, "crowded": 2, "edge": 1})
        self.assertEqual(report["all"]["paired_ratios"], 3)
        report = compare(np.zeros_like(a), b, POS, 1024)
        self.assertEqual(report["all"]["paired_ratios"], 0)
        self.assertIsNone(report["all"]["median_sky_snr_ratio"])
        self.assertTrue(report["audit"]["ours"]["unscored_rectangles"])

    def test_invalid(self):
        a = synthetic()
        for b, xy in ((a[:-1], POS), (a, []), (a, [(-1, 2)]), (a*np.nan, POS)):
            with self.assertRaises(ValueError):
                compare(a, b, xy, 1024)

    def test_cli(self):
        with tempfile.TemporaryDirectory() as tmp:
            image = Path(tmp)/"image.npy"
            cat = Path(tmp)/"stars.csv"
            np.save(image, synthetic())
            cat.write_text("x,y\n96,96\n")
            result = subprocess.check_output([sys.executable, Path(__file__).with_name("photometry.py"),
                                              image, image, cat, "--saturation", "1024"])
            self.assertEqual(json.loads(result)["all"]["median_sky_snr_ratio"], 1.0)


if __name__ == "__main__":
    unittest.main()
