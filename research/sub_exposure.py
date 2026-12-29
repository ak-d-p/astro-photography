"""Faint-star signal-to-noise against sub-exposure length, fixed phone, no tracking.

Model only, no real data. Run: python3 research/sub_exposure.py
Matched filter on a trailed Gaussian star, limited by sky, dark and read noise.
Values are relative to the best length in the same row. Same wall time in each row.
"""
from math import erf, exp, pi, sqrt

WALL = 300          # s, wall time
SIGMA = 0.9         # px, star width at 4000 px across
RATE = 0.2107       # px/s, sky drift at the celestial equator, 26 mm equivalent
DARK = 0.1          # e-/s per pixel
SUBS = [1 / 30, 0.1, 0.25, 0.5, 1, 2, 4, 8, 10, 16, 30]


def shape(t):
    """Sum of the squared star profile for a trail of RATE * t pixels."""
    s, length = SIGMA * sqrt(2), RATE * t
    along = (length * erf(length / (sqrt(2) * s))
             - s * sqrt(2 / pi) * (1 - exp(-length ** 2 / (2 * s * s)))) / length ** 2
    return along / (2 * SIGMA * sqrt(pi))


def snr(t, sky, read, gap):
    frames = WALL / (t + gap)
    return t * sqrt(frames * shape(t) / ((sky + DARK) * t + read ** 2))


if __name__ == '__main__':
    print('sky read gap |' + ''.join(f'{t:6.2f}' for t in SUBS) + '  s    peak')
    inside = 0
    for sky in (2, 20):
        for read in (1, 2, 4, 8):
            for gap in (0, 0.2, 2):
                row = [snr(t, sky, read, gap) for t in SUBS]
                print(f'{sky:3} {read:4} {gap:3} |' + ''.join(f'{v / max(row):6.2f}' for v in row)
                      + f'{SUBS[row.index(max(row))]:10.2f} s')
                inside += 4 <= SUBS[row.index(max(row))] <= 10
    print(f'Peak at 4 to 10 s in {inside} of 24 rows')
    best = max(snr(t, 2, 2, 0) for t in SUBS)
    for gap in (0, 2):
        print(f'0.5 s, sky 2, read 2, gap {gap} s: '
              f'{snr(0.5, 2, 2, gap) / best:.3f} of the best no-gap SNR')
