"""Score one independently annotated field run. No evidence is not a pass."""
import json
import math
import sys

LENGTHS = (10, 20, 75, 250)


def number(x):
    return type(x) in (float, int) and math.isfinite(x) and x >= 0


def score(run):
    n = run['planned']
    if type(n) is not int or n not in LENGTHS:
        raise ValueError('Bad plan length')
    rows = run['frames']
    if not isinstance(rows, list) or len(rows) > n:
        raise ValueError('Expected one row per attempt in plan order')
    results = {}

    def metric(name, value, test):
        status = 'not tested' if value is None else 'pass' if test(value) else 'fail'
        results[name] = dict(value=value, status=status)

    def field(name, test):
        value = run.get(name)
        if value is not None and not number(value):
            raise ValueError(name)
        metric(name, value, test)

    def flags(*keys):
        return all(type(row.get(k)) is bool for row in rows for k in keys)

    field('pointing_deg', lambda v: v <= 1)
    field('setup_s', lambda v: v < 180)
    field('required_touches', lambda v: v == 0)
    field('recovery_s', lambda v: v < 60)
    if type(run.get('cross_slip_stack')) is bool:
        metric('cross_slip_stack', run['cross_slip_stack'], bool)
    else:
        metric('cross_slip_stack', None, bool)

    ids = [row.get('id') for row in rows]
    if any(type(i) is not int or i != pos for pos, i in enumerate(ids, 1)):
        raise ValueError('Missing or duplicate attempt ID')
    metric('complete', len(rows) == n and all(r.get('saved') is True for r in rows)
           if flags('saved') else None, bool)
    usable = None
    if len(rows) == n and flags('used','saved'):
        usable = sum(r['saved'] and r['used'] for r in rows) / n
    metric('usable', usable, lambda v: v >= .85)
    metric('reasons', all(r['used'] or (isinstance(r.get('reason'), str) and r['reason'].strip() != '') for r in rows)
           if len(rows) == n and flags('used') else None, bool)
    metric('live', all(r['updated'] and not r['blocked'] for r in rows)
           if len(rows) == n and flags('updated', 'blocked') else None, bool)
    recall = {}
    if len(rows) == n and flags('predicted_blur','blur'):
        for label, category in [(True, 'blurred'), (False, 'sharp')]:
            group = [r for r in rows if r['blur'] == label]
            if group:
                recall[category] = sum(r['predicted_blur'] == label for r in group) / len(group)
    metric('blur_accuracy', sum(r['predicted_blur'] == r['blur'] for r in rows) / n
           if len(recall) == 2 else None, lambda v: v >= .9)
    elapsed = run.get('elapsed_s')
    efficiency = None
    if number(elapsed) and elapsed and len(rows) == n and all(number(r.get('exposure_s')) for r in rows):
        efficiency = math.fsum(r['exposure_s'] for r in rows) / elapsed
        if efficiency > 1 and not math.isclose(efficiency, 1, rel_tol=1e-12):
            raise ValueError('Integration exceeds elapsed time')
    metric('efficiency', efficiency, lambda v: v >= .9 or math.isclose(v, .9, rel_tol=1e-12))
    if n == 250:
        metric('endurance', len(rows) == n and run['one_charge_no_shutdown']
               if type(run.get('one_charge_no_shutdown')) is bool else None, bool)
    for name in ('craft', 'dark', 'flat'):
        trials = run.get(name, [])
        if not isinstance(trials, list) or any(type(t) is not bool for t in trials):
            raise ValueError(name)
        metric(name, sum(trials)/len(trials) if len(trials) >= 10 else None, lambda v: v >= .9)
    noise = run.get('noise', [])
    max_used = sum(r['used'] is True for r in rows) if flags('used') else len(rows)
    prev = 0
    gain = []
    for count, sigma in noise:
        if (type(count) is not int or not prev < count <= max_used
                or (not prev and count != 1) or not number(sigma) or not sigma):
            raise ValueError('Expected increasing counts from one and positive noise')
        gain.append(dict(n=count, measured=noise[0][1]/sigma, ideal=math.sqrt(count)))
        prev = count
    return dict(planned=n, recall=recall, metrics=results, gain=gain,
                first_non_improving_sample=next((b['n'] for a,b in zip(gain,gain[1:])
                                                 if b['measured'] <= a['measured']), None))


if __name__ == '__main__':
    with open(sys.argv[1]) as f:
        print(json.dumps(score(json.load(f)), indent=2, allow_nan=False))
