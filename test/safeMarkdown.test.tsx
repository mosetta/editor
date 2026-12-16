// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { SafeMarkdown } from '../src/markdown/safeMarkdown';
import { SafeMarkdownView } from '../src/markdown/safeMarkdownView';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function renderMarkdown(source: string): HTMLDivElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(SafeMarkdownView, { source, testId: 'md-root' }));
  });
  return container;
}

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  container?.remove();
  container = null;
});

describe('SafeMarkdown parser and SafeMarkdownView renderer', () => {
  it('renders headings, lists, blockquotes, inline code, fenced code blocks, emphasis, and safe links', () => {
    const md = [
      '# Architecture Notes',
      '',
      'Use **bold**, *italic*, ~~deprecated~~, and `pnpm check`.',
      'Read [Mosetta Docs](https://docs.mosetta.dev/guides) or https://mosetta.dev/status.',
      '',
      '- First item with `code`',
      '- Second item',
      '',
      '1. Step one',
      '2. Step two',
      '',
      '> Keep Layer 1 thin.',
      '',
      '```ts',
      'const x = "<script>alert(1)</script>";',
      '```',
      '',
      '---',
    ].join('\n');

    const host = renderMarkdown(md);
    expect(host.querySelector('h1')?.textContent).toBe('Architecture Notes');
    expect(host.querySelector('strong')?.textContent).toBe('bold');
    expect(host.querySelector('em')?.textContent).toBe('italic');
    expect(host.querySelector('del')?.textContent).toBe('deprecated');
    expect(host.querySelectorAll('ul li')).toHaveLength(2);
    expect(host.querySelectorAll('ol li')).toHaveLength(2);
    expect(host.querySelector('blockquote')?.textContent).toContain('Keep Layer 1 thin.');
    expect(host.querySelector('.nc-md__code-lang')?.textContent).toBe('ts');
    expect(host.querySelector('pre code')?.textContent).toBe('const x = "<script>alert(1)</script>";');
    expect(host.querySelector('hr')).not.toBeNull();

    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>('a'));
    expect(links).toHaveLength(2);
    expect(links[0].href).toBe('https://docs.mosetta.dev/guides');
    expect(links[0].target).toBe('_blank');
    expect(links[0].rel).toBe('noopener noreferrer');
    expect(links[1].href).toBe('https://mosetta.dev/status');
  });

  it('neutralizes XSS vectors: javascript:, data:, vbscript:, <script>, onerror=, onload=, and control-char URLs', () => {
    const payloads = [
      '<script>alert("xss")</script>',
      '<img src="x" onerror="alert(1)">',
      '<svg onload=alert(1)>',
      '<a href="javascript:alert(1)">raw-html-link</a>',
      '[click-js](javascript:alert(1))',
      '[click-mixed](JaVaScRiPt:alert(2))',
      '[click-ctrl](java\nscript:alert(3))',
      '[click-tab](java\tscript:alert(4))',
      '[click-data](data:text/html,<script>alert(5)</script>)',
      '[click-vbs](vbscript:msgbox(6))',
      '[click-proto-rel](//evil.example/payload)',
      '![bad-img](javascript:alert(7))',
    ].join('\n\n');

    const host = renderMarkdown(payloads);
    expect(host.querySelectorAll('script')).toHaveLength(0);
    expect(host.querySelectorAll('img')).toHaveLength(0);
    expect(host.querySelectorAll('svg')).toHaveLength(0);
    expect(host.querySelectorAll('a')).toHaveLength(0);
    expect(host.querySelector('[onerror]')).toBeNull();
    expect(host.querySelector('[onload]')).toBeNull();
    expect(host.textContent).toContain('<script>alert("xss")</script>');
    expect(host.textContent).toContain('click-js');
    expect(host.textContent).toContain('click-mixed');
    expect(host.textContent).toContain('click-data');
  });

  it('validates SafeMarkdown.sanitizeHref deterministically across repeated control-char calls', () => {
    expect(SafeMarkdown.sanitizeHref('https://github.com/mosetta/editor')).toBe('https://github.com/mosetta/editor');
    expect(SafeMarkdown.sanitizeHref('http://example.com/path?a=1#h')).toBe('http://example.com/path?a=1#h');
    expect(SafeMarkdown.sanitizeHref('javascript:alert(1)')).toBeNull();
    expect(SafeMarkdown.sanitizeHref('java\nscript:alert(1)')).toBeNull();
    expect(SafeMarkdown.sanitizeHref('java\nscript:alert(2)')).toBeNull();
    expect(SafeMarkdown.sanitizeHref('data:text/html,hi')).toBeNull();
    expect(SafeMarkdown.sanitizeHref('//evil.example')).toBeNull();
    expect(SafeMarkdown.sanitizeHref('/relative/path')).toBeNull();
  });
});
