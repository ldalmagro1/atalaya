import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SprintMap } from '@atalaya/contracts';
import { buttonClass } from '../../components/buttonClass';
import { MenuSelect } from '../../components/MenuSelect';
import { DiagramEdges } from './DiagramEdges';
import { DiagramNode, type NodeEmphasis } from './DiagramNode';
import { Legend } from './Legend';
import { GROUP_LABELS, layoutDiagram, type GroupBy } from './layout';

const ZOOMS = [0.4, 0.5, 0.67, 0.8, 1, 1.25, 1.5, 2];
const MIN_ZOOM = ZOOMS[0]!;
/** Cuánto se ven las barras de desplazamiento después de mover el mouse sobre el mapa. */
const BARS_VISIBLE_MS = 1200;

/** Una marca que se enciende con cada aviso y se apaga sola tras `ms` sin avisos. */
function useIdleFlag(ms: number) {
  const [active, setActive] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const clear = useCallback(() => {
    clearTimeout(timer.current);
    setActive(false);
  }, []);
  const poke = useCallback(() => {
    setActive(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setActive(false), ms);
  }, [ms]);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { active, poke, clear };
}
const GROUP_OPTIONS = (Object.keys(GROUP_LABELS) as GroupBy[]).map((value) => ({
  value,
  label: GROUP_LABELS[value],
}));

interface Props {
  map: SprintMap;
  group: GroupBy;
  onGroup: (group: GroupBy) => void;
  /** Claves resaltadas; `null` si no se resalta nada. */
  highlight: Set<string> | null;
  /** Qué se explica sobre el resaltado, en una línea. */
  highlightNote: string | null;
  selectedKey: string | null;
  onSelect: (key: string) => void;
  /** El selector de vista, al principio de la barra. */
  toolbarStart?: React.ReactNode;
}

export function Diagram({
  map,
  group,
  onGroup,
  highlight,
  highlightNote,
  selectedKey,
  onSelect,
  toolbarStart,
}: Props) {
  const [zoom, setZoom] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  const bars = useIdleFlag(BARS_VISIBLE_MS);
  const layout = useMemo(() => layoutDiagram(map, group), [map, group]);
  const nodes = useMemo(
    () => map.nodes.filter((node) => layout.positions.has(node.key)),
    [map, layout],
  );

  const step = (direction: 1 | -1) =>
    setZoom((current) => {
      const index = ZOOMS.findIndex((value) => value >= current - 0.001);
      const next =
        ZOOMS[
          Math.min(
            Math.max((index < 0 ? ZOOMS.length - 1 : index) + direction, 0),
            ZOOMS.length - 1,
          )
        ];
      return next ?? current;
    });

  const fit = () => {
    const available = scroller.current?.clientWidth ?? 0;
    // Sin medidas (p. ej. fuera de un navegador) no hay nada que ajustar.
    if (available <= 0) return setZoom(1);
    setZoom(Math.min(1, Math.max(MIN_ZOOM, Math.floor((available / layout.width) * 100) / 100)));
  };

  const select = useCallback((key: string) => onSelect(key), [onSelect]);
  const emphasis = (key: string): NodeEmphasis =>
    key === selectedKey ? 'selected' : highlight === null || highlight.has(key) ? 'normal' : 'dim';

  return (
    <section
      aria-label="Mapa del sprint"
      className="rounded-xl border border-background-200 bg-background-100 shadow-sm"
    >
      <div
        data-keep-detail
        className="flex flex-wrap items-center gap-2 border-b border-background-200 px-4 py-3"
      >
        {toolbarStart}
        <MenuSelect
          label="Agrupar"
          value={group}
          options={GROUP_OPTIONS}
          onChange={(value) => onGroup(value as GroupBy)}
        />
        <span className="flex-1" />
        <div className="flex gap-1">
          <button
            type="button"
            aria-label="Acercar"
            title="Acercar"
            className={buttonClass('secondary', '', 'small')}
            onClick={() => step(1)}
          >
            +
          </button>
          <button
            type="button"
            aria-label="Alejar"
            title="Alejar"
            className={buttonClass('secondary', '', 'small')}
            onClick={() => step(-1)}
          >
            −
          </button>
          <button type="button" className={buttonClass('secondary', '', 'small')} onClick={fit}>
            Ajustar
          </button>
        </div>
      </div>
      {highlightNote !== null && (
        <p role="status" className="px-4 pt-2 text-sm text-text-600">
          {highlightNote}
        </p>
      )}
      {map.nodes.length === 0 ? (
        <p className="px-4 py-8 text-text-600">Este sprint no tiene historias.</p>
      ) : (
        <div
          ref={scroller}
          // Las barras de desplazamiento solo se ven mientras el mouse se mueve sobre el mapa.
          onMouseMove={bars.poke}
          onMouseLeave={bars.clear}
          className={`overflow-auto px-1 pb-4 pt-2 scrollbar-faded ${bars.active ? 'scrollbar-faded-visible' : ''}`}
        >
          <div
            className="relative mx-auto"
            style={{ width: layout.width * zoom, height: layout.height * zoom }}
          >
            <div
              className="absolute left-0 top-0 origin-top-left"
              style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}
            >
              {layout.lanes.map((lane) => (
                <div
                  key={lane.id || lane.title}
                  data-lane={lane.title}
                  className="absolute left-0 right-0 border-t border-background-200"
                  style={{ top: lane.y, height: lane.height }}
                >
                  <span className="absolute left-1 top-1 text-sm font-bold text-text-800">
                    {lane.title}
                  </span>
                </div>
              ))}
              <DiagramEdges
                edges={map.edges}
                positions={layout.positions}
                highlight={highlight}
                width={layout.width}
                height={layout.height}
              />
              {layout.columns.map((column) => (
                <div
                  key={column.layer}
                  className="absolute top-0 w-[180px] text-sm font-bold text-text-600"
                  style={{ left: column.x }}
                >
                  {column.title}
                </div>
              ))}
              {nodes.map((node) => {
                const place = layout.positions.get(node.key)!;
                return (
                  <DiagramNode
                    key={node.key}
                    node={node}
                    x={place.x}
                    y={place.y}
                    emphasis={emphasis(node.key)}
                    onSelect={select}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
      <Legend map={map} />
    </section>
  );
}
