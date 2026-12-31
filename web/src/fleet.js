// Lengths are the true lengths the models are scaled to.
export const FLEET = [
  { id: 'C001', key: 'civic', type: 'Car', name: 'Honda Civic', year: 1998, rate: 45, seats: 4, gearbox: 'Manual', fuel: 'Petrol', carry: '2 small cases', length: 4.18, height: 1.36, wide: 1.72 },
  { id: 'C002', key: 'volvo', type: 'Car', name: 'Volvo S90', year: 2021, rate: 125, seats: 5, gearbox: 'Automatic', fuel: 'Plug-in hybrid', carry: '3 large cases', length: 4.96, height: 1.45, wide: 1.88 },
  { id: 'C003', key: 'rekord', type: 'Car', name: 'Opel Rekord', year: 1980, rate: 60, seats: 5, gearbox: 'Manual', fuel: 'Petrol', carry: '2 large cases', length: 4.59, height: 1.42, wide: 1.73 },
  { id: 'T001', key: 'defender', type: 'Truck', name: 'Defender 110', year: 2006, rate: 95, seats: 5, gearbox: 'Manual', fuel: 'Diesel', carry: '4 large cases and a roof rack', length: 4.6, height: 2.34, wide: 1.8 },
  { id: 'T002', key: 'nissan', type: 'Truck', name: 'Nissan pickup', year: 1999, rate: 70, seats: 2, gearbox: 'Manual', fuel: 'Petrol', carry: 'Open bed', length: 4.99, height: 1.66, wide: 1.8 },
  { id: 'T003', key: 'van', type: 'Truck', name: 'Panel van', year: 1992, rate: 75, seats: 2, gearbox: 'Automatic', fuel: 'Petrol', carry: 'Closed load space', length: 5, height: 2.1, wide: 2 },
  { id: 'T004', key: 'lct', type: 'Truck', name: 'Box truck', year: 1995, rate: 110, seats: 3, gearbox: 'Manual', fuel: 'Diesel', carry: 'Box body, 3 tonnes', length: 6, height: 2.84, wide: 2.1 },
  { id: 'M001', key: 'bike', type: 'Motorcycle', name: 'Street bike', year: 2014, rate: 50, seats: 2, gearbox: '6-speed manual', fuel: 'Petrol', carry: 'Rider and passenger', length: 2.08, height: 1.16, wide: 0.8 },
  { id: 'M002', key: 'vespa', type: 'Motorcycle', name: 'Vespa 150', year: 1965, rate: 25, seats: 2, gearbox: '4-speed manual', fuel: 'Petrol', carry: 'Rider and passenger', length: 1.76, height: 1.17, wide: 0.7 },
];
export const TYPES = { Car: 'Cars', Truck: 'Trucks and 4x4s', Motorcycle: 'Motorcycles' };

// Vehicles added in the admin. They have no model, so they are shown by their own film, pictures or scan.
let own = [];
export const setOwn = (list) => { own = list; };
export const all = () => [...FLEET, ...own];
export const byId = (id) => all().find((v) => v.id === id);
export const GEARBOX = ['Manual', 'Automatic'], FUEL = ['Petrol', 'Diesel', 'Hybrid', 'Electric'];
const SHAPE = { Car: [4.4, 0.39, 0.32], Truck: [5, 0.38, 0.42], Motorcycle: [2.1, 0.37, 0.54] }; // usual length, then width and height against it
export const usual = (type) => SHAPE[type]?.[0] ?? 4.4;
export function checkVehicle(x) {
  const text = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : ''), num = (v) => (v === '' || v == null ? NaN : Number(v));
  const v = { type: Object.hasOwn(TYPES, x?.type) ? x.type : '', name: text(x?.name, 40), year: num(x?.year), rate: Math.round(num(x?.rate) * 100) / 100, seats: num(x?.seats), gearbox: x?.gearbox, fuel: x?.fuel, carry: text(x?.carry, 40), length: Math.round(num(x?.length) * 100) / 100 };
  if (v.name.length < 2) return { error: 'Give the vehicle a name, such as Toyota Corolla.' };
  if (!v.type) return { error: 'Choose what kind of vehicle it is.' };
  if (!(v.rate >= 1 && v.rate <= 5000)) return { error: 'The day rate must be from 1 to 5,000.' };
  if (!(Number.isInteger(v.year) && v.year >= 1900 && v.year <= 2100)) return { error: 'Enter the year with four digits.' };
  if (!(Number.isInteger(v.seats) && v.seats >= 1 && v.seats <= 60)) return { error: 'Seats must be from 1 to 60.' };
  if (!GEARBOX.includes(v.gearbox) || !FUEL.includes(v.fuel)) return { error: 'Choose the gearbox and what it runs on.' };
  if (!(v.length >= 1 && v.length <= 15)) return { error: 'The length must be from 1 to 15 metres.' };
  const [, wide, height] = SHAPE[v.type]; return { vehicle: { ...v, wide: +(v.length * wide).toFixed(2), height: +(v.length * height).toFixed(2) } };
}
// A stored vehicle, checked field by field, or null.
export function cleanVehicle(x) { const r = /^[CTM][1-9]\d\d$/.test(x?.id) && checkVehicle(x); return r && r.vehicle && r.vehicle.type[0] === x.id[0] ? { id: x.id, key: `own-${x.id}`, own: true, ...r.vehicle } : null; }
export function freshId(type) { for (let n = 101; n < 1000; n++) if (!byId(type[0] + n)) return type[0] + n; return null; }
