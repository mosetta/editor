// Pure filtering, summary, snippet, and optimistic state projection for the Workbench MCP tab.
import type {
  IMcpCatalogSnapshot,
  IMcpOverrideMutation,
  IMcpPaletteCatalogEntry,
  IMcpToolCatalogEntry,
} from './mcpClient';

export interface IMcpFilter {
  readonly query: string;
  readonly readOnlyOnly: boolean;
  readonly disabledOnly: boolean;
  readonly needsAttentionOnly: boolean;
}

export const EMPTY_MCP_FILTER: IMcpFilter = {
  query: '',
  readOnlyOnly: false,
  disabledOnly: false,
  needsAttentionOnly: false,
};

export interface IMcpSummary {
  readonly totalPalettes: number;
  readonly totalTools: number;
  readonly activeTools: number;
  readonly readOnlyTools: number;
  readonly attentionTools: number;
}

export interface IFilteredMcpCatalog {
  readonly palettes: readonly IMcpPaletteCatalogEntry[];
  readonly totalTools: number;
  readonly matchedTools: number;
  readonly summary: IMcpSummary;
}

function toolMatchesQuery(palette: IMcpPaletteCatalogEntry, tool: IMcpToolCatalogEntry, term: string): boolean {
  if (!term) return true;
  return tool.name.toLowerCase().includes(term)
    || tool.description.toLowerCase().includes(term)
    || tool.tile.toLowerCase().includes(term)
    || tool.actionName.toLowerCase().includes(term)
    || tool.actionKey.toLowerCase().includes(term)
    || palette.palette.toLowerCase().includes(term);
}

function toolNeedsAttention(tool: IMcpToolCatalogEntry): boolean {
  return tool.capabilityStatus === 'needs-consent' || tool.capabilityStatus === 'denied';
}

function toolMatchesFilters(palette: IMcpPaletteCatalogEntry, tool: IMcpToolCatalogEntry, filter: IMcpFilter, term: string): boolean {
  if (!toolMatchesQuery(palette, tool, term)) return false;
  if (filter.readOnlyOnly && !tool.readOnly) return false;
  if (filter.disabledOnly && (palette.enabled && tool.enabled && !palette.distributionDisabled)) return false;
  if (filter.needsAttentionOnly && !toolNeedsAttention(tool)) return false;
  return true;
}

/** Pure domain helpers for the `/workbench/mcp` catalog view. */
export class McpCatalogModel {
  static pluralize(count: number, singular: string, plural: string): string {
    return `${count}\u00A0${count === 1 ? singular : plural}`;
  }

  static summarize(palettes: readonly IMcpPaletteCatalogEntry[]): IMcpSummary {
    let totalTools = 0;
    let activeTools = 0;
    let readOnlyTools = 0;
    let attentionTools = 0;
    for (const palette of palettes) {
      for (const tool of palette.tools) {
        totalTools += 1;
        if (tool.effectiveEnabled) activeTools += 1;
        if (tool.readOnly) readOnlyTools += 1;
        if (toolNeedsAttention(tool)) attentionTools += 1;
      }
    }
    return { totalPalettes: palettes.length, totalTools, activeTools, readOnlyTools, attentionTools };
  }

  static filter(palettes: readonly IMcpPaletteCatalogEntry[], filter: IMcpFilter): IFilteredMcpCatalog {
    const term = filter.query.trim().toLowerCase();
    const summary = McpCatalogModel.summarize(palettes);
    const out: IMcpPaletteCatalogEntry[] = [];
    let matchedTools = 0;
    for (const palette of palettes) {
      const tools = palette.tools.filter((tool) => toolMatchesFilters(palette, tool, filter, term));
      if (!tools.length) continue;
      matchedTools += tools.length;
      out.push({ ...palette, tools });
    }
    return { palettes: out, totalTools: summary.totalTools, matchedTools, summary };
  }

  static hasActiveFilter(filter: IMcpFilter): boolean {
    return Boolean(filter.query.trim() || filter.readOnlyOnly || filter.disabledOnly || filter.needsAttentionOnly);
  }

  static applyOverride(snapshot: IMcpCatalogSnapshot, input: IMcpOverrideMutation): IMcpCatalogSnapshot {
    const palettes = snapshot.palettes.map((palette): IMcpPaletteCatalogEntry => {
      if (palette.palette !== input.palette || palette.source !== input.source) return palette;
      const paletteEnabled = input.actionKey === '' ? input.enabled : palette.enabled;
      const tools = palette.tools.map((tool): IMcpToolCatalogEntry => {
        const actionEnabled = input.actionKey !== '' && tool.actionKey === input.actionKey ? input.enabled : tool.enabled;
        const capAllowed = tool.capabilityStatus !== 'needs-consent' && tool.capabilityStatus !== 'denied';
        return {
          ...tool,
          enabled: actionEnabled,
          effectiveEnabled: !palette.distributionDisabled && paletteEnabled && actionEnabled && capAllowed,
        };
      });
      return { ...palette, enabled: paletteEnabled, tools };
    });
    return { ...snapshot, palettes };
  }

  static siteSlugOf(endpointUrl: string): string {
    try {
      const host = new URL(endpointUrl).hostname;
      if (host === 'localhost' || /^\d+(?:\.\d+){3}$/.test(host) || host.includes(':')) return 'mosetta-site';
      const raw = host.split('.')[0] || 'mosetta-site';
      const cleaned = raw.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
      return cleaned || 'mosetta-site';
    } catch {
      // fallback: non-URL endpoint string falls back to a safe CLI server name
      return 'mosetta-site';
    }
  }

  static claudeCliCommand(endpointUrl: string): string {
    return `claude mcp add --transport http ${McpCatalogModel.siteSlugOf(endpointUrl)} ${endpointUrl}`;
  }

  static codexCliCommand(endpointUrl: string): string {
    return `codex mcp add ${McpCatalogModel.siteSlugOf(endpointUrl)} --url ${endpointUrl}`;
  }

  static cursorJsonConfig(endpointUrl: string): string {
    const slug = McpCatalogModel.siteSlugOf(endpointUrl);
    return JSON.stringify({
      mcpServers: {
        [slug]: {
          url: endpointUrl,
        },
      },
    }, null, 2);
  }

  static genericHttpSnippet(endpointUrl: string): string {
    return [
      `POST ${endpointUrl}`,
      'Content-Type: application/json',
      'Accept: application/json, text/event-stream',
      'Authorization: Bearer <YOUR_API_KEY>',
    ].join('\n');
  }

  static paletteKey(palette: Pick<IMcpPaletteCatalogEntry, 'source' | 'palette'>): string {
    return `${palette.source}:${palette.palette}`;
  }

  static overrideLockKey(input: Pick<IMcpOverrideMutation, 'source' | 'palette' | 'actionKey'>): string {
    return `${input.source}:${input.palette}:${input.actionKey || '*'}`;
  }

  static paletteCapabilitiesHref(base: string, palette: string): string {
    const root = base === '/' ? '' : base;
    const encodedPath = palette.split('/').map((segment) => encodeURIComponent(segment).replace(/^%40/, '@')).join('/');
    return `${root}/palettes/${encodedPath}?tab=capabilities`;
  }
}
