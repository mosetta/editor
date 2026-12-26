import { describe, expect, it } from 'vitest';
import { DatabaseApiError, HostDatabaseClient } from '../tiles/database/databaseClient';
import {
  buildPageSummary,
  coerceCellInput,
  formatByteSize,
  formatCellDisplay,
  formatMigrationTimestamp,
  isBlobCell,
  rowKeyFromPk,
  samplePragmaForTable,
  sampleSelectForTable,
  serializeQueryRowsToCsv,
  serializeQueryRowsToJson,
  tryParseJsonText,
} from '../tiles/database/databaseModel';

describe('databaseModel — formatting, coercion, pagination, and export', () => {
  it('formats NULL, BLOB, JSON, long text, and scalar cells accurately', () => {
    expect(formatCellDisplay(null)).toEqual({ kind: 'null', preview: 'NULL', fullText: '' });

    const blob = { __mosettaType: 'blob' as const, byteLength: 2048, previewHex: 'deadbeef' };
    expect(isBlobCell(blob)).toBe(true);
    expect(isBlobCell('text')).toBe(false);
    expect(formatCellDisplay(blob)).toMatchObject({ kind: 'blob', preview: 'BLOB (2.0\u00A0KB)', byteLength: 2048 });
    expect(formatByteSize(512)).toBe('512\u00A0B');
    expect(formatByteSize(2 * 1024 * 1024)).toBe('2.00\u00A0MB');

    const jsonCell = formatCellDisplay('{"tags":["a","b"],"ok":true}');
    expect(jsonCell.kind).toBe('json');
    expect(jsonCell.prettyJson).toContain('"tags": [');
    expect(tryParseJsonText('{bad json}')).toBeNull();
    expect(tryParseJsonText('plain')).toBeNull();

    const longCell = formatCellDisplay('line1\nline2');
    expect(longCell.kind).toBe('long');
    expect(longCell.preview).toBe('line1 line2');

    const scalar = formatCellDisplay(42);
    expect(scalar).toEqual({ kind: 'scalar', preview: '42', fullText: '42' });
  });

  it('coerces inputs by SQLite column type and respects NULL toggle', () => {
    expect(coerceCellInput('123', { type: 'INTEGER' }, true)).toBeNull();
    expect(coerceCellInput('42', { type: 'INTEGER' }, false)).toBe(42);
    expect(coerceCellInput('3.5', { type: 'INTEGER' }, false)).toBe('3.5');
    expect(coerceCellInput('19.75', { type: 'REAL' }, false)).toBe(19.75);
    expect(coerceCellInput('hello', { type: 'TEXT' }, false)).toBe('hello');
  });

  it('computes pagination bounds, row keys, exports, timestamps, and quoted sample queries', () => {
    expect(buildPageSummary(0, 50, 120, 50)).toEqual({
      from: 1, to: 50, total: 120, page: 1, totalPages: 3, hasPrev: false, hasNext: true,
    });
    expect(buildPageSummary(100, 20, 120, 50)).toEqual({
      from: 101, to: 120, total: 120, page: 3, totalPages: 3, hasPrev: true, hasNext: false,
    });
    expect(buildPageSummary(0, 0, 0, 50)).toEqual({
      from: 0, to: 0, total: 0, page: 1, totalPages: 1, hasPrev: false, hasNext: false,
    });

    expect(rowKeyFromPk({ org: 'acme', id: 7 }, 0)).toBe('org=acme|id=7');
    expect(rowKeyFromPk({}, 3)).toBe('row-3');

    const cols = ['id', 'note', 'bin'];
    const rows = [
      [1, 'hello, "world"\nnext', { __mosettaType: 'blob' as const, byteLength: 4, previewHex: 'aabbccdd' }],
      [2, null, null],
    ];
    expect(JSON.parse(serializeQueryRowsToJson(cols, rows))).toEqual([
      { id: 1, note: 'hello, "world"\nnext', bin: { __mosettaType: 'blob', byteLength: 4, previewHex: 'aabbccdd' } },
      { id: 2, note: null, bin: null },
    ]);
    expect(serializeQueryRowsToCsv(cols, rows)).toBe(
      'id,note,bin\n1,"hello, ""world""\nnext",[BLOB 4 bytes]\n2,,',
    );

    expect(formatMigrationTimestamp('2026-12-25T10:30:00.000Z')).toBe('2026-12-25 10:30:00 UTC');
    expect(formatMigrationTimestamp('')).toBe('—');
    expect(sampleSelectForTable('my"orders')).toBe('SELECT * FROM "my""orders" LIMIT 25');
    expect(samplePragmaForTable('orders')).toBe('PRAGMA table_info("orders")');
  });

  it('HostDatabaseClient sends expected HTTP calls and maps structured API errors', async () => {
    const seen: Array<{ url: string; method: string; body?: string }> = [];
    const client = new HostDatabaseClient(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      seen.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.includes('/row') && init?.method === 'DELETE') {
        return Response.json({ error: { code: 'OWNER_ONLY', message: 'Owners only' } }, { status: 403 });
      }
      return Response.json({ ok: true });
    });

    await client.listTables();
    await client.readTable({ name: 'products', limit: 25, offset: 50, sort: 'price', dir: 'desc', q: 'widget' });
    await client.updateCell({ table: 'products', pk: { id: 1 }, column: 'name', value: 'New' });
    await client.insertRow({ table: 'products', values: { name: 'Item' } });
    await client.runQuery({ sql: 'SELECT 1', limit: 100 });

    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      'GET /__mosetta__/database/tables',
      'GET /__mosetta__/database/table?name=products&limit=25&offset=50&sort=price&dir=desc&q=widget',
      'PATCH /__mosetta__/database/row',
      'POST /__mosetta__/database/row',
      'POST /__mosetta__/database/query',
    ]);

    await expect(client.deleteRow({ table: 'products', pk: { id: 1 } })).rejects.toMatchObject({
      code: 'OWNER_ONLY',
      status: 403,
      message: 'Owners only',
    });

    const failing = new HostDatabaseClient(() => Promise.reject(new Error('offline')));
    await expect(failing.listTables()).rejects.toBeInstanceOf(DatabaseApiError);
  });
});
