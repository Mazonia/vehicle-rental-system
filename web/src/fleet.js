// Each vehicle is a real one, photographed from every side and inside (see photos.js). Prices and plans are samples.
export const FLEET = [
  { id: 'C001', key: 'civic', type: 'Car', name: 'Honda Civic', year: 2020, rate: 45, seats: 5, gearbox: 'Automatic', fuel: 'Petrol', carry: '2 large cases', length: 4.65, height: 1.42, wide: 1.8 },
  { id: 'C002', key: 'volvo', type: 'Car', name: 'Volvo S90', year: 2019, rate: 125, seats: 5, gearbox: 'Automatic', fuel: 'Plug-in hybrid', carry: '2 large cases', length: 4.96, height: 1.44, wide: 1.88 },
  { id: 'C003', key: 'rekord', type: 'Car', name: 'Opel Rekord', year: 1980, rate: 60, seats: 5, gearbox: 'Manual', fuel: 'Petrol', carry: '2 large cases', length: 4.59, height: 1.42, wide: 1.73 },
  { id: 'T001', key: 'fortuner', type: 'Truck', name: 'Toyota Fortuner', year: 2019, rate: 95, seats: 7, gearbox: 'Automatic', fuel: 'Petrol', carry: '4 large cases, back row folded', length: 4.8, height: 1.84, wide: 1.86 },
  { id: 'T002', key: 'hilux', type: 'Truck', name: 'Toyota Hilux', year: 2019, rate: 70, seats: 5, gearbox: 'Automatic', fuel: 'Diesel', carry: 'Open bed', length: 5.33, height: 1.82, wide: 1.86 },
  { id: 'T003', key: 'hiace', type: 'Truck', name: 'Toyota Hiace', year: 1989, rate: 75, seats: 7, gearbox: 'Automatic', fuel: 'Petrol', carry: 'Seven people', length: 4.62, height: 1.98, wide: 1.69 },
  { id: 'T004', key: 'elf', type: 'Truck', name: 'Isuzu Elf', year: 2015, rate: 110, seats: 3, gearbox: 'Automatic', fuel: 'Diesel', carry: 'Open bed, 2 tonnes', length: 4.69, height: 2, wide: 1.7 },
  { id: 'M001', key: 'triumph', type: 'Motorcycle', name: 'Triumph Street Triple', year: 2010, rate: 50, seats: 2, gearbox: '6-speed manual', fuel: 'Petrol', carry: 'Rider and passenger', length: 2.03, height: 1.25, wide: 0.74 },
  { id: 'M002', key: 'promax', type: 'Motorcycle', name: 'Promax ADV scooter', year: 2026, rate: 25, seats: 2, gearbox: 'Automatic', fuel: 'Petrol', carry: 'Top box', length: 1.95, height: 1.2, wide: 0.76 },
];
export const TYPES = { Car: 'Cars', Truck: 'Trucks and 4x4s', Motorcycle: 'Motorcycles' };

// Vehicles added in the admin. They are shown by the pictures, film or scan their owner adds.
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
