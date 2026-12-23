// Mirrors @mosetta/app-kit/install contract until mosetta PR publishes @mosetta/app-kit@stage.
export const WELL_KNOWN_CATALOG_PATH = '/.well-known/mosetta-catalog.json';

const PRIVATE_IPV4_RE = /^(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.)/;
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.docker.internal'];
const RESERVED_SUBDOMAINS = new Set(['code', 'platform', 'api', 'auth', 'cdn', 'idp', 'www']);
const PACKAGE_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const VERSION_RE = /^\d{1,8}\.\d{1,8}\.\d{1,8}(?:-[0-9A-Za-z.-]{1,48})?$/;

export interface IInstallDeepLinkOptions {
  readonly allowLocalhost?: boolean;
}

export interface IParsedInstallLink {
  readonly kind: 'from' | 'catalog';
  readonly from?: string;
  readonly catalog?: string;
  readonly palette?: string;
  readonly version?: string;
}

export type TInstallLinkParseResult
  = | { readonly ok: true; readonly link: IParsedInstallLink }
    | { readonly ok: false; readonly code: string; readonly message: string };

export interface IDiscoveredCatalogTarget {
  readonly catalogUrl: string;
  readonly selectedPalette?: string;
  readonly selectedVersion?: string;
}

export type TDiscoverCatalogTargetResult
  = | { readonly ok: true; readonly target: IDiscoveredCatalogTarget }
    | { readonly ok: false; readonly code: string; readonly message: string };

function normalizedHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '');
}

export function isLocalhostHost(hostname: string): boolean {
  const lower = normalizedHost(hostname);
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '::1' || lower.endsWith('.localhost');
}

function isPrivateHost(hostname: string): boolean {
  const lower = normalizedHost(hostname);
  if (!lower || lower === 'localhost' || lower === '::' || lower === '::1') return true;
  if (BLOCKED_SUFFIXES.some((suffix) => lower.endsWith(suffix))) return true;
  if (lower.includes(':')) return lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('::ffff:');
  if (!lower.includes('.')) return true;
  return PRIVATE_IPV4_RE.test(lower);
}

export function isValidPaletteName(value: string): boolean {
  return value.length > 0 && value.length <= 128 && !value.includes('..') && PACKAGE_NAME_RE.test(value);
}

export function isValidReleaseVersion(value: string): boolean {
  return value.length > 0 && value.length <= 64 && VERSION_RE.test(value);
}

function parseAbsoluteUrl(raw: string, options: IInstallDeepLinkOptions): { readonly ok: true; readonly parsed: URL } | { readonly ok: false; readonly code: string; readonly message: string } {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('/') || trimmed.startsWith('\\') || /[\r\n\t\0]/.test(trimmed)) {
    return { ok: false, code: 'INVALID_URL', message: 'Enter an absolute https:// URL.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, code: 'INVALID_URL', message: 'Enter a valid https:// URL.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, code: 'INVALID_URL', message: 'Install URL must not include embedded credentials.' };
  }
  const allowDevLoopback = options.allowLocalhost === true && isLocalhostHost(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(allowDevLoopback && parsed.protocol === 'http:')) {
    return { ok: false, code: 'INSECURE_URL', message: 'Install URL must use https://.' };
  }
  if (!allowDevLoopback && isPrivateHost(parsed.hostname)) {
    return { ok: false, code: 'PRIVATE_HOST', message: 'Private and local network addresses are not allowed.' };
  }
  return { ok: true, parsed };
}

export function normalizeCatalogBaseUrl(raw: string, options: IInstallDeepLinkOptions = {}): { readonly ok: true; readonly url: string } | { readonly ok: false; readonly code: string; readonly message: string } {
  const checked = parseAbsoluteUrl(raw, options);
  if (!checked.ok) return checked;
  const { parsed } = checked;
  const rawPath = raw.trim().slice(raw.trim().indexOf(parsed.host) + parsed.host.length).split(/[?#]/, 1)[0] ?? '';
  if (rawPath.includes('%') || parsed.pathname.includes('%') || rawPath.split('/').includes('..')) {
    return { ok: false, code: 'INVALID_URL', message: 'Catalog URL path must not contain traversal or percent-encoding.' };
  }
  parsed.search = '';
  parsed.hash = '';
  if (parsed.pathname.endsWith('/index.json')) parsed.pathname = parsed.pathname.slice(0, -'index.json'.length);
  if (!parsed.pathname.endsWith('/')) parsed.pathname = `${parsed.pathname}/`;
  return { ok: true, url: parsed.toString() };
}

export function hasInstallDeepLinkQuery(search: string): boolean {
  const params = new URLSearchParams(search);
  const catalog = params.get('catalog')?.trim() ?? '';
  const from = params.get('from')?.trim() ?? '';
  return Boolean(from || (catalog && catalog !== '1'));
}

export function parseInstallDeepLink(search: string, options: IInstallDeepLinkOptions = {}): TInstallLinkParseResult {
  const params = new URLSearchParams(search);
  const rawFrom = params.get('from')?.trim() ?? '';
  const catalogParam = params.get('catalog')?.trim() ?? '';
  const legacyUrl = catalogParam === '1' ? (params.get('url')?.trim() ?? '') : '';
  const rawCatalog = catalogParam && catalogParam !== '1' ? catalogParam : legacyUrl;
  if (!rawFrom && !rawCatalog) {
    return { ok: false, code: 'MISSING_SOURCE', message: 'Provide a source project (?from=https://...) or catalog URL (?catalog=https://...).' };
  }
  const rawPalette = params.get('palette')?.trim() ?? '';
  if (rawPalette && !isValidPaletteName(rawPalette)) {
    return { ok: false, code: 'INVALID_PALETTE', message: 'Invalid palette package name.' };
  }
  const rawVersion = params.get('version')?.trim() ?? '';
  if (rawVersion && !isValidReleaseVersion(rawVersion)) {
    return { ok: false, code: 'INVALID_VERSION', message: 'Invalid release version.' };
  }
  let from: string | undefined;
  if (rawFrom) {
    const valid = parseAbsoluteUrl(rawFrom, options);
    if (!valid.ok) return valid;
    from = valid.parsed.origin;
  }
  let catalog: string | undefined;
  if (rawCatalog) {
    const valid = normalizeCatalogBaseUrl(rawCatalog, options);
    if (!valid.ok) return valid;
    catalog = valid.url;
  }
  return {
    ok: true,
    link: {
      kind: catalog ? 'catalog' : 'from',
      ...(from ? { from } : {}),
      ...(catalog ? { catalog } : {}),
      ...(rawPalette ? { palette: rawPalette } : {}),
      ...(rawVersion ? { version: rawVersion } : {}),
    },
  };
}

export function deriveProjectCatalogUrl(fromOrigin: string): string | null {
  try {
    const parsed = new URL(fromOrigin);
    const labels = parsed.hostname.toLowerCase().split('.');
    if (labels.length < 3) return null;
    const [subdomain, ...rest] = labels;
    if (!subdomain || RESERVED_SUBDOMAINS.has(subdomain) || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(subdomain)) return null;
    const port = parsed.port ? `:${parsed.port}` : '';
    return `${parsed.protocol}//code.${rest.join('.')}${port}/projects/${subdomain}/`;
  } catch {
    return null;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** Read-only discovery of a project's catalog URL from `/.well-known/mosetta-catalog.json` or subdomain convention. */
export async function resolveInstallCatalogTarget(
  link: IParsedInstallLink,
  options: IInstallDeepLinkOptions & { readonly fetchImpl?: typeof fetch; readonly signal?: AbortSignal } = {},
): Promise<TDiscoverCatalogTargetResult> {
  if (link.catalog) {
    return {
      ok: true,
      target: {
        catalogUrl: link.catalog,
        ...(link.palette ? { selectedPalette: link.palette } : {}),
        ...(link.version ? { selectedVersion: link.version } : {}),
      },
    };
  }
  if (!link.from) {
    return { ok: false, code: 'INVALID_SOURCE', message: 'Could not determine a catalog URL for this install link.' };
  }
  const fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  let discoveredPalette: string | undefined;
  let catalogUrl: string | null = null;
  try {
    const res = await fetchImpl(`${link.from}${WELL_KNOWN_CATALOG_PATH}`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: options.signal,
    });
    if (res.ok) {
      const doc = asRecord(await res.json().catch(() => null));
      if (doc?.version === 1 && typeof doc.catalog === 'string') {
        const normalized = normalizeCatalogBaseUrl(doc.catalog, options);
        if (normalized.ok) {
          catalogUrl = normalized.url;
          if (typeof doc.palette === 'string' && isValidPaletteName(doc.palette)) {
            discoveredPalette = doc.palette;
          }
        }
      }
    } else {
      await res.body?.cancel();
    }
  } catch {
    // fallback to subdomain derivation when the well-known endpoint is absent or blocked by CORS
  }
  if (!catalogUrl) catalogUrl = deriveProjectCatalogUrl(link.from);
  if (!catalogUrl) {
    return { ok: false, code: 'INVALID_SOURCE', message: 'Could not discover a palette catalog from this project URL.' };
  }
  return {
    ok: true,
    target: {
      catalogUrl,
      ...(link.palette ?? discoveredPalette ? { selectedPalette: link.palette ?? discoveredPalette } : {}),
      ...(link.version ? { selectedVersion: link.version } : {}),
    },
  };
}
