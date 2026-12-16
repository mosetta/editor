// The outline follows the visible part of the node. Its controls are measured in
// canvas pixels, so screen zoom never changes a button's hit area.
import type { IScreenViewport } from './canvasFrameWatch';
import type { IRect } from './popoverPlacement';

export const CONTROL_HEIGHT = 20;
const regular = { tabLength: 40, tabDepth: 26, tabTail: 8, actionLength: 40, actionDepth: 34, actionTail: 10 };
const compact = { tabLength: 22, tabDepth: 20, tabTail: 4, actionLength: 26, actionDepth: 22, actionTail: 6 };

export class CanvasSelectionLayout {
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
    const inside = y - top < CONTROL_HEIGHT;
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
    // Inside the screen the gear turns into the horizontal edge, directly under the label.
    const actionY = actionsBelow ? height
      : Math.max(top - y, Math.min(actionsInside ? row : actionTail, view.height - y - group));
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
    const above = Math.min(last - tabDepth, separate ? row : inside || y - top < tabDepth ? 0 : -tabDepth);
    const tabLimit = actions && actionsInside ? actionX : view.width - x;
    const aboveX = Math.max(-x, Math.min(center, separate ? tabLimit - tabLength - tabTail : limit));
    const belowLimit = actionsBelow ? actionX - actionTail : tabLimit;
    const belowInside = spaceBelow < tabDepth || (actionsBelow && belowLimit - tabLength - tabTail < -x);
    const belowX = Math.max(-x, Math.min(center, belowLimit - tabLength - tabTail));
    const below = Math.min(last, Math.max(height - (belowInside ? tabDepth : 0), above + tabDepth));

    const middle = Math.min(view.height - y - tabLength, Math.max(row, (height - tabLength) / 2));
    const leftInside = x < tabDepth;
    const edge = width + tabDepth <= roomRight ? width : width - tabDepth;
    const overlaps = !actionsBelow && actions > 0 && middle - tabTail < actionY + group + actionTail
      && edge < actionX + actionDepth && edge + tabDepth > actionX;
    const right = Math.max(-x, overlaps ? actionX - tabDepth : edge);
    return {
      x, y, width, height, inside, ...sizes, small, actionsBelow, actionsInside, actionX, actionY,
      stripRight, stripWidth, above, aboveX, below, belowX, right, middle,
      aboveInside: above >= 0, belowInside, leftInside, rightInside: right < width,
    };
  }
}
