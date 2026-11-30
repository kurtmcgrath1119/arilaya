require('dotenv').config();
const db = require('../db');

const landmarks = [
  ['Mamburao Municipal Hall', 'government', 13.226437, 120.594688],
  ['Mamburao Public Market', 'market', 13.224687, 120.591188],
  ['Mamburao Port', 'transport', 13.226938, 120.567437],
  ['Occidental Mindoro Capitol', 'government', 13.222062, 120.607312]
];
const rectangle = (lat, lng, dLat, dLng) => [
  { lat, lng }, { lat, lng: lng + dLng },
  { lat: lat + dLat, lng: lng + dLng }, { lat: lat + dLat, lng }
];
const lot = (title, barangay, road, landmark, price, type, status, lat, lng, dLat, dLng, description) => ({
  title, barangay, address: '', nearest_road: road, landmark, price,
  area_sqm: Math.round(dLat * 110574 * dLng * 108400), land_type: type, status,
  seller_name: 'Sample seller', seller_phone: '', description,
  boundary: rectangle(lat, lng, dLat, dLng),
  center_lat: lat + dLat / 2, center_lng: lng + dLng / 2
});
const lots = [
  lot('Residential lot near the market', 'Poblacion 1', 'National Highway', 'Mamburao Public Market', 1200000, 'residential', 'available', 13.2218, 120.5955, 0.00018, 0.00023,
    'Sample residential listing close to the public market and National Highway. Photos and seller contact details are pending.'),
  lot('Corner lot near Municipal Hall', 'Poblacion 3', 'Rizal Street', 'Mamburao Municipal Hall', 2500000, 'commercial', 'reserved', 13.2238, 120.5968, 0.00020, 0.00025,
    'Sample corner commercial lot near the Municipal Hall. Suitable for a small store or office, subject to buyer verification.'),
  lot('Farm lot, Payompon', 'Payompon', 'Barangay Road', '', 800000, 'agricultural', 'available', 13.2150, 120.6020, 0.00060, 0.00080,
    'Sample agricultural lot in Payompon with road access. Buyers should confirm soil suitability, access rights, and land documents.'),
  lot('Highway residential lot in Poblacion 2', 'Poblacion 2', 'National Highway', 'Mamburao Public Market', 1350000, 'residential', 'available', 13.2199, 120.5988, 0.00022, 0.00030,
    'Sample residential lot along the National Highway corridor. Photos, exact street address, and seller contact details are pending.'),
  lot('Commercial lot near the public market', 'Poblacion 1', 'Rizal Street', 'Mamburao Public Market', 3200000, 'commercial', 'available', 13.2237, 120.5920, 0.00016, 0.00022,
    'Sample commercial lot within walking distance of the public market. Intended for retail or mixed-use development after verification.'),
  lot('Agricultural lot in Tangkalan', 'Tangkalan', 'Tangkalan Barangay Road', '', 950000, 'agricultural', 'available', 13.2070, 120.5820, 0.00075, 0.00095,
    'Sample agricultural property in Tangkalan with an approximate mapped boundary. Photos, access details, and seller contact information are pending.'),
  lot('Residential lot in Fatima', 'Fatima', 'Fatima Barangay Road', 'Occidental Mindoro Capitol', 1850000, 'residential', 'reserved', 13.2305, 120.6030, 0.00025, 0.00032,
    'Sample residential lot in Fatima, convenient to the provincial capitol area. Reservation status and availability should be confirmed before visiting.'),
  lot('Industrial lot near Mamburao Port', 'Poblacion 4', 'Port Road', 'Mamburao Port', 4500000, 'industrial', 'sold', 13.2280, 120.5705, 0.00035, 0.00045,
    'Sample industrial lot near the port area. Included to demonstrate a sold listing; photos and seller contact details are pending.')
];

async function main() {
  const addMissing = process.argv.includes('--add-missing');
  let added = 0;
  await db.transaction(async client => {
    const landmarkCount = (await client.query('SELECT COUNT(*)::int AS count FROM landmarks')).rows[0].count;
    if (!landmarkCount) {
      for (const item of landmarks) {
        await client.query('INSERT INTO landmarks (name, category, lat, lng) VALUES ($1,$2,$3,$4)', item);
      }
    }
    const lotCount = (await client.query('SELECT COUNT(*)::int AS count FROM lots')).rows[0].count;
    const targetCount = 8;
    const slots = addMissing ? Math.max(0, targetCount - lotCount) : lots.length;
    if (!lotCount || slots > 0) {
      const existingTitles = new Set((await client.query('SELECT title FROM lots')).rows.map(row => row.title));
      for (const item of lots) {
        if (added >= slots) break;
        if (addMissing && existingTitles.has(item.title)) continue;
        const fields = Object.keys(item);
        await client.query(`INSERT INTO lots (${fields.join(',')}) VALUES (${fields.map((field, index) => `$${index + 1}`).join(',')})`,
          fields.map(field => field === 'boundary' ? JSON.stringify(item[field]) : item[field]));
        existingTitles.add(item.title);
        added += 1;
      }
    }
  });
  console.log(`Seed complete. Added ${added} sample lot(s).`);
}

main().catch(error => {
  console.error(`Seed failed: ${error.message}`);
  process.exitCode = 1;
}).finally(async () => {
  await db.pool.end();
});
