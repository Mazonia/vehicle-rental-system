// The same rules as the Java classes Car, Truck, Motorcycle and LoyaltyProgram.
export const EXTRAS = { cover: { label: 'Collision cover', perDay: 15 }, gps: { label: 'GPS and Wi-Fi', perDay: 5 } };

export function vehicleCost(type, rate, days) {
  if (!(days > 0)) throw new RangeError('Rental days must be positive');
  if (type === 'Car') return days > 7 ? rate * days * 0.9 : rate * days;
  if (type === 'Truck') return rate * days + 50;
  return rate * days;
}
export const pointsFor = (days) => days * 10;
export const tierOf = (points) => (points >= 1000 ? 'Gold' : points >= 500 ? 'Silver' : 'Bronze');
export const tierDiscount = (tier) => ({ Gold: 0.15, Silver: 0.1 })[tier] || 0;

export function quote({ type, rate, days, extras = [], points = 0 }) {
  const base = rate * days, vehicle = vehicleCost(type, rate, days), tier = tierOf(points);
  const off = vehicle * tierDiscount(tier);
  const add = extras.filter((k) => Object.hasOwn(EXTRAS, k)).map((k) => ({ key: k, label: EXTRAS[k].label, amount: EXTRAS[k].perDay * days }));
  const lines = [{ label: `${days} ${days === 1 ? 'day' : 'days'} at ${money(rate)}`, amount: base }];
  if (type === 'Car' && days > 7) lines.push({ label: 'More than 7 days, 10% off', amount: vehicle - base });
  if (type === 'Truck') lines.push({ label: 'Truck charge, once', amount: 50 });
  if (off) lines.push({ label: `${tier} member, ${tierDiscount(tier) * 100}% off`, amount: -off });
  for (const a of add) lines.push({ label: a.label, amount: a.amount });
  return { days, tier, lines, points: pointsFor(days), total: Math.round((vehicle - off + add.reduce((s, a) => s + a.amount, 0)) * 100) / 100 };
}
export function money(n) {
  const v = Math.abs(n), s = v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
  return `${n < 0 ? '−' : ''}$${s}`;
}
