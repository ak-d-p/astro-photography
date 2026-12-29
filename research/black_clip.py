"""Share of faint starlight that survives when 8-bit sRGB shadows are crushed.

Model only: the strength of the crush is an assumption, not a phone measurement.
Run: python3 research/black_clip.py
For each case it integrates over Gaussian frame noise. This gives the average of
many stacked photos, so more photos do not change it.
"""
from math import erf, sqrt

TIME = 4            # s per photo
READ = 2            # e-
DARK = 0.1          # e-/s per pixel
STAR = 0.5          # e- added per photo in the pixel, far below the noise


def encode(v):
    v = min(max(v, 0), 1)
    return 255 * (12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055)


def decode(code):
    v = code / 255
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def kept(sky, white, crush):
    """Change of the mean stored light, divided by the light the star added."""
    base = (sky + DARK) * TIME
    sigma = sqrt(base + READ ** 2)

    def mean(level):
        total, step, z = 0, 0.005, -6
        while z < 6:
            weight = (erf((z + step) / sqrt(2)) - erf(z / sqrt(2))) / 2
            code = encode((level + sigma * (z + step / 2)) / white)
            code = int(max(code - crush, 0) * 255 / (255 - crush) + 0.5)
            total += weight * decode(code) * white
            z += step
        return total
    return (mean(base + STAR) - mean(base)) / STAR


if __name__ == '__main__':
    crushes = (0, 4, 8, 10)
    print('sky white |' + ''.join(f'  -{c:2} codes' for c in crushes))
    for sky in (2, 20):
        for white in (6000, 1500):
            print(f'{sky:3} {white:5} |' + ''.join(f'{100 * kept(sky, white, c):9.0f}%' for c in crushes))
