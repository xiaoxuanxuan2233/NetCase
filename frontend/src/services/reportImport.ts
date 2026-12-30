export const MAX_REPORT_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_IMPORT_BODY_BYTES = 2 * 1024 * 1024;
const MAX_BATCH_RECORDS = 500;

export interface ImportResult { imported: number; skipped: number }
type PostBatch = (body: string, validateOnly: boolean) => Promise<ImportResult>;
const byteSize = (value: string) => new TextEncoder().encode(value).byteLength;

export async function importReport(file: File, post: PostBatch): Promise<ImportResult> {
  if (file.size > MAX_REPORT_FILE_BYTES) throw new Error('单个报告文件不能超过 64 MiB');
  let value: unknown;
  try { value = JSON.parse(await file.text()); }
  catch { throw new Error('请选择有效的 JSON 报告'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('报告必须包含 schema_version 和 records');
  }
  const { records, ...metadata } = value as Record<string, unknown>;
  if (!Array.isArray(records) || records.length === 0) throw new Error('报告中没有可导入的记录');

  const ids = new Set<string>();
  const batches: string[] = [];
  const envelopeBytes = byteSize(JSON.stringify({ ...metadata, records: [] }));
  let batch: unknown[] = [];
  let bytes = envelopeBytes;
  for (const record of records) {
    if (record && typeof record === 'object' && typeof record.id === 'string') {
      if (ids.has(record.id)) throw new Error('文件中有重复的记录 ID');
      ids.add(record.id);
    }
    const recordBytes = byteSize(JSON.stringify(record));
    if (envelopeBytes + recordBytes > MAX_IMPORT_BODY_BYTES) {
      throw new Error('单条记录超过 2 MiB，无法导入；尚未写入任何记录');
    }
    if (batch.length === MAX_BATCH_RECORDS || bytes + recordBytes + (batch.length ? 1 : 0) > MAX_IMPORT_BODY_BYTES) {
      batches.push(JSON.stringify({ ...metadata, records: batch }));
      batch = []; bytes = envelopeBytes;
    }
    bytes += recordBytes + (batch.length ? 1 : 0);
    batch.push(record);
  }
  if (batch.length) batches.push(JSON.stringify({ ...metadata, records: batch }));

  // Validate every batch before writing any of them. The API remains authoritative.
  for (const body of batches) await post(body, true);
  const result: ImportResult = { imported: 0, skipped: 0 };
  try {
    for (const body of batches) {
      const next = await post(body, false);
      result.imported += next.imported; result.skipped += next.skipped;
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : '本地服务连接失败';
    throw new Error(`导入中断：已确认导入 ${result.imported} 条、跳过 ${result.skipped} 条。`
      + `可重新导入同一文件，已有记录会跳过。${detail}`, { cause: error });
  }
  return result;
}
