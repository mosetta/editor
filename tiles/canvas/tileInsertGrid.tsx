import { useMemo } from 'react';
import type { ReactElement } from 'react';
import type { IBlueprintNode } from '@mosetta/core';
import { Select } from '@mosetta/ui';
import '@mosetta/ui/select.css';
import { PREFABS_BRANCH } from '../content/blockPickerModel';
import type { IPickItem } from '../content/blockPickerModel';
import type { IPickerCatalog, IPickerPalette } from '../content/usePickerCatalog';
import { SpecimenCard, SpecimenGrid, SPECIMEN_CHROME_HEIGHT, specimenPlacementStyle } from '../content/specimenCard';
import type { PreviewMountQueue } from '../content/previewMountQueue';
import { PreviewSize, SPECIMEN_VIEWPORT_HEIGHT } from '../content/previewSize';
import type { ISkylineItem, ISkylinePlacement } from '../content/skylinePacker';
import '../content/distributions.css';

interface IGridProps {
  readonly catalog: IPickerCatalog;
  readonly items: readonly IPickItem[];
  readonly compact: boolean;
  readonly active: number;
  readonly onPick: (item: IPickItem) => void;
}

function InsertCard({ item, index, queue, grid, placement }: {
  readonly item: IPickItem;
  readonly index: number;
  readonly queue: PreviewMountQueue;
  readonly grid: IGridProps;
  readonly placement?: ISkylinePlacement;
}): ReactElement {
  const doc = item.prefab?.doc;
  const tree = useMemo(() => doc ? {
    rootReference: doc.reference, children: doc.children as unknown as IBlueprintNode[],
  } : undefined, [doc]);
  const { catalog, compact, active, onPick } = grid;
  const ref = item.component?.reference;
  const badge = item.branch === PREFABS_BRANCH ? 'Prefabs' : item.branch;
  return (
    <li style={specimenPlacementStyle(placement)}
        data-active={index === active || undefined}
        data-test-id={ref ? 'palette-item-row' : 'palette-prefab-row'}
        data-component={ref ? item.key : undefined}
        data-prefab={ref ? undefined : item.label}>
      <SpecimenCard component={item.component}
                    insert={{ id: item.key, label: item.label, badge, tree, compact }}
                    order={index}
                    queue={queue}
                    libraryRoot={ref ? catalog.roots.get(ref.namespace + '@' + ref.version) : undefined}
                    latest={catalog.latest}
                    onOpen={() => onPick(item)} />
    </li>
  );
}

function insertSkylineItem(item: IPickItem, compact: boolean): ISkylineItem {
  if (compact) return { id: item.key, span: 1, height: 112 + SPECIMEN_CHROME_HEIGHT };
  if (item.component?.previewSize) {
    const { wide, viewportHeight } = PreviewSize.grid(PreviewSize.resolve(item.component.previewSize));
    return { id: item.key, span: wide ? 2 : 1, height: viewportHeight + SPECIMEN_CHROME_HEIGHT };
  }
  return { id: item.key, span: 1, height: SPECIMEN_VIEWPORT_HEIGHT + SPECIMEN_CHROME_HEIGHT };
}

export function TileInsertGrid(props: IGridProps): ReactElement {
  const skylineItems = useMemo(
    () => props.items.map((item) => insertSkylineItem(item, props.compact)),
    [props.items, props.compact],
  );
  return (
    <SpecimenGrid picker
                  items={skylineItems}>
      {(queue, layout) => props.items.map((item, index) => (
        <InsertCard key={item.key}
                    item={item}
                    index={index}
                    queue={queue}
                    grid={props}
                    placement={layout?.byId.get(item.key)} />
      ))}
    </SpecimenGrid>
  );
}

function PaletteIcon({ palette }: { readonly palette: IPickerPalette }): ReactElement {
  if (palette.iconUrl) return <img className="distributions__icon" src={palette.iconUrl} alt="" draggable={false} />;
  return (
    <svg className="distributions__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
      {palette.namespace === PREFABS_BRANCH
        ? <path d="M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5" />
        : <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />}
    </svg>
  );
}

export function PaletteCatalog({ palettes, onOpen }: {
  readonly palettes: readonly IPickerPalette[];
  readonly onOpen: (namespace: string) => void;
}): ReactElement {
  return (
    <section data-test-id="tile-insert-palettes">
      <h3>Tile palettes</h3>
      <div className="distributions__cards">
        {palettes.map((palette) => (
          <button type="button" className="distributions__card" key={palette.namespace}
                  data-test-id="tile-insert-palette" data-distribution={palette.namespace}
                  onClick={() => onOpen(palette.namespace)}>
            <span className="distributions__card-body">
              <span className="distributions__card-head">
                <PaletteIcon palette={palette} />
                <span className="distributions__title">{palette.title}</span>
                <span className="tile-insert__count">
                  {palette.items.length}&nbsp;{palette.namespace === PREFABS_BRANCH ? 'prefab' : 'tile'}{palette.items.length === 1 ? '' : 's'}
                </span>
              </span>
              {palette.description ? <span className="distributions__description">{palette.description}</span> : null}
              {palette.version ? <span className="distributions__meta">{palette.namespace}@{palette.version}</span> : null}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function PaletteHeading({ palette, choose, onBack }: {
  readonly palette: IPickerPalette;
  readonly choose: IPickerCatalog['choose'];
  readonly onBack: () => void;
}): ReactElement {
  return (
    <div className="tile-insert__nav">
      <button type="button" className="distributions__back" data-test-id="tile-insert-back"
              onClick={onBack}>←&nbsp;All palettes</button>
      <PaletteIcon palette={palette} />
      <strong>{palette.title}</strong>
      {palette.versions.length > 1 ? (
        <Select testId="palette-branch-version"
                ariaLabel={`The version of ${palette.namespace} to insert`}
                searchable={palette.versions.length > 5}
                stopPropagation
                value={palette.version ?? ''}
                options={palette.versions.map((version) => ({ value: version, label: version }))}
                onChange={(v) => choose(palette.namespace, v)} />
      ) : <span>{palette.version}</span>}
    </div>
  );
}
