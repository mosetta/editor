import { describe, expect, it } from 'vitest';
import { SkylinePacker } from '../tiles/content/skylinePacker';
import type { ISkylineItem, ISkylinePlacement } from '../tiles/content/skylinePacker';

function assertNoOverlaps(placements: readonly ISkylinePlacement[], columns: number): void {
  for (const p of placements) {
    expect(p.col).toBeGreaterThanOrEqual(0);
    expect(p.col + p.span).toBeLessThanOrEqual(columns);
    expect(p.y).toBeGreaterThanOrEqual(0);
  }
  for (let i = 0; i < placements.length; i += 1) {
    for (let j = i + 1; j < placements.length; j += 1) {
      const a = placements[i];
      const b = placements[j];
      const colOverlap = a.col < b.col + b.span && b.col < a.col + a.span;
      const yOverlap = a.y < b.y + b.height && b.y < a.y + a.height;
      expect(colOverlap && yOverlap).toBe(false);
    }
  }
}

describe('PM-0098 SkylinePacker 2D multi-column layout', () => {
  it('packs the Blog kit regression case tightly with slider(2) directly under categories(1) + category(1)', () => {
    const blogKit: readonly ISkylineItem[] = [
      { id: 'articleList', span: 2, height: 320 },
      { id: 'categories', span: 1, height: 156 },
      { id: 'category', span: 1, height: 156 },
      { id: 'script', span: 1, height: 156 },
      { id: 'slider', span: 2, height: 320 },
    ];

    const layout = SkylinePacker.pack(blogKit, { columns: 4, gap: 16, rowUnit: 4 });
    assertNoOverlaps(layout.placements, 4);

    const articleList = layout.byId.get('articleList')!;
    const categories = layout.byId.get('categories')!;
    const category = layout.byId.get('category')!;
    const slider = layout.byId.get('slider')!;
    const script = layout.byId.get('script')!;

    expect(articleList).toMatchObject({ col: 0, span: 2, y: 0 });
    expect(categories).toMatchObject({ col: 2, span: 1, y: 0 });
    expect(category).toMatchObject({ col: 3, span: 1, y: 0 });
    // Slider fits flush under categories + category in columns 2..3 (y = 156 + 16 = 172), zero row hole!
    expect(slider).toMatchObject({ col: 2, span: 2, y: 172 });
    expect(script).toMatchObject({ col: 0, span: 1, y: 336 });
    expect(layout.totalHeight).toBe(492);
  });

  it('packs cleanly across 1, 2, 3, and 4 columns and clamps oversized spans', () => {
    const items: readonly ISkylineItem[] = [
      { id: 'hero', span: 3, height: 320 },
      { id: 'badge', span: 1, height: 156 },
      { id: 'cardA', span: 1, height: 216 },
      { id: 'gallery', span: 2, height: 320 },
      { id: 'cardB', span: 1, height: 156 },
      { id: 'footer', span: 2, height: 216 },
    ];

    for (const columns of [1, 2, 3, 4]) {
      const layout = SkylinePacker.pack(items, { columns, gap: 16, rowUnit: 4 });
      expect(layout.placements).toHaveLength(items.length);
      assertNoOverlaps(layout.placements, columns);
      expect(layout.byId.get('hero')!.span).toBe(Math.min(3, columns));
    }
  });

  it('is 100% deterministic and computes accurate column breakpoints', () => {
    const items: readonly ISkylineItem[] = [
      { id: 'a', span: 2, height: 320 },
      { id: 'b', span: 1, height: 156 },
      { id: 'c', span: 1, height: 156 },
      { id: 'd', span: 2, height: 240 },
    ];
    const first = SkylinePacker.pack(items, { columns: 4 });
    const second = SkylinePacker.pack(items, { columns: 4 });
    expect(first.placements).toEqual(second.placements);
    expect(first.totalHeight).toBe(second.totalHeight);

    expect(SkylinePacker.columnsForWidth(320)).toBe(1);
    expect(SkylinePacker.columnsForWidth(592)).toBe(2);
    expect(SkylinePacker.columnsForWidth(860)).toBe(3);
    expect(SkylinePacker.columnsForWidth(1132)).toBe(4);
  });
});
