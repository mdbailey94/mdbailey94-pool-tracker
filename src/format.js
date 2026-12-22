// How numbers and dates read on screen. Pure: no DOM.

export const inUnit = (m, unit) => (unit === 'in' ? m * 39.3701 : m * 100);
export const height = (m, unit) => (Number.isFinite(m) ? inUnit(m, unit).toFixed(1) : '–');
export const signed = (m, unit) => (Math.abs(m) < 5e-4 ? 'None' : `${m > 0 ? '+' : '−'}${height(Math.abs(m), unit)} ${unit}`);
export const jumps = (n) => `${n} jump${n === 1 ? '' : 's'}`;
export const day = (iso) => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: new Date(iso).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
export const time = (iso) => new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
