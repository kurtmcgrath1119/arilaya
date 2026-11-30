require('dotenv').config();
const db = require('../db');

async function main() {
  await db.transaction(async client => {
    await client.query('ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS verified boolean');
    await client.query('UPDATE public.profiles SET verified = false WHERE verified IS NULL');
    await client.query('ALTER TABLE public.profiles ALTER COLUMN verified SET DEFAULT false');
    await client.query('ALTER TABLE public.profiles ALTER COLUMN verified SET NOT NULL');
    await client.query('REVOKE UPDATE (verified) ON public.profiles FROM authenticated');
  });

  console.log('Seller verification is ready. Existing sellers are unverified until an admin verifies them.');
}

main().catch(error => {
  console.error(`Seller verification migration failed: ${error.message}`);
  process.exitCode = 1;
}).finally(async () => {
  await db.pool.end();
});
