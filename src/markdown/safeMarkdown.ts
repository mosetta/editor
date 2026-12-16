// Pure, zero-HTML Markdown parser and URL sanitizer for first-party Workbench surfaces.
// Never interprets raw HTML; links are restricted strictly to normalized http/https URLs.

export type TMarkdownInline
  = | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'code'; readonly text: string }
  | { readonly kind: 'strong'; readonly children: readonly TMarkdownInline[] }
  | { readonly kind: 'em'; readonly children: readonly TMarkdownInline[] }
  | { readonly kind: 'del'; readonly children: readonly TMarkdownInline[] }
  | { readonly kind: 'link'; readonly href: string; readonly label: string }
  | { readonly kind: 'break' };

export type TMarkdownBlock
  = | { readonly kind: 'heading'; readonly level: 1 | 2 | 3 | 4 | 5 | 6; readonly children: readonly TMarkdownInline[] }
  | { readonly kind: 'paragraph'; readonly children: readonly TMarkdownInline[] }
  | { readonly kind: 'list'; readonly ordered: boolean; readonly items: readonly (readonly TMarkdownInline[])[] }
  | { readonly kind: 'quote'; readonly lines: readonly (readonly TMarkdownInline[])[] }
  | { readonly kind: 'code'; readonly language: string | null; readonly code: string }
  | { readonly kind: 'hr' };

const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;
const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*$/;
const FENCE_RE = /^(`{3,}|~{3,})\s*([A-Za-z0-9_+-]*)\s*$/;
const HR_RE = /^(?:-\s*){3,}$|^(?:\*\s*){3,}$|^(?:_\s*){3,}$/;
const UL_RE = /^\s*[-*+]\s+(.*)$/;
const OL_RE = /^\s*\d+\.\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;
const AUTOLINK_RE = /^https?:\/\/[^\s<>()]+/;
const TRAILING_PUNCT_RE = /[.,;:!?]+$/;
const INLINE_SPECIAL_RE = /[`[*_~]|https?:\/\//;

function sanitizeLinkHref(raw: string): string | null {
  const cleaned = raw.trim();
  if (!cleaned || CONTROL_CHARS_RE.test(cleaned)) return null;
  if (cleaned.startsWith('//')) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname) return null;
    return parsed.href;
  } catch {
    // fallback: relative, malformed, or non-http(s) URLs are rejected
    return null;
  }
}

function findClosingDelimiter(input: string, from: number, delimiter: string): number {
  const index = input.indexOf(delimiter, from);
  if (index === -1 || index === from) return -1;
  return index;
}

function parseLinkToken(input: string, start: number): { readonly token: TMarkdownInline; readonly next: number } | null {
  const closeBracket = input.indexOf(']', start + 1);
  if (closeBracket === -1 || input[closeBracket + 1] !== '(') return null;
  const closeParen = input.indexOf(')', closeBracket + 2);
  if (closeParen === -1) return null;
  const label = input.slice(start + 1, closeBracket).trim();
  const rawHref = input.slice(closeBracket + 2, closeParen);
  const href = sanitizeLinkHref(rawHref);
  if (!href) {
    return { token: { kind: 'text', text: label || rawHref.trim() }, next: closeParen + 1 };
  }
  return { token: { kind: 'link', href, label: label || href }, next: closeParen + 1 };
}

function parseDelimitedToken(
  input: string,
  start: number,
  depth: number,
): { readonly token: TMarkdownInline; readonly next: number } | null {
  if (depth >= 4) return null;
  const pairs: readonly [string, 'strong' | 'em' | 'del'][] = [
    ['**', 'strong'],
    ['__', 'strong'],
    ['~~', 'del'],
    ['*', 'em'],
    ['_', 'em'],
  ];
  for (const [marker, kind] of pairs) {
    if (!input.startsWith(marker, start)) continue;
    const end = findClosingDelimiter(input, start + marker.length, marker);
    if (end === -1) continue;
    const inner = input.slice(start + marker.length, end);
    if (!inner.trim()) continue;
    return { token: { kind, children: parseInline(inner, depth + 1) }, next: end + marker.length };
  }
  return null;
}

function parseInlineCode(input: string, start: number): { readonly token: TMarkdownInline; readonly next: number } | null {
  const end = input.indexOf('`', start + 1);
  if (end === -1) return null;
  return { token: { kind: 'code', text: input.slice(start + 1, end) }, next: end + 1 };
}

function parseAutolink(input: string, start: number): { readonly token: TMarkdownInline; readonly next: number } | null {
  const match = AUTOLINK_RE.exec(input.slice(start));
  if (!match) return null;
  const raw = match[0].replace(TRAILING_PUNCT_RE, '');
  const href = sanitizeLinkHref(raw);
  if (!href) return null;
  return { token: { kind: 'link', href, label: raw }, next: start + raw.length };
}

function pushText(tokens: TMarkdownInline[], text: string): void {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last?.kind === 'text') {
    tokens[tokens.length - 1] = { kind: 'text', text: last.text + text };
  } else {
    tokens.push({ kind: 'text', text });
  }
}

function parseInline(input: string, depth = 0): readonly TMarkdownInline[] {
  const tokens: TMarkdownInline[] = [];
  let cursor = 0;
  while (cursor < input.length) {
    const ch = input[cursor];
    let matched: { readonly token: TMarkdownInline; readonly next: number } | null = null;
    if (ch === '`') matched = parseInlineCode(input, cursor);
    else if (ch === '[') matched = parseLinkToken(input, cursor);
    else if (ch === 'h' && (input.startsWith('http://', cursor) || input.startsWith('https://', cursor))) {
      matched = parseAutolink(input, cursor);
    } else if (ch === '*' || ch === '_' || ch === '~') {
      matched = parseDelimitedToken(input, cursor, depth);
    }
    if (matched) {
      tokens.push(matched.token);
      cursor = matched.next;
      continue;
    }
    const rest = input.slice(cursor + 1);
    const nextSpecial = rest.search(INLINE_SPECIAL_RE);
    const advance = nextSpecial === -1 ? input.length : cursor + 1 + nextSpecial;
    pushText(tokens, input.slice(cursor, advance));
    cursor = advance;
  }
  return tokens;
}

function isBlockBoundary(line: string): boolean {
  const trimmed = line.trim();
  return !trimmed
    || FENCE_RE.test(trimmed)
    || HEADING_RE.test(trimmed)
    || HR_RE.test(trimmed)
    || UL_RE.test(line)
    || OL_RE.test(line)
    || QUOTE_RE.test(line);
}

function readFencedCode(lines: readonly string[], start: number): { readonly block: TMarkdownBlock; readonly next: number } {
  const opening = FENCE_RE.exec(lines[start].trim())!;
  const markerChar = opening[1][0];
  const markerLen = opening[1].length;
  const language = opening[2] || null;
  const body: string[] = [];
  let i = start + 1;
  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (trimmed.length >= markerLen && trimmed.split('').every((c) => c === markerChar)) {
      i += 1;
      break;
    }
    body.push(lines[i]);
    i += 1;
  }
  return { block: { kind: 'code', language, code: body.join('\n') }, next: i };
}

function readList(
  lines: readonly string[],
  start: number,
  ordered: boolean,
): { readonly block: TMarkdownBlock; readonly next: number } {
  const pattern = ordered ? OL_RE : UL_RE;
  const items: (readonly TMarkdownInline[])[] = [];
  let i = start;
  while (i < lines.length) {
    const match = pattern.exec(lines[i]);
    if (!match) break;
    items.push(parseInline(match[1].trim()));
    i += 1;
  }
  return { block: { kind: 'list', ordered, items }, next: i };
}

function readQuote(lines: readonly string[], start: number): { readonly block: TMarkdownBlock; readonly next: number } {
  const quoteLines: (readonly TMarkdownInline[])[] = [];
  let i = start;
  while (i < lines.length) {
    const match = QUOTE_RE.exec(lines[i]);
    if (!match) break;
    quoteLines.push(parseInline(match[1].trim()));
    i += 1;
  }
  return { block: { kind: 'quote', lines: quoteLines }, next: i };
}

function readParagraph(lines: readonly string[], start: number): { readonly block: TMarkdownBlock; readonly next: number } {
  const children: TMarkdownInline[] = [];
  let i = start;
  while (i < lines.length) {
    if (i > start && isBlockBoundary(lines[i])) break;
    if (i > start) children.push({ kind: 'break' });
    children.push(...parseInline(lines[i].trimEnd()));
    i += 1;
  }
  return { block: { kind: 'paragraph', children }, next: i };
}

/** Pure, XSS-safe Markdown parser and link sanitizer for Workbench surfaces. */
export class SafeMarkdown {
  /** Returns a normalized http(s) URL or null for unsafe/invalid protocols. */
  static sanitizeHref(raw: string): string | null {
    return sanitizeLinkHref(raw);
  }

  /** Parses Markdown text into a flat block/inline AST with zero HTML interpretation. */
  static parse(source: string): readonly TMarkdownBlock[] {
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const blocks: TMarkdownBlock[] = [];
    let i = 0;
    while (i < lines.length) {
      const raw = lines[i];
      const trimmed = raw.trim();
      if (!trimmed) {
        i += 1;
        continue;
      }
      if (FENCE_RE.test(trimmed)) {
        const parsed = readFencedCode(lines, i);
        blocks.push(parsed.block);
        i = parsed.next;
        continue;
      }
      const heading = HEADING_RE.exec(trimmed);
      if (heading) {
        blocks.push({ kind: 'heading', level: heading[1].length as 1 | 2 | 3 | 4 | 5 | 6, children: parseInline(heading[2].trim()) });
        i += 1;
        continue;
      }
      if (HR_RE.test(trimmed)) {
        blocks.push({ kind: 'hr' });
        i += 1;
        continue;
      }
      if (QUOTE_RE.test(raw)) {
        const parsed = readQuote(lines, i);
        blocks.push(parsed.block);
        i = parsed.next;
        continue;
      }
      if (UL_RE.test(raw)) {
        const parsed = readList(lines, i, false);
        blocks.push(parsed.block);
        i = parsed.next;
        continue;
      }
      if (OL_RE.test(raw)) {
        const parsed = readList(lines, i, true);
        blocks.push(parsed.block);
        i = parsed.next;
        continue;
      }
      const parsed = readParagraph(lines, i);
      blocks.push(parsed.block);
      i = parsed.next;
    }
    return blocks;
  }

  /** Strips Markdown syntax into a concise plain-text preview line. */
  static toPlainExcerpt(source: string, maxLength = 140): string {
    const plain = source
      .replace(/```[\s\S]*?```/g, ' [code] ')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^[#>*\-\d.]+\s+/gm, '')
      .replace(/[*_~]+/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (plain.length <= maxLength) return plain;
    return `${plain.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
  }
}
