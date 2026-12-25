// Inline read-only details panel rendered directly beneath an expanded server action row.
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { Link } from '@mosetta/react';
import { CopyButton } from '@mosetta/ui';
import '@mosetta/ui/copy-button.css';
import type { IActionGrantChip, IExploredAction } from './actionsModel';
import { paletteManageHref } from './actionsModel';
import { summarizeActionSchema } from './schemaModel';
import type { ISchemaFieldRow } from './schemaModel';

function statusLabelOf(chip: IActionGrantChip): string {
  if (!chip.requested) return 'Not requested';
  if (chip.status === 'granted') return 'Available';
  if (chip.status === 'pending') return 'Approval required';
  return 'Unavailable';
}

function formatSchemaValues(field: ISchemaFieldRow): string {
  const parts: string[] = [];
  if (field.enumValues?.length) {
    parts.push(`enum: ${field.enumValues.map((value) => JSON.stringify(value)).join(', ')}`);
  }
  if ('defaultValue' in field) {
    parts.push(`default: ${JSON.stringify(field.defaultValue)}`);
  }
  return parts.join('\u00A0· ') || '—';
}

function formatCachePolicy(cache: NonNullable<IExploredAction['cache']>): string {
  const parts: string[] = [];
  if (cache.client) parts.push(`client: ${cache.client.ttlSec}s${cache.client.swrSec ? ` (SWR ${cache.client.swrSec}s)` : ''}`);
  if (cache.server) parts.push(`server: ${cache.server.ttlSec}s`);
  return parts.join('\u00A0· ') || 'Configured';
}

function SchemaFieldsSection({ fields }: { readonly fields: readonly ISchemaFieldRow[] }): ReactElement {
  if (!fields.length) {
    return <p className="sa-detail__empty">No input parameters declared — accepts an empty JSON object.</p>;
  }
  return (
    <div className="sa-schema-table-wrap">
      <table className="sa-schema-table"
             aria-label="Input schema parameters"
             data-test-id="sa-detail-schema-table">
        <thead>
          <tr>
            <th>Field</th>
            <th>Type</th>
            <th>Required</th>
            <th>Values / Default</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => (
            <tr key={field.path}
                data-test-id="sa-detail-schema-row"
                data-field={field.path}>
              <td>
                <code className="sa-code"
                      style={field.depth > 0 ? { paddingLeft: `${field.depth * 12}px` } : undefined}>
                  {field.path}
                </code>
              </td>
              <td><code className="sa-code sa-code--muted">{field.type}</code></td>
              <td>
                <span className={`sa-chip ${field.required ? 'sa-chip--pending' : 'sa-chip--unavailable'}`}>
                  {field.required ? 'Required' : 'Optional'}
                </span>
              </td>
              <td><span className="sa-schema-values">{formatSchemaValues(field)}</span></td>
              <td><span className="sa-schema-desc">{field.description || '—'}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GrantsSummarySection({ action, manageHref }: {
  readonly action: IExploredAction;
  readonly manageHref: string;
}): ReactElement {
  const rows: readonly IActionGrantChip[] = [...action.allCapabilities, ...action.hostGrants];
  return (
    <div className="sa-detail__block">
      <div className="sa-detail__block-head">
        <h3 className="sa-detail__title">Capabilities &amp; host grants</h3>
        <Link className="sa-manage-link"
              href={manageHref}
              data-test-id="sa-manage-palette-link">
          {'Manage palette capabilities\u00A0→'}
        </Link>
      </div>
      <div className="sa-grants-table-wrap">
        <table className="sa-grants-table"
               aria-label="Action capabilities and host grants"
               data-test-id="sa-detail-grants-table">
          <thead>
            <tr>
              <th>Grant</th>
              <th>Scope</th>
              <th>Status</th>
              <th>Details</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((chip) => (
              <tr key={`${chip.kind}:${chip.name}`}
                  data-test-id="sa-detail-grant-row"
                  data-grant={chip.name}
                  data-status={chip.status}>
                <td><code className="sa-code">{chip.name}</code></td>
                <td>
                  <span className="sa-grant-scope">
                    {chip.kind === 'capability'
                      ? (chip.requested ? (chip.required ? 'Required capability' : 'Optional capability') : 'Declarative capability')
                      : chip.kind === 'publisher' ? 'Publisher grant' : 'Host runtime grant'}
                  </span>
                </td>
                <td>
                  <span className={`sa-chip sa-chip--${chip.status}`}>
                    {statusLabelOf(chip)}
                  </span>
                </td>
                <td><span className="sa-grant-reason">{chip.reason}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MetadataSection({ action }: { readonly action: IExploredAction }): ReactElement | null {
  const hasMeta = Boolean(action.permission || action.cache || action.provides.length || action.mcp);
  if (!hasMeta) return null;
  return (
    <div className="sa-detail__block"
         data-test-id="sa-detail-meta">
      <h3 className="sa-detail__title">Metadata &amp; integrations</h3>
      <dl className="wb-facts sa-meta-facts">
        {action.permission ? (
          <>
            <dt>Permission</dt>
            <dd>
              <code className="sa-code">{action.permission.name}</code>
              {action.permission.target ? ` (${action.permission.target})` : ''}
              {action.permission.title ? ` — ${action.permission.title}` : ''}
            </dd>
          </>
        ) : null}
        {action.cache ? (
          <>
            <dt>Cache policy</dt>
            <dd>{formatCachePolicy(action.cache)}</dd>
          </>
        ) : null}
        {action.mcp ? (
          <>
            <dt>MCP tool</dt>
            <dd>
              <code className="sa-code">{action.mcp.name}</code>
              {action.mcp.readOnly ? ' (read-only)' : ''}
              {action.mcp.description ? ` — ${action.mcp.description}` : ''}
            </dd>
          </>
        ) : null}
        {action.provides.length ? (
          <>
            <dt>Data Extension Points</dt>
            <dd className="sa-chip-list">
              {action.provides.map((point) => (
                <span key={point}
                      className="sa-chip sa-chip--ext">{`Ext: ${point}`}</span>
              ))}
            </dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}

/** Expandable read-only detail panel for a single server action row. */
export function ActionDetailsPanel({ action, base }: {
  readonly action: IExploredAction;
  readonly base: string;
}): ReactElement {
  const schema = useMemo(() => summarizeActionSchema(action.input), [action.input]);
  const manageHref = paletteManageHref(base, action.palette);

  return (
    <tr className="sa-detail-row"
        data-test-id="sa-detail-panel"
        data-action-id={action.id}>
      <td colSpan={3}
          className="sa-detail-cell">
        <div className="sa-detail">
          <div className="sa-detail__block">
            <h3 className="sa-detail__title">Endpoint</h3>
            <div className="sa-endpoint-row">
              <span className="sa-method">POST</span>
              <code className="sa-endpoint-url"
                    data-test-id="sa-detail-url">{action.url}</code>
              <CopyButton value={action.url}
                          label="Copy"
                          ariaLabel={`Copy endpoint URL for ${action.name}`}
                          testId="sa-copy-url" />
            </div>
            {action.route ? (
              <div className="sa-endpoint-row">
                <span className="sa-method sa-method--route">ROUTE</span>
                <code className="sa-endpoint-url"
                      data-test-id="sa-detail-route">{action.route}</code>
                <CopyButton value={action.route}
                            label="Copy"
                            ariaLabel={`Copy public route for ${action.name}`}
                            testId="sa-copy-route" />
              </div>
            ) : null}
          </div>

          <div className="sa-detail__split">
            <div className="sa-detail__block">
              <h3 className="sa-detail__title">Input parameters</h3>
              <SchemaFieldsSection fields={schema.fields} />
            </div>

            <div className="sa-detail__block">
              <div className="sa-detail__block-head">
                <h3 className="sa-detail__title">Example JSON payload</h3>
                <CopyButton value={schema.exampleJson}
                            label="Copy"
                            ariaLabel={`Copy example JSON for ${action.name}`}
                            testId="sa-copy-json" />
              </div>
              <pre className="sa-json-pre"
                   data-test-id="sa-detail-example-json"><code>{schema.exampleJson}</code></pre>
            </div>
          </div>

          <GrantsSummarySection action={action}
                                manageHref={manageHref} />
          <MetadataSection action={action} />
        </div>
      </td>
    </tr>
  );
}
