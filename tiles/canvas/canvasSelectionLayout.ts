// The outline follows the visible part of the node. Its controls are measured in
// canvas pixels, so screen zoom never changes a button's hit area.
import type { IScreenViewport } from './canvasFrameWatch';
import type { IRect } from './popoverPlacement';

export const CONTROL_HEIGHT = 20;
const regular = { tabLength: 40, tabDepth: 26, tabTail: 8, actionLength: 40, actionDepth: 34, actionTail: 10 };
const compact = { tabLength: 22, tabDepth: 20, tabTail: 4, actionLength: 26, actionDepth: 22, actionTail: 6 };

export const TOP_TAB_HEIGHT = regular.tabDepth;

/** whether two boxes share any area */
const shares = (a: IRect, b: IRect): boolean =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/**
 * The nearest place of `length` along one axis that keeps `gap` from an obstacle lying inside
 * `[min, max]`: before it, else after it, else where it already is.
 */
const aside = (obstacleAt: number, obstacleLength: number, length: number, gap: number, min: number, max: number, current: number): number => {
  const before = obstacleAt - gap - length;
  if (before >= min) return before;
  const after = obstacleAt + obstacleLength + gap;
  return after + length <= max ? after : current;
};

export class CanvasSelectionLayout {
  /** Keep a slot's caption on a free edge, preferring the outside of its frame. */
  static captionTop(area: IRect, screen: IRect, height: number, controls: readonly IRect[]): number | null {
    const top = Math.max(area.y, screen.y);
    const bottom = Math.min(area.y + area.height, screen.y + screen.height);
    if (bottom <= top) return null;
    const gap = 4;
    const rows = [top - height, bottom, bottom - height - gap, top + gap];
    for (const control of controls) rows.push(control.y - height - gap, control.y + control.height + gap);
    for (const y of rows) {
      if (y < screen.y || y + height > screen.y + screen.height) continue;
      if (y < top - height || y > bottom) continue;
      if (controls.every((c) => y + height + gap <= c.y || y >= c.y + c.height + gap)) return y;
    }
    return null;
  }

  static of(box: IRect, view: IScreenViewport, actions = 2, labelWidth = 176) {
    const inset = view.stickyTopInset ?? 0;
    // The header itself (and its children) can be selected.
    const top = box.y >= 0 && box.y + box.height <= inset ? 0 : inset;
    const x = Math.max(0, box.x);
    const y = Math.max(top, box.y);
    const width = Math.min(view.width, box.x + box.width) - x;
    const height = Math.min(view.height, box.y + box.height) - y;
    if (width <= 0 || height <= 0) return null;

    // Use the full node size here. A sliver of a scrolling section is still a large section.
    const small = box.width < 120 || box.height < 100;
    const sizes = small ? compact : regular;
    const { tabLength, tabDepth, tabTail, actionLength, actionDepth, actionTail } = sizes;
    // A real sticky header still bounds the selection. Otherwise the label and tab
    // can hang above the screen in the gap below the device controls.
    const headroom = y - top + (top === 0 ? view.topRoom ?? 0 : 0);
    const inside = headroom < CONTROL_HEIGHT;
    const row = inside ? CONTROL_HEIGHT : 0;
    const roomRight = view.width + (view.rightRoom ?? 0) - x;
    const spaceBelow = view.height - y - height;
    const actionsBelow = actions > 0 && small && box.height < 100 && box.height <= Math.max(32, box.width)
      && spaceBelow >= actionDepth;
    const actionsInside = !actionsBelow && roomRight - width < actionDepth;
    const group = actions * actionLength;
    // If even one button is wider than the node, keep the lower tab and actions
    // together under it instead of sending the tab far outside the outline.
    const bottomStart = (width - group + tabLength + tabTail + actionTail) / 2;
    const bottomX = Math.min(roomRight - group, Math.max(width - group - actionTail, bottomStart));
    const actionX = actionsBelow ? Math.max(-x, bottomX)
      : actionsInside ? Math.max(-x, width - actionDepth) : width;
    // Leave a straight section of outline between the label and the gear's upper
    // wing. Short edges give up this space first. The inward elbow meets the label.
    const straight = Math.min(24, Math.max(0, height - row - group - 2 * actionTail));
    const start = actionsInside ? row : row + straight + actionTail;
    const actionY = actionsBelow ? height
      : Math.max(top - y, Math.min(start, view.height - y - group));
    const reserve = actions && actionsInside && actionY < row ? actionDepth : 0;
    const stripWidth = Math.max(0, view.width - reserve);
    const label = Math.min(labelWidth, stripWidth);
    const stripRight = Math.min(reserve, x + width - label);

    // Keep the tab centered until the measured label (including badges) needs the space.
    // The two wings must also fit. Only use a second row when the left edge stops us.
    const center = (width - tabLength) / 2;
    const limit = width - stripRight - label - tabLength - tabTail - 10;
    const separate = limit < 0;
    const last = view.height - y - tabDepth;
    const above = Math.min(last - tabDepth, separate ? row : headroom < tabDepth ? 0 : -tabDepth);
    const tabLimit = actions && actionsInside ? actionX : view.width - x;
    const aboveX = Math.max(-x, Math.min(center, separate ? tabLimit - tabLength - tabTail : limit));
    const belowLimit = actionsBelow ? actionX - actionTail : tabLimit;
    const belowInside = spaceBelow < tabDepth || (actionsBelow && belowLimit - tabLength - tabTail < -x);
    const belowX = Math.max(-x, Math.min(center, belowLimit - tabLength - tabTail));
    const below = Math.min(last, Math.max(height - (belowInside ? tabDepth : 0), above + tabDepth));
    const aboveInside = above >= 0;

    const middle = Math.min(view.height - y - tabLength, Math.max(row, (height - tabLength) / 2));
    const leftInside = x < tabDepth;
    const edge = width + tabDepth <= roomRight ? width : width - tabDepth;
    const overlaps = !actionsBelow && actions > 0 && middle - tabTail < actionY + group + actionTail
      && edge < actionX + actionDepth && edge + tabDepth > actionX;
    const right = Math.max(-x, overlaps ? actionX - tabDepth : edge);

    // An insertion tab never covers the action buttons: a control is reachable only where nothing
    // lies over it. A tab on the outline's edge steps along that edge; a tab on a side slides down
    // it and, where the screen leaves no room, takes the place beyond the buttons.
    const tools = actions > 0 && {
      x: actionsBelow ? actionX : actionsInside ? actionX : actionX - 1,
      y: actionsBelow ? actionY - 1 : actionY,
      width: actionsBelow ? group : actionDepth,
      height: actionsBelow ? actionDepth : group,
    };
    const bottom = view.height - y;
    const rightInside = right < width;
    // where the stylesheet puts each tab: the upper and lower ones join the stroke by a pixel
    const upper = { x: aboveX, y: aboveInside ? above : above + 1, width: tabLength, height: tabDepth };
    const lower = { x: belowX, y: belowInside ? below : below - 1, width: tabLength, height: tabDepth };
    const left = { x: leftInside ? 0 : 1 - tabDepth, y: middle, width: tabDepth, height: tabLength };
    const rightTab = { x: rightInside ? right : right - 1, y: middle, width: tabDepth, height: tabLength };
    const step = (tab: IRect): number => {
      if (!tools || !shares(tab, tools)) return tab.x;
      return aside(tools.x, tools.width, tab.width, tabTail, -x, tabLimit, tab.x);
    };
    const slide = (tab: IRect): IRect => {
      if (!tools || !shares(tab, tools)) return tab;
      const moved = { ...tab, y: aside(tools.y, tools.height, tab.height, tabTail, 0, bottom, tab.y) };
      return moved.y !== tab.y || !shares(moved, tools) ? moved : { ...tab, x: step(tab) };
    };
    const tabLeft = slide(left);
    const tabRight = slide(rightTab);
    return {
      x, y, width, height, inside, ...sizes, small, actionsBelow, actionsInside, actionX, actionY,
      stripRight, stripWidth, above, aboveX: step(upper), below, belowX: step(lower), right, middle,
      leftX: tabLeft.x, leftY: tabLeft.y, rightX: tabRight.x, rightY: tabRight.y,
      aboveInside, belowInside, leftInside, rightInside,
    };
  }
}
