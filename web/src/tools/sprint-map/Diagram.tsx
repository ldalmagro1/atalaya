import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SprintMap, SprintMapEdge } from '@atalaya/contracts';
import { buttonClass } from '../../components/buttonClass';
import { MenuSelect } from '../../components/MenuSelect';
import { DiagramEdges } from './DiagramEdges';
import { DiagramNode, type NodeEmphasis } from './DiagramNode';
import { NodeControls } from './edit/NodeControls';
import { edgeId, type PendingView } from './edit/pending';
import type { Editing } from './edit/useEditing';
import { Legend } from './Legend';
import { GROUP_LABELS, layoutDiagram, NODE_HEIGHT, NODE_WIDTH, type GroupBy } from './layout';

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
  /** Lo que todavía no se aplicó; `map` ya lo incluye. */
  pending?: PendingView;
  /** Sin él, el mapa es de solo lectura. */
  editing?: Editing | undefined;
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
  pending,
  editing,
}: Props) {
  const [zoom, setZoom] = useState(1);
  const [chosenEdge, setChosenEdge] = useState<SprintMapEdge | null>(null);
  const [drag, setDrag] = useState<{ from: string; x: number; y: number } | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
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

  // Una historia que todavía no existe abre su cambio pendiente, no un detalle.
  const ghosts = pending?.ghosts;
  const openPreview = editing?.openPreview;
  const select = useCallback(
    (key: string) => {
      const change = ghosts?.get(key);
      if (change === undefined) return onSelect(key);
      openPreview?.(change);
    },
    [onSelect, ghosts, openPreview],
  );

  const dragRef = useRef(drag);
  dragRef.current = drag;
  const dragging = drag !== null;
  const propose = editing?.propose;
  useEffect(() => {
    if (!dragging) return;
    // La línea sigue al puntero en las coordenadas del mapa, sin el zoom.
    const onMove = (event: globalThis.PointerEvent) => {
      const bounds = canvas.current?.getBoundingClientRect();
      if (!bounds) return;
      const x = (event.clientX - bounds.left) / zoom;
      const y = (event.clientY - bounds.top) / zoom;
      setDrag((current) => current && { ...current, x, y });
    };
    const onEnd = () => setDrag(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    };
  }, [dragging, zoom]);

  const startDrag = useCallback(
    (from: string) => {
      const place = layout.positions.get(from);
      if (place) setDrag({ from, x: place.x + NODE_WIDTH, y: place.y + NODE_HEIGHT / 2 });
    },
    [layout],
  );
  const drop = useCallback(
    (to: string) => {
      const from = dragRef.current?.from;
      setDrag(null);
      if (from && from !== to && !ghosts?.has(to)) void propose?.({ type: 'add_link', from, to });
    },
    [ghosts, propose],
  );

  // La arista elegida se olvida si el mapa deja de dibujarla.
  const edge =
    editing && chosenEdge && map.edges.some((other) => edgeId(other) === edgeId(chosenEdge))
      ? chosenEdge
      : null;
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
        {editing && (
          <button
            type="button"
            className={buttonClass('secondary', '', 'small')}
            onClick={() => editing.openForm({ kind: 'create' })}
          >
            Nueva historia
          </button>
        )}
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
      {edge && (
        <div data-keep-detail className="flex flex-wrap items-center gap-2 px-4 pt-2">
          <span role="status" className="text-sm">
            {edge.from} bloquea a {edge.to}
          </span>
          <button
            type="button"
            disabled={editing!.busy}
            className={buttonClass('secondary', '', 'small')}
            onClick={() => {
              setChosenEdge(null);
              void editing!.propose({ type: 'remove_link', from: edge.from, to: edge.to });
            }}
          >
            Quitar bloqueo
          </button>
          <button
            type="button"
            className={buttonClass('ghost', '', 'small')}
            onClick={() => setChosenEdge(null)}
          >
            Cancelar
          </button>
        </div>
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
              ref={canvas}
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
                pending={pending?.edges}
                selected={edge ? edgeId(edge) : null}
                onSelect={editing ? setChosenEdge : undefined}
              />
              {drag && layout.positions.has(drag.from) && (
                <svg
                  width={layout.width}
                  height={layout.height}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 top-0 z-10"
                >
                  <line
                    x1={layout.positions.get(drag.from)!.x + NODE_WIDTH}
                    y1={layout.positions.get(drag.from)!.y + NODE_HEIGHT / 2}
                    x2={drag.x}
                    y2={drag.y}
                    className="stroke-primary-600"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                  />
                </svg>
              )}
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
                    pending={pending?.nodes.has(node.key) || ghosts?.has(node.key)}
                    ghost={ghosts?.has(node.key)}
                    onDrop={dragging ? drop : undefined}
                    editable={editing !== undefined}
                  />
                );
              })}
              {editing &&
                nodes
                  .filter((node) => !ghosts?.has(node.key))
                  .map((node) => {
                    const place = layout.positions.get(node.key)!;
                    return (
                      <NodeControls
                        key={node.key}
                        storyKey={node.key}
                        x={place.x}
                        y={place.y}
                        editing={editing}
                        onDragStart={startDrag}
                      />
                    );
                  })}
            </div>
          </div>
        </div>
      )}
      <Legend map={map} pending={(pending?.count ?? 0) > 0} />
    </section>
  );
}
