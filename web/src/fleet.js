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
export const byId = (id) => FLEET.find((v) => v.id === id);
