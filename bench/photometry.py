"""Paired, sky-limited photometry on already registered, linear grayscale images."""
import argparse
import csv
import json
from collections import Counter
from pathlib import Path
from statistics import median

import numpy as np

RADIUS = 4
Y, X = np.mgrid[-RADIUS:RADIUS+1, -RADIUS:RADIUS+1]
Y, X = Y[X*X + Y*Y <= RADIUS**2], X[X*X + Y*Y <= RADIUS**2]
BY, BX = np.mgrid[-40:41:10, -40:41:10]
OFFSETS = np.column_stack((BX.ravel(), BY.ravel()))


def region(x, y, width, height):
    # Normalized distance in each axis, so corners are sampled on wide frames too.
    a = abs(2*x/(width-1)-1)
    b = abs(2*y/(height-1)-1)
    if max(a, b) <= 0.4:
        return "centre"
    if min(a, b) >= 0.6:
        return ("top" if y < height/2 else "bottom") + ("-left" if x < width/2 else "-right")
    return "field"


def sample(image, x, y, blanks, saturation):
    values = image[y+Y, x+X].astype(float)
    if np.max(values) >= saturation:
        return {"excluded": "saturated"}
    sky = image[blanks[:, 1, None]+Y, blanks[:, 0, None]+X].astype(float)
    if np.max(sky) >= saturation:
        return {"excluded": "saturated sky sample"}
    sums = sky.sum(axis=1)
    noise = float(np.std(sums, ddof=1))
    if noise <= 0:
        return {"excluded": "no measurable sky variation"}
    weights = values - np.median(sums)/values.size
    flux = float(weights.sum())
    result = {"sky_snr": flux/noise, "flux": flux, "blank_sigma": noise, "ellipticity": None}
    if result["sky_snr"] >= 10:
        # Signed moments avoid turning positive noise excursions into extra star light.
        coords = np.column_stack((X, Y))
        centered = coords - (weights @ coords)/flux
        covariance = (centered.T * weights) @ centered / flux
        minor, major = np.linalg.eigvalsh(covariance)
        if minor > 0:
            result["ellipticity"] = float(1 - np.sqrt(minor/major))
    return result


def candidates(image, positions):
    """Audit peaks independently of the photometry list. No source classification."""
    height, width = image.shape
    unused = set(range(len(positions)))
    unmatched, skipped = [], []
    matched = 0
    for y0 in range(1, height-1, 96):
        for x0 in range(1, width-1, 96):
            y1, x1 = min(y0+96, height-1), min(x0+96, width-1)
            patch = image[y0:y1, x0:x1].astype(float)
            bg = np.median(patch)
            sigma = 1.4826 * np.median(abs(patch-bg))
            if sigma == 0 or patch.size < 64:
                skipped.append([x0, y0, x1, y1])
                continue
            peaks = patch > bg + 5*sigma
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    if dx or dy:
                        adjacent = image[y0+dy:y1+dy, x0+dx:x1+dx]
                        # Break ties on plateaus in raster order.
                        peaks &= patch > adjacent if (dy, dx) < (0, 0) else patch >= adjacent
            for py, px in np.argwhere(peaks):
                x, y = int(x0+px), int(y0+py)
                d2 = ((positions - (x, y))**2).sum(axis=1)
                index = int(np.argmin(d2))
                if d2[index] <= 4 and index in unused:
                    unused.remove(index)
                    matched += 1
                else:
                    unmatched.append([x, y])
    return {"matched_peaks": matched, "unmatched_xy": unmatched,
            "unscored_rectangles": skipped, "catalogue_without_peak": len(unused)}


def summarize(rows):
    ratios, ours, rival = [], [], []
    for row in rows:
        a, b = row["ours"], row["rival"]
        if "excluded" in a or "excluded" in b:
            continue
        if b["sky_snr"] > 0:
            ratios.append(a["sky_snr"]/b["sky_snr"])
        if a["ellipticity"] is not None and b["ellipticity"] is not None:
            ours.append(a["ellipticity"])
            rival.append(b["ellipticity"])
    return {
        "catalogue_entries": len(rows),
        "paired_ratios": len(ratios),
        "median_sky_snr_ratio": median(ratios) if ratios else None,
        "paired_shapes": len(ours),
        "median_ellipticity_ours": median(ours) if ours else None,
        "median_ellipticity_rival": median(rival) if rival else None,
    }


def compare(ours, rival, positions, saturation):
    positions = np.asarray(positions, dtype=float)
    if ours.ndim != 2 or ours.shape != rival.shape or min(ours.shape) < 64:
        raise ValueError("need equal grayscale images at least 64 pixels per side")
    height, width = ours.shape
    if not np.isfinite(saturation) or saturation <= 0:
        raise ValueError("set a positive, finite clipping level")
    for image in (ours, rival):
        if image.dtype.kind not in "iuf" or not np.isfinite(image).all():
            raise ValueError("expected finite real pixels")
    if (positions.ndim != 2 or positions.shape[1] != 2 or not len(positions)
            or not np.isfinite(positions).all() or (positions < 0).any()
            or (positions > [width-1, height-1]).any()):
        raise ValueError("need in-frame catalogue x,y coordinates")
    rows = []
    for pos in positions:
        x, y = np.rint(pos).astype(int)
        row = {"xy": pos.tolist(), "region": region(*pos, width, height)}
        rows.append(row)
        nearby = positions[(abs(positions - pos) <= 51).all(axis=1)]
        blanks = OFFSETS + (x, y)
        blanks = blanks[((blanks >= RADIUS) & (blanks < [width-RADIUS, height-RADIUS])).all(axis=1)]
        blanks = blanks[(((blanks[:, None, :] - nearby)**2).sum(axis=2) > 81).all(axis=1)]
        reason = None
        if min(x, y, width-1-x, height-1-y) < RADIUS:
            reason = "edge"
        elif (((nearby - pos)**2).sum(axis=1) <= 81).sum() > 1:
            reason = "crowded"
        elif len(blanks) < 16:
            reason = "insufficient sky"
        row["blank_count"] = len(blanks)
        for name, image in (("ours", ours), ("rival", rival)):
            row[name] = {"excluded": reason} if reason else sample(image, x, y, blanks, saturation)
    regions = ["centre", "field", "top-left", "top-right", "bottom-left", "bottom-right"]
    return {
        "all": summarize(rows),
        "regions": {key: summarize([r for r in rows if r["region"] == key]) for key in regions},
        "exclusions": {name: dict(Counter(r[name]["excluded"] for r in rows if "excluded" in r[name]))
                       for name in ("ours", "rival")},
        "audit": {"ours": candidates(ours, positions), "rival": candidates(rival, positions)},
        "stars": rows,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ours", type=Path)
    parser.add_argument("rival", type=Path)
    parser.add_argument("catalogue", type=Path, help="CSV with x,y pixel columns")
    parser.add_argument("--saturation", type=float, required=True)
    args = parser.parse_args()
    with args.catalogue.open(newline="") as stream:
        xy = [(float(r["x"]), float(r["y"])) for r in csv.DictReader(stream)]
    result = compare(np.load(args.ours, allow_pickle=False), np.load(args.rival, allow_pickle=False),
                     xy, args.saturation)
    print(json.dumps(result, allow_nan=False, indent=2))


if __name__ == "__main__":
    main()
