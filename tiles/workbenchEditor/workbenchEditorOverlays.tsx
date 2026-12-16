// Quick document picker popover for the workbench editor page.
import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { BlueprintNodeRenderer } from '@mosetta/react/internal';
import type { TContentKind } from '@mosetta/content';
import type { ITileReference } from '@mosetta/core';
import { siblingReference } from '../content/moduleSiblings';
import type { Workspace } from '../workbench/workspace';

export function OpenedTile({ own, name, id, settings }: {
  own: ITileReference; name: string; id: string; settings?: Record<string, unknown>;
}): ReactElement {
  return (
    <BlueprintNodeRenderer moduleTreeNode={{
      id,
      reference: siblingReference(own, name),
      children: [],
      ...(settings ? { settings } : {}),
    }}
                           inheritedSsr={false} />
  );
}

export function QuickPicker({ workspace, kind, own }: { workspace: Workspace; kind: TContentKind; own: ITileReference }): ReactElement {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return undefined;
    const doc = el.ownerDocument;
    const onPointerDown = (e: PointerEvent): void => {
      const target = e.target as Element | null;
      if (target && (
        el.contains(target)
        || target.closest('[data-test-id="workbench-tab-new"], [data-nc-dialog], [data-select-menu], .pages-panel__modal-overlay')
      )) return;
      workspace.closePicker();
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      if (doc.querySelector('[data-nc-dialog], [data-select-menu], .pages-panel__modal-overlay')) return;
      workspace.closePicker();
    };
    doc.addEventListener('pointerdown', onPointerDown, true);
    doc.addEventListener('keydown', onKeyDown);
    return () => {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('keydown', onKeyDown);
    };
  }, [el, workspace]);
  return (
    <>
      <div className="workbench__picker-backdrop"
           data-test-id="workbench-picker-backdrop"
           onPointerDown={() => workspace.closePicker()} />
      <div ref={setEl}
           className="workbench__picker"
           role="dialog"
           aria-label={kind === 'prefabs' ? 'Open a prefab' : 'Open a page'}
           data-test-id="workbench-picker"
           data-kind={kind}>
        <div className="workbench__picker-switch"
             role="tablist">
          {(['pages', 'prefabs'] as const).map((choice) => (
            <button key={choice}
                    type="button"
                    role="tab"
                    className={`workbench__picker-choice${kind === choice ? ' workbench__picker-choice--on' : ''}`}
                    aria-selected={kind === choice}
                    data-test-id={`workbench-picker-${choice}`}
                    onClick={() => {
                      if (kind !== choice) workspace.togglePicker(choice);
                    }}>
              {choice === 'pages' ? 'Pages' : 'Prefabs'}
            </button>
          ))}
        </div>
        <div className="workbench__picker-list">
          <OpenedTile own={own}
                      name="pagesPanel"
                      id={`wb-picker-${kind}`}
                      settings={{ kind, compact: true }} />
        </div>
      </div>
    </>
  );
}
