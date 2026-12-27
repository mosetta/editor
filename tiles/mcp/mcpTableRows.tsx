// Palette group header and individual MCP tool table rows for the Workbench MCP tab.
import type { ReactElement } from 'react';
import { Link } from '@mosetta/react';
import { Badge, StatusPill, Switch } from '@mosetta/ui';
import type { TBadgeTone } from '@mosetta/ui';
import type { IMcpPaletteCatalogEntry, IMcpToolCatalogEntry, TMcpCapabilityStatus } from './mcpClient';
import { McpCatalogModel } from './mcpModel';

function ChevronIcon({ open }: { readonly open: boolean }): ReactElement {
  return (
    <svg className={`mcp-chevron${open ? ' mcp-chevron--open' : ''}`}
         width={14}
         height={14}
         viewBox="0 0 16 16"
         fill="none"
         stroke="currentColor"
         strokeWidth={1.6}
         strokeLinecap="round"
         strokeLinejoin="round"
         aria-hidden="true">
      <path d="M6 3.5L10.5 8L6 12.5" />
    </svg>
  );
}

interface ICapabilityDisplay {
  readonly tone: TBadgeTone;
  readonly label: string;
  readonly tooltip: string;
}

function capabilityDisplayOf(
  status: TMcpCapabilityStatus,
  capabilities: readonly string[],
  missing: readonly string[],
): ICapabilityDisplay {
  if (status === 'needs-consent') {
    const list = missing.length ? missing.join(', ') : 'server approval';
    return {
      tone: 'warn',
      label: 'Approval needed',
      tooltip: `Requires owner approval in Tile palettes: ${list}`,
    };
  }
  if (status === 'denied') {
    const list = missing.length ? missing.join(', ') : 'capability grant';
    return {
      tone: 'danger',
      label: 'Capabilities denied',
      tooltip: `Blocked until granted in Tile palettes: ${list}`,
    };
  }
  if (status === 'granted') {
    const list = capabilities.length ? capabilities.join(', ') : 'host grants';
    return {
      tone: 'ok',
      label: 'Capabilities granted',
      tooltip: `All required capabilities are granted: ${list}`,
    };
  }
  return {
    tone: 'neutral',
    label: 'No extra grants',
    tooltip: 'This action requires no privileged host capabilities',
  };
}

function McpCapabilityStatus({
  status,
  capabilities,
  missing,
  testId,
}: {
  readonly status: TMcpCapabilityStatus;
  readonly capabilities: readonly string[];
  readonly missing: readonly string[];
  readonly testId?: string;
}): ReactElement {
  const display = capabilityDisplayOf(status, capabilities, missing);
  return (
    <StatusPill tone={display.tone}
                size="sm"
                data-tooltip={display.tooltip}
                testId={testId}>
      {display.label}
    </StatusPill>
  );
}

export interface IMcpPaletteGroupRowProps {
  readonly palette: IMcpPaletteCatalogEntry;
  readonly expanded: boolean;
  readonly base: string;
  readonly canManage: boolean;
  readonly busy: boolean;
  readonly onToggleExpand: () => void;
  readonly onToggleEnabled: (enabled: boolean) => void;
}

/** Level 1 collapsible palette group row with palette-level MCP Switch. */
export function McpPaletteGroupRow({
  palette,
  expanded,
  base,
  canManage,
  busy,
  onToggleExpand,
  onToggleEnabled,
}: IMcpPaletteGroupRowProps): ReactElement {
  const activeCount = palette.tools.filter((tool) => tool.effectiveEnabled).length;
  const totalCount = palette.tools.length;
  const needsManageLink = palette.capabilityStatus === 'needs-consent' || palette.capabilityStatus === 'denied';
  const switchDisabled = !canManage || busy || palette.distributionDisabled;
  const switchTooltip = palette.distributionDisabled
    ? 'Palette is disabled in Tile palettes'
    : !canManage
      ? 'Only a project owner or manager can change MCP settings'
      : palette.enabled
        ? `Disable all MCP tools from ${palette.palette}`
        : `Enable MCP tools from ${palette.palette}`;

  return (
    <tr className={`mcp-group-row${!palette.enabled || palette.distributionDisabled ? ' mcp-group-row--off' : ''}`}
        data-test-id={`mcp-palette-${palette.palette}`}
        data-expanded={expanded ? 'true' : 'false'}
        data-frozen={busy ? 'true' : undefined}
        aria-busy={busy || undefined}>
      <td className="mcp-group-tool-cell">
        <button type="button"
                className="mcp-group-toggle"
                aria-expanded={expanded}
                data-test-id={`mcp-palette-toggle-${palette.palette}`}
                onClick={onToggleExpand}>
          <ChevronIcon open={expanded} />
          <span className="mcp-palette-name">{palette.palette}</span>
          {palette.version ? <span className="mcp-palette-version">{`v${palette.version}`}</span> : null}
          {palette.builtin ? <Badge tone="accent" size="sm">Built-in</Badge> : null}
          {palette.external ? <Badge tone="neutral" size="sm">External</Badge> : null}
          {palette.distributionDisabled ? <Badge tone="warn" size="sm">Palette disabled</Badge> : null}
          <span className="mcp-group-meta">
            {`${activeCount}/${totalCount}\u00A0active`}
          </span>
        </button>
      </td>
      <td className="mcp-group-source-cell" />
      <td className="mcp-group-cap-cell">
        <div className="mcp-cap-cell">
          <McpCapabilityStatus status={palette.capabilityStatus}
                               capabilities={[]}
                               missing={palette.missingCapabilities}
                               testId={`mcp-palette-cap-${palette.palette}`} />
          {needsManageLink ? (
            <Link className="mcp-manage-link"
                  href={McpCatalogModel.paletteCapabilitiesHref(base, palette.palette)}
                  data-test-id={`mcp-manage-cap-${palette.palette}`}>
              Manage capabilities
            </Link>
          ) : null}
        </div>
      </td>
      <td className="mcp-col-toggle">
        <span className="mcp-switch-slot"
              data-tooltip={switchTooltip}>
          <Switch checked={palette.enabled && !palette.distributionDisabled}
                  disabled={switchDisabled}
                  size="sm"
                  ariaLabel={`Toggle MCP tools for palette ${palette.palette}`}
                  testId={`mcp-palette-switch-${palette.palette}`}
                  onCheckedChange={onToggleEnabled} />
        </span>
      </td>
    </tr>
  );
}

export interface IMcpToolRowProps {
  readonly palette: IMcpPaletteCatalogEntry;
  readonly tool: IMcpToolCatalogEntry;
  readonly canManage: boolean;
  readonly busy: boolean;
  readonly onToggleEnabled: (enabled: boolean) => void;
}

/** Individual MCP tool row under its palette group with readOnly badge, capability status, and Switch. */
export function McpToolRow({
  palette,
  tool,
  canManage,
  busy,
  onToggleEnabled,
}: IMcpToolRowProps): ReactElement {
  const inheritedOff = !palette.enabled || palette.distributionDisabled;
  const switchDisabled = !canManage || busy || inheritedOff;
  const switchTooltip = palette.distributionDisabled
    ? 'Palette is disabled in Tile palettes'
    : !palette.enabled
      ? `Enable ${palette.palette} above to expose this tool`
      : !canManage
        ? 'Only a project owner or manager can change MCP settings'
        : tool.enabled
          ? `Hide ${tool.name} from /mcp`
          : `Expose ${tool.name} on /mcp`;

  return (
    <tr className={`mcp-tool-row${inheritedOff || !tool.enabled ? ' mcp-tool-row--dimmed' : ''}`}
        data-test-id={`mcp-tool-${tool.name}`}
        data-action-key={tool.actionKey}
        data-frozen={busy ? 'true' : undefined}
        aria-busy={busy || undefined}>
      <td className="mcp-tool-cell">
        <div className="mcp-tool-head">
          <code className="mcp-tool-name">{tool.name}</code>
          {tool.readOnly ? (
            <Badge tone="accent"
                   size="sm"
                   testId={`mcp-tool-readonly-${tool.name}`}>
              readOnly
            </Badge>
          ) : null}
        </div>
        {tool.description ? <div className="mcp-tool-desc">{tool.description}</div> : null}
      </td>
      <td>
        <span className="mcp-source-chip"
              title={tool.moduleId}>
          {`${tool.tile}.${tool.actionName}`}
        </span>
      </td>
      <td className="mcp-tool-cap-cell">
        <div className="mcp-cap-cell">
          <McpCapabilityStatus status={tool.capabilityStatus}
                               capabilities={tool.capabilities}
                               missing={tool.missingCapabilities}
                               testId={`mcp-tool-cap-${tool.name}`} />
        </div>
      </td>
      <td className="mcp-col-toggle">
        <span className="mcp-switch-slot"
              data-tooltip={switchTooltip}>
          <Switch checked={tool.enabled}
                  disabled={switchDisabled}
                  size="sm"
                  ariaLabel={`Toggle MCP tool ${tool.name}`}
                  testId={`mcp-tool-switch-${tool.name}`}
                  onCheckedChange={onToggleEnabled} />
        </span>
      </td>
    </tr>
  );
}
