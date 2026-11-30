require('dotenv').config();
const db = require('../db');

async function main() {
  await db.transaction(async client => {
    await client.query('ALTER TABLE public.lots ADD COLUMN IF NOT EXISTS offer_type text');
    await client.query(`UPDATE public.lots SET offer_type = 'sale' WHERE offer_type IS NULL OR offer_type NOT IN ('sale', 'lease', 'rent')`);
    await client.query('ALTER TABLE public.lots ALTER COLUMN offer_type SET DEFAULT \'sale\'');
    await client.query('ALTER TABLE public.lots ALTER COLUMN offer_type SET NOT NULL');
    await client.query(`DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'lots_offer_type_check') THEN
          ALTER TABLE public.lots ADD CONSTRAINT lots_offer_type_check CHECK (offer_type IN ('sale', 'lease', 'rent'));
        END IF;
      END
    $$;`);
  });

  console.log('Lot offer types are ready. Existing listings are marked For sale.');
}

main().catch(error => {
  console.error(`Lot offer type migration failed: ${error.message}`);
  process.exitCode = 1;
}).finally(async () => {
  await db.pool.end();
});