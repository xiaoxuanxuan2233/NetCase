import { describe, expect, it, vi } from 'vitest';
import { importReport, MAX_IMPORT_BODY_BYTES, MAX_REPORT_FILE_BYTES } from './reportImport';

function fileWith(records: unknown[]) {
  const body = JSON.stringify({ schema_version: 1, export_notice: '脱敏快照', records });
  return Object.assign(new File([body], 'report.json', { type: 'application/json' }), {
    text: async () => body,
  });
}
const records = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `record-${i}` }));

describe('bounded report import', () => {
  it('validates all batches before importing more than 500 records', async () => {
    const post = vi.fn(async (body: string, validateOnly: boolean) => ({
      imported: validateOnly ? 0 : JSON.parse(body).records.length, skipped: 0,
    }));
    expect(await importReport(fileWith(records(501)), post)).toEqual({ imported: 501, skipped: 0 });
    expect(post.mock.calls.map(([body, validateOnly]) => [JSON.parse(body).records.length, validateOnly]))
      .toEqual([[500, true], [1, true], [500, false], [1, false]]);
  });

  it('splits by UTF-8 bytes when a file exceeds 2 MiB', async () => {
    const file = fileWith(records(501).map(record => ({ ...record, note: '网络'.repeat(1500) })));
    expect(file.size).toBeGreaterThan(MAX_IMPORT_BODY_BYTES);
    const post = vi.fn(async (body: string, validateOnly: boolean) => {
      expect(new TextEncoder().encode(body).byteLength).toBeLessThanOrEqual(MAX_IMPORT_BODY_BYTES);
      expect(JSON.parse(body).records.length).toBeLessThanOrEqual(500);
      return { imported: validateOnly ? 0 : JSON.parse(body).records.length, skipped: 0 };
    });
    expect(await importReport(file, post)).toEqual({ imported: 501, skipped: 0 });
  });

  it('does not write a valid first batch if the final batch is rejected', async () => {
    const post = vi.fn(async (body: string, validateOnly: boolean) => {
      expect(validateOnly).toBe(true);
      if (JSON.parse(body).records.some((record: { id: string }) => record.id === 'record-500')) {
        throw new Error('报告记录无效');
      }
      return { imported: 0, skipped: 0 };
    });
    await expect(importReport(fileWith(records(501)), post)).rejects.toThrow('报告记录无效');
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('rejects duplicate IDs across batches before sending requests', async () => {
    const post = vi.fn();
    await expect(importReport(fileWith([...records(500), { id: 'record-0' }]), post))
      .rejects.toThrow('重复的记录 ID');
    expect(post).not.toHaveBeenCalled();
  });

  it('reports confirmed progress and can resume after a lost response', async () => {
    const stored = new Set<string>();
    let loseResponse = true;
    const post = async (body: string, validateOnly: boolean) => {
      if (validateOnly) return { imported: 0, skipped: 0 };
      let imported = 0, skipped = 0;
      for (const record of JSON.parse(body).records as { id: string }[]) {
        if (stored.has(record.id)) skipped++;
        else { stored.add(record.id); imported++; }
      }
      if (stored.size === 501 && loseResponse) { loseResponse = false; throw new Error('连接中断'); }
      return { imported, skipped };
    };
    await expect(importReport(fileWith(records(501)), post)).rejects.toThrow('已确认导入 500 条');
    expect(await importReport(fileWith(records(501)), post)).toEqual({ imported: 0, skipped: 501 });
    expect(stored.size).toBe(501);
  });

  it('rejects an oversized individual record before any writes', async () => {
    const post = vi.fn();
    await expect(importReport(fileWith([{ id: 'large', note: 'x'.repeat(MAX_IMPORT_BODY_BYTES) }]), post))
      .rejects.toThrow('单条记录超过 2 MiB');
    expect(post).not.toHaveBeenCalled();
  });

  it('bounds file size before reading or parsing it', async () => {
    const file = fileWith(records(1));
    Object.defineProperty(file, 'size', { value: MAX_REPORT_FILE_BYTES + 1 });
    const read = vi.spyOn(file, 'text');
    await expect(importReport(file, vi.fn())).rejects.toThrow('64 MiB');
    expect(read).not.toHaveBeenCalled();
  });
});
