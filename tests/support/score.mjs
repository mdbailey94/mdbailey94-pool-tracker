// Compares the jumps the app reported with what really happened.

const WINDOW = 0.35; // s; a report this close to a real takeoff is the same jump

// jumps: [{ athlete, takeoffT, heightM, flags }]; truth: [{ athlete, takeoffT, heightM }].
// ignoreBelow: real hops lower than this are neither required nor counted as false.
export function score(jumps, truth, { ignoreBelow = 0.1 } = {}) {
  const left = jumps.map((j) => ({ ...j })), rows = [];
  const take = (real, sameAthlete) => {
    let k = -1;
    left.forEach((j, i) => {
      const dt = Math.abs(j.takeoffT - real.takeoffT);
      if ((j.athlete === real.athlete) === sameAthlete && dt < WINDOW && (k < 0 || dt < Math.abs(left[k].takeoffT - real.takeoffT))) k = i;
    });
    return k < 0 ? null : left.splice(k, 1)[0];
  };
  const open = [];
  for (const real of truth) { const j = take(real, true); if (j) rows.push({ real, jump: j, right: true }); else open.push(real); }
  for (const real of open) { const j = take(real, false); rows.push({ real, jump: j, right: false }); }
  const wanted = rows.filter((r) => r.real.heightM >= ignoreBelow);
  const unsure = (j) => (j.flags || []).some((f) => (f.code || f) === 'identity');
  return {
    jumps: wanted.length,
    detected: wanted.filter((r) => r.jump).length,
    missed: wanted.filter((r) => !r.jump).map((r) => r.real),
    falseJumps: left,
    wrongAthlete: wanted.filter((r) => r.jump && !r.right).length,
    wrongAthleteSilent: wanted.filter((r) => r.jump && !r.right && !unsure(r.jump)).length,
    flaggedIdentity: wanted.filter((r) => r.jump && unsure(r.jump)).length,
    errors: wanted.filter((r) => r.jump).map((r) => (r.jump.heightM - r.real.heightM) * 100), // cm
    rows: wanted,
  };
}

export function merge(scores) {
  const sum = (k) => scores.reduce((n, s) => n + s[k], 0);
  return {
    jumps: sum('jumps'), detected: sum('detected'), wrongAthlete: sum('wrongAthlete'), wrongAthleteSilent: sum('wrongAthleteSilent'), flaggedIdentity: sum('flaggedIdentity'),
    missed: scores.flatMap((s) => s.missed), falseJumps: scores.flatMap((s) => s.falseJumps), errors: scores.flatMap((s) => s.errors), rows: scores.flatMap((s) => s.rows),
  };
}

export function errorStats(errors) {
  if (!errors.length) return null;
  const abs = errors.map(Math.abs).sort((a, b) => a - b), n = errors.length, mean = errors.reduce((a, b) => a + b, 0) / n;
  return {
    n, mean, meanAbs: abs.reduce((a, b) => a + b, 0) / n, p95: abs[Math.min(n - 1, Math.floor(0.95 * n))], max: abs[n - 1],
    sd: Math.sqrt(errors.reduce((a, e) => a + (e - mean) ** 2, 0) / Math.max(1, n - 1)), within3: abs.filter((e) => e <= 3).length / n,
  };
}
