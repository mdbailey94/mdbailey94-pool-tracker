// Is an athlete getting better? Pure: no DOM.

export const STEADY = 0.01; // m: a smaller change is lost in how exactly a jump is measured

const RECENT = 12; // sessions that say how it is going now

// How far the straight line through the latest sessions' averages goes up or down. way is 0
// when that is less than measuring can tell, or than the line can be trusted to: one odd day
// makes no trend. since: the last three against the very first three, once there are sessions
// before the latest. sessions: [{ average }], oldest first. Null with fewer than two.
export function trend(sessions) {
  const v = sessions.slice(-RECENT).map((s) => s.average), n = v.length;
  if (n < 2) return null;
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length, sum = (f) => v.reduce((s, y, i) => s + f(i - (n - 1) / 2, y), 0);
  const middle = mean(v), spread = sum((x) => x * x), slope = sum((x, y) => x * (y - middle)) / spread;
  const doubt = n > 3 ? 2 * Math.sqrt(sum((x, y) => (y - middle - slope * x) ** 2) / (n - 2) / spread) : 0;
  const way = (change, least) => (Math.abs(change) < least ? 0 : Math.sign(change));
  const change = slope * (n - 1), all = sessions.map((s) => s.average), whole = mean(all.slice(-3)) - mean(all.slice(0, 3));
  return { over: n, change, way: way(change, Math.max(STEADY, doubt * (n - 1))), since: sessions.length > RECENT ? { change: whole, way: way(whole, STEADY) } : null };
}

// Each session's average evened out over the sessions around it, so that the direction
// shows among many. reach: how many on either side.
export const evened = (sessions, reach = 2) => sessions.map((_, i) => {
  const near = sessions.slice(Math.max(0, i - reach), i + reach + 1);
  return near.reduce((s, x) => s + x.average, 0) / near.length;
});
