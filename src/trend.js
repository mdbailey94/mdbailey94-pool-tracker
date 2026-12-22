// Is an athlete getting better? Pure: no DOM.

export const STEADY = 0.01; // m: a smaller change is lost in how exactly a jump is measured

// The average of the latest sessions against as many just before them: three of each when
// there are enough. since: the same against the very first ones, once that is another
// question. sessions: [{ average }], oldest first. Null with fewer than two.
export function trend(sessions) {
  const n = sessions.length;
  if (n < 2) return null;
  const k = Math.min(3, n >> 1), mean = (a) => a.reduce((s, x) => s + x.average, 0) / a.length;
  const against = (before) => {
    const change = mean(sessions.slice(-k)) - mean(before);
    return { change, way: Math.abs(change) < STEADY ? 0 : Math.sign(change) };
  };
  return { over: k, ...against(sessions.slice(-2 * k, -k)), since: n >= 9 ? against(sessions.slice(0, k)) : null };
}

// Each session's average evened out over the sessions around it, so that the direction
// shows among many. reach: how many on either side.
export const evened = (sessions, reach = 2) => sessions.map((_, i) => {
  const near = sessions.slice(Math.max(0, i - reach), i + reach + 1);
  return near.reduce((s, x) => s + x.average, 0) / near.length;
});
