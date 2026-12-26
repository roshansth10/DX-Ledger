import type { PoolClient } from 'pg';

/**
 * Concurrency-safe row-locked sequential document number generator.
 * Always runs inside an active PostgreSQL transaction.
 */
export async function allocateSequenceNumber(
  client: PoolClient,
  params: {
    tenantId: string;
    fiscalYearId: string;
    seriesCode: string;
    prefix: string;
    padding?: number;
  },
): Promise<{ sequenceNumber: bigint; formattedNumber: string }> {
  const padding = params.padding ?? 6;
  await client.query(
    `INSERT INTO document_sequences (tenant_id, fiscal_year_id, series_code, prefix, next_number, padding)
     VALUES ($1, $2, $3, $4, 1, $5)
     ON CONFLICT (tenant_id, fiscal_year_id, series_code) DO NOTHING`,
    [params.tenantId, params.fiscalYearId, params.seriesCode, params.prefix, padding],
  );

  const seqRes = await client.query<{ next_number: string; prefix: string; padding: number }>(
    `SELECT next_number::text, prefix, padding
     FROM document_sequences
     WHERE tenant_id = $1 AND fiscal_year_id = $2 AND series_code = $3
     FOR UPDATE`,
    [params.tenantId, params.fiscalYearId, params.seriesCode],
  );
  const row = seqRes.rows[0];
  if (!row) throw new Error(`Failed to lock document sequence ${params.seriesCode}`);

  const seqNum = BigInt(row.next_number);
  await client.query(
    `UPDATE document_sequences SET next_number = $1
     WHERE tenant_id = $2 AND fiscal_year_id = $3 AND series_code = $4`,
    [(seqNum + 1n).toString(), params.tenantId, params.fiscalYearId, params.seriesCode],
  );

  return {
    sequenceNumber: seqNum,
    formattedNumber: `${row.prefix}${seqNum.toString().padStart(row.padding, '0')}`,
  };
}
