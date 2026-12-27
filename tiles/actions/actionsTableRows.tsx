// Table row components, filter chips, and icons for the Server actions explorer.
import type { KeyboardEvent, ReactElement, ReactNode } from 'react';
import { Link } from '@mosetta/react';
import { paletteManageHref } from './actionsModel';
import type { IExploredAction, IPaletteActionsGroup, ITileActionsGroup } from './actionsModel';

export function pluralizeCount(count: number, singular: string, plural: string): string {
  return `${count}\u00A0${count === 1 ? singular : plural}`;
}

function serverModeLabel(palette: IPaletteActionsGroup): string {
  if (palette.serverMode === 'remote') return `Remote (${palette.source})`;
  if (palette.serverMode === 'external') return `External (${palette.source})`;
  return palette.source === 'host' ? 'Host' : `Host (${palette.source})`;
}

export function ChevronIcon({ open }: { readonly open: boolean }): ReactElement {
  return (
    <svg className={`sa-chevron${open ? ' sa-chevron--open' : ''}`}
         viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <path d="M6 3.75L10.25 8 6 12.25"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function McpFilterIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <path d="M5 3.5v3M11 3.5v3M3.5 6.5h9v1.8a4.5 4.5 0 0 1-9 0V6.5zM8 12.8v1.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function ExtFilterIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <path d="M3 4.5h4v4H3zM9 7.5h4v4H9zM7 6.5h2.5v1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function SseFilterIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <path d="M2.5 8h2.5l1.5-3.5 3 7 1.5-3.5h2.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function ApprovalFilterIcon(): ReactElement {
  return (
    <svg viewBox="0 0 16 16"
         width={14}
         height={14}
         aria-hidden="true">
      <path d="M8 2.5L13.75 12.75H2.25L8 2.5zM8 6.25v3M8 10.75h.01"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round" />
    </svg>
  );
}

export function FilterChip({ active, icon, label, count, testId, onClick }: {
  readonly active: boolean;
  readonly icon: ReactNode;
  readonly label: string;
  readonly count?: number;
  readonly testId: string;
  readonly onClick: () => void;
}): ReactElement {
  return (
    <button type="button"
            className={`sa-filter-btn${active ? ' sa-filter-btn--active' : ''}`}
            aria-pressed={active}
            data-test-id={testId}
            onClick={onClick}>
      {icon}
      <span>{label}</span>
      {count !== undefined && count > 0 ? <span className="sa-filter-btn__count">{count}</span> : null}
    </button>
  );
}

export function PaletteGroupRow({ palette, expanded, base, onToggle }: {
  readonly palette: IPaletteActionsGroup;
  readonly expanded: boolean;
  readonly base: string;
  readonly onToggle: () => void;
}): ReactElement {
  return (
    <tr className="sa-group-row sa-group-row--palette"
        data-test-id="sa-palette-row"
        data-palette={palette.palette}
        data-expanded={expanded ? 'true' : 'false'}>
      <td className="sa-palette-cell">
        <button type="button"
                className="sa-group-toggle"
                aria-expanded={expanded}
                data-test-id="sa-palette-toggle"
                onClick={onToggle}>
          <ChevronIcon open={expanded} />
          <span className="sa-palette-name">{palette.palette}</span>
          {palette.version ? <span className="sa-palette-version">{`@${palette.version}`}</span> : null}
          <span className="sa-group-meta">
            {`${pluralizeCount(palette.tileCount, 'tile', 'tiles')}\u00A0· ${pluralizeCount(palette.actionCount, 'action', 'actions')}`}
          </span>
        </button>
      </td>
      <td className="sa-palette-integrations-cell">
        <div className="sa-chip-list">
          <span className="sa-chip sa-chip--unavailable">{serverModeLabel(palette)}</span>
        </div>
      </td>
      <td className="sa-palette-capabilities-cell">
        <div className="sa-chip-list">
          {palette.hostGrants.map((grant) => (
            <span key={`${grant.kind}:${grant.name}`}
                  className={`sa-chip sa-chip--${grant.status}`}
                  data-tooltip={grant.reason}
                  data-test-id="sa-palette-grant-chip"
                  data-grant={grant.name}
                  data-status={grant.status}>
              {grant.name}
            </span>
          ))}
          {palette.pendingCount > 0 ? (
            <Link className="sa-chip sa-chip--pending sa-chip--link"
                  href={paletteManageHref(base, palette.palette)}
                  data-test-id="sa-palette-pending-link">
              {`Approval required (${palette.pendingCount})\u00A0→`}
            </Link>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

export function TileGroupRow({ tile, expanded, onToggle }: {
  readonly tile: ITileActionsGroup;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}): ReactElement {
  return (
    <tr className="sa-group-row sa-group-row--tile"
        data-test-id="sa-tile-row"
        data-palette={tile.palette}
        data-tile={tile.tile}
        data-expanded={expanded ? 'true' : 'false'}>
      <td className="sa-tile-cell">
        <button type="button"
                className="sa-group-toggle"
                aria-expanded={expanded}
                data-test-id="sa-tile-toggle"
                onClick={onToggle}>
          <ChevronIcon open={expanded} />
          <span className="sa-tile-name">{tile.tile}</span>
          {!tile.hasUiComponent ? (
            <span className="sa-chip sa-chip--unavailable"
                  data-test-id="sa-tile-server-only">server-only</span>
          ) : null}
          <span className="sa-group-meta">{pluralizeCount(tile.actions.length, 'action', 'actions')}</span>
        </button>
      </td>
      <td className="sa-tile-integrations-cell" />
      <td className="sa-tile-capabilities-cell" />
    </tr>
  );
}

export function ActionRow({ action, expanded, onToggle }: {
  readonly action: IExploredAction;
  readonly expanded: boolean;
  readonly onToggle: () => void;
}): ReactElement {
  const rowHostGrants = action.hostGrants.filter((grant) => (
    grant.name === 'database' || grant.name === 'secrets' || grant.kind === 'publisher'
  ));
  const hasIntegrations = Boolean(action.mcp || action.provides.length || action.route || action.stream);
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onToggle();
    }
  };

  return (
    <tr className={`sa-action-row${expanded ? ' sa-action-row--open' : ''}`}
        tabIndex={0}
        aria-expanded={expanded}
        data-test-id="sa-action-row"
        data-palette={action.palette}
        data-tile={action.tile}
        data-action={action.name}
        onClick={onToggle}
        onKeyDown={onKeyDown}>
      <td className="sa-action-cell">
        <div className="sa-action-primary">
          <ChevronIcon open={expanded} />
          <div className="sa-action-text">
            <span className="sa-action-name">{action.name}</span>
            {action.description ? <span className="sa-action-desc">{action.description}</span> : null}
          </div>
        </div>
      </td>
      <td>
        {hasIntegrations ? (
          <div className="sa-chip-list">
            {action.mcp ? (
              <span className="sa-chip sa-chip--mcp"
                    data-test-id="sa-chip-mcp"
                    data-tooltip={action.mcp.description || `MCP tool: ${action.mcp.name}`}>
                {`MCP: ${action.mcp.name}${action.mcp.readOnly ? ' (read-only)' : ''}`}
              </span>
            ) : null}
            {action.provides.map((point) => (
              <span key={point}
                    className="sa-chip sa-chip--ext"
                    data-test-id="sa-chip-ext">{`Ext: ${point}`}</span>
            ))}
            {action.route ? (
              <span className="sa-chip sa-chip--route"
                    data-test-id="sa-chip-route">{`Route: ${action.route}`}</span>
            ) : null}
            {action.stream ? (
              <span className="sa-chip sa-chip--sse"
                    data-test-id="sa-chip-sse">SSE</span>
            ) : null}
          </div>
        ) : <span className="sa-muted-dash">—</span>}
      </td>
      <td>
        <div className="sa-chip-list">
          {action.capabilities.length > 0 ? action.capabilities.map((cap) => (
            <span key={cap.name}
                  className={`sa-chip sa-chip--${cap.status}`}
                  data-tooltip={cap.reason}
                  data-test-id="sa-cap-chip"
                  data-capability={cap.name}
                  data-status={cap.status}>
              {cap.name}
            </span>
          )) : (
            <span className="sa-chip sa-chip--unavailable"
                  data-test-id="sa-cap-chip"
                  data-capability="none"
                  data-status="unavailable">
              No capabilities
            </span>
          )}
          {rowHostGrants.map((grant) => (
            <span key={`${grant.kind}:${grant.name}`}
                  className={`sa-chip sa-chip--${grant.status}`}
                  data-tooltip={grant.reason}
                  data-test-id="sa-host-grant-chip"
                  data-grant={grant.name}
                  data-status={grant.status}>
              {grant.name}
            </span>
          ))}
        </div>
      </td>
    </tr>
  );
}
