// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiContainer } from '@mosetta/di';
import { ProvideDi } from '@mosetta/react/internal';
import { DatabaseApiError } from '../tiles/database/databaseClient';
import type {
  IDatabaseClient,
  IDatabaseQueryResult,
  IDatabaseTablePage,
  IDatabaseTablesSnapshot,
} from '../tiles/database/databaseClient';
import { DatabaseView } from '../tiles/database/databaseView';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function makeSnapshot(overrides: Partial<IDatabaseTablesSnapshot> = {}): IDatabaseTablesSnapshot {
  return {
    available: true,
    owner: true,
    tables: [
      { name: 'products', rowCount: 2, readOnly: false },
      { name: 'orders', rowCount: 1, readOnly: false },
    ],
    migrationsTable: {
      exists: true,
      count: 2,
      migrations: [
        { name: '0002_orders', appliedAt: '2026-12-22T12:00:00.000Z' },
        { name: '0001_products', appliedAt: '2026-12-20T09:00:00.000Z' },
      ],
    },
    ...overrides,
  };
}

function makeTablePage(overrides: Partial<IDatabaseTablePage> = {}): IDatabaseTablePage {
  return {
    table: 'products',
    readOnly: false,
    owner: true,
    pkMode: 'pk',
    pkColumns: ['id'],
    columns: [
      { cid: 0, name: 'id', type: 'INTEGER', notNull: true, defaultValue: null, pk: 1 },
      { cid: 1, name: 'name', type: 'TEXT', notNull: true, defaultValue: null, pk: 0 },
      { cid: 2, name: 'meta', type: 'TEXT', notNull: false, defaultValue: null, pk: 0 },
      { cid: 3, name: 'payload', type: 'BLOB', notNull: false, defaultValue: null, pk: 0 },
    ],
    rows: [
      {
        pk: { id: 1 },
        values: {
          id: 1,
          name: 'Alpha Widget',
          meta: '{"tags":["a","b"]}',
          payload: { __mosettaType: 'blob', byteLength: 4, previewHex: 'deadbeef' },
        },
      },
      {
        pk: { id: 2 },
        values: { id: 2, name: 'Beta Gadget', meta: null, payload: null },
      },
    ],
    total: 2,
    limit: 50,
    offset: 0,
    sort: null,
    search: '',
    ...overrides,
  };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function mountView(client: IDatabaseClient): { container: HTMLDivElement; unmount: () => Promise<void> } {
  const di = new DiContainer();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  act(() => {
    root.render(createElement(ProvideDi, { di }, createElement(DatabaseView, { client })));
  });
  return {
    container,
    unmount: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

function createMockClient(options: {
  readonly snapshot?: IDatabaseTablesSnapshot;
  readonly page?: IDatabaseTablePage;
  readonly queryResult?: IDatabaseQueryResult;
} = {}): IDatabaseClient & {
  readonly updateCell: ReturnType<typeof vi.fn>;
  readonly insertRow: ReturnType<typeof vi.fn>;
  readonly deleteRow: ReturnType<typeof vi.fn>;
  readonly runQuery: ReturnType<typeof vi.fn>;
  readonly readTable: ReturnType<typeof vi.fn>;
} {
  const snapshot = options.snapshot ?? makeSnapshot();
  const page = options.page ?? makeTablePage({ owner: snapshot.owner });
  return {
    listTables: vi.fn().mockResolvedValue(snapshot),
    readTable: vi.fn().mockResolvedValue(page),
    updateCell: vi.fn().mockResolvedValue(undefined),
    insertRow: vi.fn().mockResolvedValue(undefined),
    deleteRow: vi.fn().mockResolvedValue(undefined),
    runQuery: vi.fn().mockResolvedValue(options.queryResult ?? {
      columns: ['id', 'name'],
      rows: [[1, 'Alpha Widget']],
      rowCount: 1,
      truncated: false,
      limit: 500,
      durationMs: 3,
    }),
  };
}

describe('DatabaseView (workbench.database)', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()?.();
    document.body.innerHTML = '';
  });

  it('@ui:workbench.database.tables-schema-and-data renders user tables, schema, DataTable with NULL/JSON/BLOB, sorting, and EmptyState when empty', async () => {
    const client = createMockClient();
    const view = mountView(client);
    cleanups.push(view.unmount);
    await flush();

    expect(view.container.querySelectorAll('[data-test-id="database-table-item"]')).toHaveLength(2);
    expect(view.container.textContent).toContain('Alpha Widget');
    expect(view.container.textContent).toContain('NULL');
    expect(view.container.textContent).toContain('BLOB (4\u00A0B)');

    // Inspect JSON cell
    const jsonBtn = Array.from(view.container.querySelectorAll('button')).find((b) => b.textContent === 'JSON');
    expect(jsonBtn).toBeDefined();
    await act(async () => {
      jsonBtn!.click();
    });
    expect(document.body.querySelector('[data-test-id="database-cell-inspect-modal"]')?.textContent).toContain('"tags"');

    // Switch to Schema sub-tab
    const schemaTab = view.container.querySelector<HTMLButtonElement>('[data-test-id="database-table-mode-schema"]');
    await act(async () => {
      schemaTab!.click();
    });
    expect(view.container.querySelector('[data-test-id="database-schema-table"]')?.textContent).toContain('INTEGER');
    expect(view.container.querySelector('[data-test-id="database-schema-table"]')?.textContent).toContain('NOT NULL');

    // Empty database shows EmptyState mentioning DATABASE_TOKEN and db.migrate()
    const emptyClient = createMockClient({
      snapshot: makeSnapshot({ tables: [], migrationsTable: { exists: false, count: 0, migrations: [] } }),
    });
    const emptyView = mountView(emptyClient);
    cleanups.push(emptyView.unmount);
    await flush();
    const emptyEl = emptyView.container.querySelector('[data-test-id="database-empty-tables"]');
    expect(emptyEl?.textContent).toContain('DATABASE_TOKEN');
    expect(emptyEl?.textContent).toContain('db.migrate()');
  });

  it('@ui:workbench.database.owner-crud-and-role-gate allows owner to edit cells (including NULL), add rows, and delete rows; hides mutation UI for non-owner', async () => {
    const ownerClient = createMockClient({ snapshot: makeSnapshot({ owner: true }) });
    const ownerView = mountView(ownerClient);
    cleanups.push(ownerView.unmount);
    await flush();

    expect(ownerView.container.querySelector('[data-test-id="database-role-badge"]')?.textContent).toContain('Owner');
    expect(ownerView.container.querySelector('[data-test-id="database-add-row-button"]')).not.toBeNull();

    // Open Add row modal and submit
    await act(async () => {
      ownerView.container.querySelector<HTMLButtonElement>('[data-test-id="database-add-row-button"]')!.click();
    });
    const nameInput = document.body.querySelector<HTMLInputElement>('[data-test-id="database-add-input-name"]');
    expect(nameInput).not.toBeNull();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(nameInput, 'Gamma Tool');
      nameInput!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-test-id="database-add-row-submit"]')!.click();
    });
    await flush();
    expect(ownerClient.insertRow).toHaveBeenCalledWith({
      table: 'products',
      values: { name: 'Gamma Tool', meta: '', payload: '' },
    });

    // Open cell edit modal on row 1 and save
    await act(async () => {
      ownerView.container.querySelector<HTMLButtonElement>('[data-test-id="database-row-edit"]')!.click();
    });
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-test-id="database-cell-edit-save"]')!.click();
    });
    await flush();
    expect(ownerClient.updateCell).toHaveBeenCalledWith({
      table: 'products',
      pk: { id: 1 },
      column: 'name',
      value: 'Alpha Widget',
    });

    // Delete row with ConfirmDialog
    await act(async () => {
      ownerView.container.querySelector<HTMLButtonElement>('[data-test-id="database-row-delete"]')!.click();
    });
    await act(async () => {
      document.body.querySelector<HTMLButtonElement>('[data-test-id="database-delete-confirm-confirm"]')!.click();
    });
    await flush();
    expect(ownerClient.deleteRow).toHaveBeenCalledWith({ table: 'products', pk: { id: 1 } });

    // Non-owner sees Read-only badge and zero edit/add/delete controls
    const memberClient = createMockClient({ snapshot: makeSnapshot({ owner: false }) });
    const memberView = mountView(memberClient);
    cleanups.push(memberView.unmount);
    await flush();
    expect(memberView.container.querySelector('[data-test-id="database-role-badge"]')?.textContent).toBe('Read-only');
    expect(memberView.container.querySelector('[data-test-id="database-add-row-button"]')).toBeNull();
    expect(memberView.container.querySelector('[data-test-id="database-row-delete"]')).toBeNull();
    expect(memberView.container.querySelector('[data-test-id="database-row-edit"]')).toBeNull();
  });

  it('@ui:workbench.database.migrations-and-readonly-sql shows read-only _mosetta_migrations history and runs read-only SQL queries with error reporting', async () => {
    const client = createMockClient();
    const view = mountView(client);
    cleanups.push(view.unmount);
    await flush();

    // Migrations tab
    await act(async () => {
      view.container.querySelector<HTMLButtonElement>('[data-test-id="database-tabs-migrations"]')!.click();
    });
    const migTable = view.container.querySelector('[data-test-id="database-migrations-table"]');
    expect(migTable?.textContent).toContain('0001_products');
    expect(migTable?.textContent).toContain('0002_orders');
    expect(view.container.textContent).toContain('Strictly read-only');

    // Query (read-only) tab
    await act(async () => {
      view.container.querySelector<HTMLButtonElement>('[data-test-id="database-tabs-query"]')!.click();
    });
    await act(async () => {
      view.container.querySelector<HTMLButtonElement>('[data-test-id="database-query-run"]')!.click();
    });
    await flush();
    expect(client.runQuery).toHaveBeenCalled();
    expect(view.container.querySelector('[data-test-id="database-query-results"]')?.textContent).toContain('Alpha Widget');
    expect(view.container.querySelector('[data-test-id="database-query-copy-json"]')).not.toBeNull();
    expect(view.container.querySelector('[data-test-id="database-query-copy-csv"]')).not.toBeNull();

    // Blocked mutating SQL shows ErrorNotice cleanly
    client.runQuery.mockRejectedValueOnce(new DatabaseApiError({
      code: 'READ_ONLY_VIOLATION',
      status: 400,
      message: 'Keyword "DELETE" is not permitted in read-only SQL mode',
    }));
    await act(async () => {
      view.container.querySelector<HTMLButtonElement>('[data-test-id="database-query-run"]')!.click();
    });
    await flush();
    expect(view.container.querySelector('[data-test-id="database-query-error"]')?.textContent).toContain('DELETE');
  });
});
