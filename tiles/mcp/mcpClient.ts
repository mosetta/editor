// HTTP client for the built-in site MCP catalog and project_mcp_overrides endpoints.
import { EditorRequestError } from '../../src/errors';

export const MCP_CATALOG_PATH = '/__mosetta__/mcp/catalog';
export const MCP_OVERRIDES_PATH = '/__mosetta__/mcp/overrides';

export type TMcpCapabilityStatus = 'granted' | 'needs-consent' | 'denied' | 'none';

export interface IMcpToolCatalogEntry {
  readonly actionKey: string;
  readonly moduleId: string;
  readonly tile: string;
  readonly actionName: string;
  readonly name: string;
  readonly description: string;
  readonly readOnly: boolean;
  readonly kind: 'mcp' | 'builtin';
  readonly enabled: boolean;
  readonly effectiveEnabled: boolean;
  readonly capabilities: readonly string[];
  readonly capabilityStatus: TMcpCapabilityStatus;
  readonly missingCapabilities: readonly string[];
}

export interface IMcpPaletteCatalogEntry {
  readonly palette: string;
  readonly version: string;
  readonly source: string;
  readonly external: boolean;
  readonly builtin: boolean;
  readonly enabled: boolean;
  readonly distributionDisabled: boolean;
  readonly capabilityStatus: TMcpCapabilityStatus;
  readonly missingCapabilities: readonly string[];
  readonly tools: readonly IMcpToolCatalogEntry[];
}

export interface IMcpCatalogSnapshot {
  readonly endpointUrl: string;
  readonly canManage: boolean;
  readonly palettes: readonly IMcpPaletteCatalogEntry[];
}

export interface IMcpOverrideMutation {
  readonly palette: string;
  readonly source: string;
  readonly actionKey: string;
  readonly enabled: boolean;
}

export interface IMcpOverrideResponse {
  readonly ok: boolean;
  readonly override: IMcpOverrideMutation & { readonly updatedAt?: string };
}

export interface IMcpSettingsClient {
  readCatalog(signal?: AbortSignal): Promise<IMcpCatalogSnapshot>;
  setOverride(input: IMcpOverrideMutation): Promise<IMcpOverrideResponse>;
}

async function parseError(response: Response, fallback: string): Promise<EditorRequestError> {
  const traceId = response.headers.get('x-mosetta-trace-id') ?? undefined;
  const body = await response.json().catch(() => null) as { error?: { message?: string; code?: string } } | null;
  const message = body?.error?.message ?? `${fallback} (${response.status})`;
  return new EditorRequestError(message, response.status, traceId ? { traceId } : undefined);
}

/** Browser client for `/__mosetta__/mcp/catalog` and `/__mosetta__/mcp/overrides`. */
export class McpSettingsClient implements IMcpSettingsClient {
  constructor(private readonly fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {}

  async readCatalog(signal?: AbortSignal): Promise<IMcpCatalogSnapshot> {
    const response = await this.fetchImpl(MCP_CATALOG_PATH, {
      method: 'GET',
      headers: { accept: 'application/json' },
      credentials: 'same-origin',
      signal,
    });
    if (!response.ok) throw await parseError(response, 'Could not load MCP settings');
    return await response.json() as IMcpCatalogSnapshot;
  }

  async setOverride(input: IMcpOverrideMutation): Promise<IMcpOverrideResponse> {
    const response = await this.fetchImpl(MCP_OVERRIDES_PATH, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(input),
    });
    if (!response.ok) throw await parseError(response, 'Could not update MCP setting');
    return await response.json() as IMcpOverrideResponse;
  }
}
