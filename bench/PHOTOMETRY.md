# Paired image measurements

**Lab instrument, pending independent replication.** No real phone or rival results yet.
Requires Python 3.10+ and NumPy (tested on 3.12 and 2.3.5). From the project root run

```sh
python3 -B -m unittest discover -s bench -p 'test_photometry.py' -v
python3 bench/photometry.py ours.npy rival.npy catalogue.csv --saturation 1.0 > comparison.json
```

## Field procedure

1. Select the phone, lens, target, app versions, improvised support, wall-clock budget, rival settings and analysis before shooting. Alternate ABBA on the same sky in one short block. Record cloud, moon, ambient light and temperature changes. Repeat each rival in independent blocks. Preserve failures and originals locally. Never commit location, private images or EXIF.
2. Export two **linear**, single-channel NumPy arrays on a common intensity scale with a common clipping level. Use the same raw conversion and channel. Independently plate solve each image, match scale, register and crop to the same valid rectangle. Use the same resampling for both. Inspect residuals across the frame, including corners. Record the transforms, clipping level, pixel scale, residuals and any masked data. A tone-mapped JPEG, unknown clipping or poor registration makes this comparison inconclusive. Report such rivals separately.
3. Project an external catalogue (record version, magnitude cut, passband, proper motion epoch and solver) into that frame. CSV header `x,y` in zero-based pixels, top-left pixel centre at (0,0), x right, y down. Keep a row ID lookup externally. Include a complete field down to the chosen limit. Preselect a reproducible faint subset by catalogue magnitude for analysis of the per-star records. Never select stars by success of either algorithm.
4. Run the CLI for each pair. Retain the full JSON including losses, exclusions, failed detections and unscored regions. Have a second researcher repeat with original data, independently generated coordinates and a new observing block. Compare against the strongest rival in each metric and report variation across nights. No single run certifies any goal.

## Interpretation

- At each rounded catalogue position, use a fixed 4 px radius disk. Measure a local sky distribution of non-overlapping disks at 10 px intervals up to ±40 px on each axis, excluding centres within 9 px of any catalogue entry. Subtract their median sum. Divide by their sample standard deviation. This **background-limited SNR proxy** includes spatial sky variation and correlated pixel noise. It omits source shot noise and uncertainty in background estimation. Blank samples can contain unlisted objects. Cross-check with independent repeat exposures before making an SNR claim.
- The aggregate is the median of per-star ratios with positive rival SNR and valid photometry for both. A negative numerator counts. Near-zero denominators destabilize ratios and conditioning on positive rivals can bias the summary. Check signed flux and missing counts for both, including stars lost to saturation, crowding or edges. A ratio of 1.2 alone does not establish the 20% goal.
- Shape is 1 minus the minor-to-major axis ratio using eigenvalues of sky-subtracted, flux-weighted second moments. Lower is rounder. Report only positive definite moments at SNR ≥10 for both. The centre spans the middle 40% on each axis. Each corner is an outer 20% × 20% rectangle. The rest is field. Empty bins mean untested. Apertures truncate broad stars and trails. Compare matched scales, verify curves of growth and inspect trails separately.
- The independent candidate scan flags 8-neighbour peaks above tile median + 5 × 1.4826 MAD in 96 px tiles, with a 2 px nearest catalogue match and one peak per entry in scan order. Review every unmatched position against individual frames and a deeper catalogue. These may be artifacts, transients, noise or catalogue gaps. Matches can be coincidental. Inspect missed entries, the excluded one-pixel border and reported unscored rectangles too. This audit does **not** verify every faint star, detect all extended detail, or rule out fabrication.

## Lab round 1

Synthetic fixtures test known noise scaling, elongation in all four corners and the centre, unmatched peaks, absent stars, exclusions, invalid inputs and CLI reproducibility. A uniform image has no measurable scatter, so no gain can be estimated. The next test needs independent real paired linear images with raw frames and catalogue data. Hold all product conclusions pending repetition and skeptical review.
