// Pure zero-dependency formatting, JSON/BLOB inspection, CSV/JSON export, and pagination helpers for Database UI.
import type { ISelectOption } from '@mosetta/ui';
import type { IBlobCell, IDatabaseColumnInfo, TCellValue } from './databaseClient';

export const LONG_TEXT_THRESHOLD = 96;

export const PAGE_SIZE_OPTIONS: readonly ISelectOption[] = [
  { value: '25', label: '25\u00A0rows' },
  { value: '50', label: '50\u00A0rows' },
  { value: '100', label: '100\u00A0rows' },
];

export const QUERY_LIMIT_OPTIONS: readonly ISelectOption[] = [
  { value: '100', label: 'Limit\u00A0100' },
  { value: '250', label: 'Limit\u00A0250' },
  { value: '500', label: 'Limit\u00A0500' },
];

export interface IFormattedCell {
  readonly kind: 'null' | 'blob' | 'json' | 'long' | 'scalar';
  readonly preview: string;
  readonly fullText: string;
  readonly prettyJson?: string;
  readonly byteLength?: number;
  readonly previewHex?: string;
}

export interface IPageSummary {
  readonly from: number;
  readonly to: number;
  readonly total: number;
  readonly page: number;
  readonly totalPages: number;
  readonly hasPrev: boolean;
  readonly hasNext: boolean;
}

/** Type guard for serialized SQLite BLOB descriptors. */
export function isBlobCell(value: TCellValue): value is IBlobCell {
  return Boolean(value && typeof value === 'object' && value.__mosettaType === 'blob');
}

/** Human-readable byte length (`12 B`, `4.2 KB`, `1.5 MB`). */
export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}\u00A0B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}\u00A0KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)}\u00A0MB`;
}

/** Attempts to parse a JSON object or array string and returns compact + pretty forms. */
export function tryParseJsonText(text: string): { readonly compact: string; readonly pretty: string } | null {
  const trimmed = text.trim();
  if (trimmed.length < 2) return null;
  const startsJson = (trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'));
  if (!startsJson) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!parsed || typeof parsed !== 'object') return null;
    return { compact: JSON.stringify(parsed), pretty: JSON.stringify(parsed, null, 2) };
  } catch {
    // fallback: plain text that starts with { or [ is displayed as regular text
    return null;
  }
}

/** Classifies a cell value for compact table rendering and modal inspection. */
export function formatCellDisplay(value: TCellValue): IFormattedCell {
  if (value === null) {
    return { kind: 'null', preview: 'NULL', fullText: '' };
  }
  if (isBlobCell(value)) {
    return {
      kind: 'blob',
      preview: `BLOB (${formatByteSize(value.byteLength)})`,
      fullText: value.previewHex,
      byteLength: value.byteLength,
      previewHex: value.previewHex,
    };
  }
  const text = String(value);
  if (typeof value === 'string') {
    const json = tryParseJsonText(text);
    if (json) {
      const preview = json.compact.length > LONG_TEXT_THRESHOLD ? `${json.compact.slice(0, LONG_TEXT_THRESHOLD)}…` : json.compact;
      return { kind: 'json', preview, fullText: text, prettyJson: json.pretty };
    }
    if (text.length > LONG_TEXT_THRESHOLD || text.includes('\n')) {
      const oneLine = text.replace(/\s+/g, ' ').trim();
      const preview = oneLine.length > LONG_TEXT_THRESHOLD ? `${oneLine.slice(0, LONG_TEXT_THRESHOLD)}…` : oneLine;
      return { kind: 'long', preview, fullText: text };
    }
  }
  return { kind: 'scalar', preview: text, fullText: text };
}

/** Converts an editor string value + `isNull` flag to a typed SQLite parameter using column affinity. */
export function coerceCellInput(rawText: string, column: Pick<IDatabaseColumnInfo, 'type'>, isNull: boolean): string | number | null {
  if (isNull) return null;
  const upperType = column.type.toUpperCase();
  const isInt = upperType.includes('INT');
  const isNumeric = isInt || upperType.includes('REAL') || upperType.includes('FLOA') || upperType.includes('DOUB') || upperType.includes('NUM');
  const trimmed = rawText.trim();
  if (isNumeric && trimmed !== '') {
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && (!isInt || Number.isInteger(parsed))) return parsed;
  }
  return rawText;
}

/** Computes pagination bounds and navigation flags. */
export function buildPageSummary(offset: number, count: number, total: number, limit: number): IPageSummary {
  const safeLimit = Math.max(1, limit);
  const totalPages = Math.max(1, Math.ceil(total / safeLimit));
  const page = Math.min(totalPages, Math.floor(offset / safeLimit) + 1);
  const from = total === 0 || count === 0 ? 0 : offset + 1;
  const to = total === 0 || count === 0 ? 0 : Math.min(total, offset + count);
  return { from, to, total, page, totalPages, hasPrev: offset > 0, hasNext: offset + count < total };
}

/** Builds a stable React key for a table row from its primary key map. */
export function rowKeyFromPk(pk: Readonly<Record<string, TCellValue>>, fallbackIndex: number): string {
  const entries = Object.entries(pk);
  if (entries.length === 0) return `row-${fallbackIndex}`;
  return entries.map(([k, v]) => `${k}=${isBlobCell(v) ? v.previewHex : String(v)}`).join('|');
}

/** Serializes query result rows into indented JSON array of column-keyed objects. */
export function serializeQueryRowsToJson(columns: readonly string[], rows: readonly (readonly TCellValue[])[]): string {
  const objects = rows.map((row) => Object.fromEntries(columns.map((col, i) => [col, row[i] ?? null])));
  return JSON.stringify(objects, null, 2);
}

function escapeCsvCell(raw: TCellValue): string {
  let text: string;
  if (raw === null) text = '';
  else if (isBlobCell(raw)) text = `[BLOB ${raw.byteLength} bytes]`;
  else text = String(raw);
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** Serializes query result columns and rows into RFC 4180 CSV text. */
export function serializeQueryRowsToCsv(columns: readonly string[], rows: readonly (readonly TCellValue[])[]): string {
  const header = columns.map((col) => escapeCsvCell(col)).join(',');
  const lines = rows.map((row) => columns.map((_, i) => escapeCsvCell(row[i] ?? null)).join(','));
  return [header, ...lines].join('\n');
}

/** Formats an ISO migration timestamp into a readable local date/time string. */
export function formatMigrationTimestamp(iso: string): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toISOString().replace('T', ' ').replace(/\.\d+Z$/, ' UTC');
}

/** Generates a safe double-quoted SQLite sample query for the SQL console. */
export function sampleSelectForTable(tableName: string): string {
  const quoted = `"${tableName.replace(/"/g, '""')}"`;
  return `SELECT * FROM ${quoted} LIMIT 25`;
}

/** Generates a safe `PRAGMA table_info(...)` sample query for the SQL console. */
export function samplePragmaForTable(tableName: string): string {
  const quoted = `"${tableName.replace(/"/g, '""')}"`;
  return `PRAGMA table_info(${quoted})`;
}
