require('dotenv').config();
const db = require('../db');
const { boundaryFingerprint } = require('../lot-duplicates');

async function main() {
  const result = await db.transaction(async client => {
    await client.query('ALTER TABLE public.lots ADD COLUMN IF NOT EXISTS boundary_fingerprint text');
    await client.query('DROP INDEX IF EXISTS public.lots_boundary_fingerprint_unique');
    const rows = await client.query('SELECT id, boundary FROM public.lots ORDER BY id');
    const seen = new Set();
    let backfilled = 0;
    let invalid = 0;
    let duplicateRows = 0;

    for (const row of rows.rows) {
      const fingerprint = boundaryFingerprint(row.boundary);
      if (!fingerprint) {
        await client.query('UPDATE public.lots SET boundary_fingerprint = NULL WHERE id = $1', [row.id]);
        invalid += 1;
      } else if (seen.has(fingerprint)) {
        await client.query('UPDATE public.lots SET boundary_fingerprint = NULL WHERE id = $1', [row.id]);
        duplicateRows += 1;
      } else {
        await client.query('UPDATE public.lots SET boundary_fingerprint = $1 WHERE id = $2', [fingerprint, row.id]);
        seen.add(fingerprint);
        backfilled += 1;
      }
    }

    await client.query(`CREATE UNIQUE INDEX lots_boundary_fingerprint_unique
      ON public.lots (boundary_fingerprint)
      WHERE boundary_fingerprint IS NOT NULL`);
    return { backfilled, invalid, duplicateRows };
  });

  console.log(`Duplicate-lot protection is ready. Backfilled ${result.backfilled} lot(s).`);
  if (result.duplicateRows) console.log(`Existing exact duplicates kept, but ${result.duplicateRows} duplicate fingerprint(s) were left unindexed.`);
  if (result.invalid) console.log(`${result.invalid} lot(s) have invalid boundaries and were left without a fingerprint.`);
}

main().catch(error => {
  console.error(`Duplicate-lot migration failed: ${error.message}`);
  process.exitCode = 1;
}).finally(async () => {
  await db.pool.end();
});
