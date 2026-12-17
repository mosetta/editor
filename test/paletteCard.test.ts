// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { DistributionCard } from '../tiles/content/distributionsCards';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

it('keeps the palette identity on missing and broken cover art', () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const props = { blocks: 1, drafts: 0, off: false, servedBy: null, onOpen: vi.fn() };
  const entry = { id: 'sample', namespace: '@sample/kit', title: 'Sample', version: '1.0.0' };
  const render = (coverUrl?: string) => act(() => root.render(createElement(DistributionCard, {
    ...props, distribution: { ...entry, coverUrl },
  })));
  try {
    render();
    expect(host.querySelector('.distributions__placeholder')?.textContent).toContain('Sample');
    render('missing.svg');
    const image = host.querySelector('.distributions__cover > img');
    expect(image).toBeTruthy();
    act(() => { image?.dispatchEvent(new Event('error')); });
    expect(host.querySelector('.distributions__placeholder')?.textContent).toContain('Sample');
    render('available.svg');
    expect(host.querySelector('.distributions__cover > img')?.getAttribute('src')).toBe('available.svg');
  } finally {
    act(() => root.unmount());
  }
});
