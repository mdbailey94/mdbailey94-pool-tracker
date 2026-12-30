"""Force-plate jump trials -> 3D bodies with known flights, for mocap.mjs.

  python3 mocap.py ORGANIZED_SUBJECT_DATA out.json.gz        (needs ezc3d and numpy)

Reads the vertical-jump trials of zenodo.org/records/21840566 (CC BY 4.0): .c3d markers at 90 Hz
and .force files at 450 Hz. The data and what is made from it stay off the repository.
"""
import glob, gzip, json, os, sys
import numpy as np, ezc3d

G = 9.80665
# Landmark number -> the markers it lies between.
PAIRS = {7: ['LHeadFront', 'LHeadBack'], 8: ['RHeadFront', 'RHeadBack'], 11: ['LShoulderFront', 'LShoulderBack'], 12: ['RShoulderFront', 'RShoulderBack'],
         13: ['LElbow', 'LElbowIn'], 14: ['RElbow', 'RElbowIn'], 15: ['LWristIn', 'LWristOut'], 16: ['RWristIn', 'RWristOut'],
         23: ['WaistLFront', 'WaistLBack'], 24: ['WaistRFront', 'WaistRBack'], 25: ['LKnee', 'LKneeIn'], 26: ['RKnee', 'RKneeIn'],
         27: ['LAnkleOut'], 28: ['RAnkleOut'], 29: ['LHeel'], 30: ['RHeel'], 31: ['LToe'], 32: ['RToe']}


def body(path):
    c = ezc3d.c3d(path); labels = c['parameters']['POINT']['LABELS']['value']; pts = c['data']['points'][:3] / 1000
    best = None
    for prefix in {l.split(':')[0] for l in labels if ':' in l}:
        at = {l.split(':')[1]: i for i, l in enumerate(labels) if l.startswith(prefix + ':')}
        if not all(m in at for ms in PAIRS.values() for m in ms): continue
        P = np.full((pts.shape[2], 33, 3), np.nan)
        for k, ms in PAIRS.items():
            v = np.stack([pts[:, at[m]] for m in ms])
            gone = (np.abs(v).sum(1) == 0).any(0); m = v.mean(0); m[:, gone] = np.nan; P[:, k] = m.T
        seen = np.isfinite(P[:, list(PAIRS), 0]).all(1).mean()
        if best is None or seen > best[0]: best = (seen, P)
    return best


def force(path):
    rows = [l.split() for l in open(path, encoding='utf-8', errors='replace') if l[:1].isdigit()]
    a = np.array([[float(x) for x in r] for r in rows]); return np.abs(a[:, 3] + a[:, 13])


out = []
for f in sorted(f for f in glob.glob(os.path.join(sys.argv[1], '*', '*.c3d')) if 'vertical jump' in f.lower()):
    name = os.path.basename(f)[:-4]; fz = f[:-4] + '.force'
    if not os.path.exists(fz): print('no force', name); continue
    try: b = body(f)
    except OSError as e: print('unreadable', name, e); continue
    if b is None or b[0] < 0.95: print('markers missing', name, b and round(b[0], 2)); continue
    P = b[1]; F = force(fz)
    # A plate rarely reads zero with nobody on it: "empty" is the lowest level it settles at.
    calm = [F[k:k + 45] for k in range(0, len(F) - 45, 9)]; flat = [c.mean() for c in calm if c.std() < 4]
    empty = min(flat) if flat and min(flat) < 60 else 0; air = F < empty + 20; flights = []; i = 0
    toes = np.minimum(P[:, 31, 2] - np.nanpercentile(P[:, 31, 2], 20), P[:, 32, 2] - np.nanpercentile(P[:, 32, 2], 20))
    while i < len(air):
        if not air[i]: i += 1; continue
        j = i
        while j < len(air) and air[j]: j += 1
        if i > 0 and j < len(air) and 0.12 < (j - i) / 450 < 1: flights.append((i, j))
        i = j
    # Every time both feet rose 3 cm must match one flight on the plates, and the other way round.
    up = toes > 0.03; rises = []; i = 0
    while i < len(up):
        if not up[i]: i += 1; continue
        j = i
        while j < len(up) and up[j]: j += 1
        if j - i >= 6: rises.append((i / 90, j / 90))
        i = j
    if len(rises) != len(flights) or any(abs((r[0] + r[1]) / 2 - (f[0] + f[1]) / 900) > 0.2 for r, f in zip(rises, flights)):
        print('plates and feet disagree', name, len(flights), 'flights', len(rises), 'rises'); continue
    jumps = []
    for n, (i, j) in enumerate(flights):
        T = (j - i) / 450; jump = {'toesS': rises[n][1] - rises[n][0], 'takeoffT': i / 450, 'landingT': j / 450, 'heightM': G * T * T / 8}
        # Height from the push: only from a quiet stand before the first jump.
        lead = F[:i]
        if n == 0:
            w = 225; best = min(((lead[k:k + w].std(), k) for k in range(0, max(1, len(lead) - w - 90), 15) if lead[k:k + w].mean() > 150), default=None)
            if best and best[0] < 12:
                k = best[1]; weight = lead[k:k + w].mean(); v = np.sum(lead[k + w:] - weight) / 450 / ((weight - empty) / G)
                if v > 0: jump['pushM'] = v * v / (2 * G)
        jumps.append(jump)
    out.append({'name': name, 'fps': 90, 'jumps': jumps, 'points': [[None if not np.isfinite(p[0]) else [round(float(x), 4) for x in p] for p in fr] for fr in P]})
with gzip.open(sys.argv[2], 'wt') as g: json.dump(out, g)
print(len(out), 'trials,', sum(len(t['jumps']) for t in out), 'flights,', sum('pushM' in j for t in out for j in t['jumps']), 'with push height')
