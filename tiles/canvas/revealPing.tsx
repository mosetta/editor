// A tree selection can reveal the same block repeatedly. Changing inspector mode alone
// must not flash the previous selection, so remember the stamp at mount.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { INodeBox } from '../previewBridge/previewBridgeCommon';

export function RevealPing({ stamp, box }: {
  readonly stamp: number;
  readonly box?: INodeBox;
}): ReactElement | null {
  const [finished, setFinished] = useState(stamp);
  if (!box || finished === stamp) return null;
  return (
    <div key={stamp}
         aria-hidden="true"
         data-test-id="canvas-reveal-ping"
         className="canvas-view__reveal-ping"
         style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
         onAnimationEnd={() => setFinished(stamp)} />
  );
}
