// How numbers and dates read on screen. Pure: no DOM.

export const inUnit = (m, unit) => (unit === 'in' ? m * 39.3701 : m * 100);
export const height = (m, unit) => (Number.isFinite(m) ? inUnit(m, unit).toFixed(1) : '–');
export const signed = (m, unit) => (Math.abs(m) < 5e-4 ? 'None' : `${m > 0 ? '+' : '−'}${height(Math.abs(m), unit)} ${unit}`);
export const jumps = (n) => `${n} jump${n === 1 ? '' : 's'}`;

// Made once: a long history would otherwise spend most of its time making these.
const as = (options) => { const f = new Intl.DateTimeFormat(undefined, options); return (date) => f.format(date); };
const inDay = { weekday: 'short', day: 'numeric', month: 'short' };
const thisYear = as(inDay), otherYear = as({ ...inDay, year: 'numeric' }), clock = as({ hour: 'numeric', minute: '2-digit' }), monthYear = as({ month: 'long', year: 'numeric' });
export const day = (iso) => { const d = new Date(iso); return d.getFullYear() === new Date().getFullYear() ? thisYear(d) : otherYear(d); };
export const time = (iso) => clock(new Date(iso));
export const month = (iso) => monthYear(new Date(iso));
