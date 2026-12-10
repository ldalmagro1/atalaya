import type { ReactNode } from 'react';
import type { SprintMap } from '@atalaya/contracts';
import { Card } from '../../components/Card';
import { actionKeys, type ActionList } from './highlight';

const LISTS: { list: ActionList; label: string; className: string }[] = [
  { list: 'blocked', label: 'Bloqueadas', className: 'bg-text-900 text-background-50' },
  { list: 'ready', label: 'Listas para empezar', className: 'bg-accent-100 text-accent-900' },
  { list: 'unestimated', label: 'Sin estimar', className: 'bg-secondary-100 text-secondary-900' },
  { list: 'unassigned', label: 'Sin responsable', className: 'bg-background-200 text-text-800' },
];

const unit = (count: number, map: SprintMap) =>
  map.header.unit === 'points'
    ? `${count} pts`
    : `${count} ${count === 1 ? 'historia' : 'historias'}`;

const stories = (count: number) => `${count} ${count === 1 ? 'historia' : 'historias'}`;

/** Lo que recomienda el servicio, como una lista de pasos; sin pasos, su texto tal cual. */
function Recommendation({ map }: { map: SprintMap }) {
  const { startKey, unblockKey, unblockCount, text } = map.actions.recommendation;
  const titles = new Map(map.nodes.map((node) => [node.key, node.title]));
  const label = (key: string) => (titles.get(key) ? `${key} · ${titles.get(key)}` : key);
  const steps = [
    ...(startKey ? [`Empezar ${label(startKey)}`] : []),
    ...(unblockKey
      ? [
          `Terminar ${label(unblockKey)}: destraba ${unblockCount} ${
            unblockCount === 1 ? 'historia' : 'historias'
          } del camino crítico`,
        ]
      : []),
  ];
  if (steps.length === 0) return <p>{text}</p>;
  return (
    <ul aria-label="Recomendación" className="m-0 list-disc space-y-1 pl-6">
      {steps.map((step) => (
        <li key={step}>{step}</li>
      ))}
    </ul>
  );
}

export function ActionsCard({
  map,
  active,
  onToggle,
}: {
  map: SprintMap;
  active: ActionList | null;
  onToggle: (list: ActionList) => void;
}) {
  const present = LISTS.filter(({ list }) => actionKeys(map.actions, list).length > 0);
  return (
    <Card aria-label="Qué hacer ahora" className="flex flex-col gap-3">
      <h2 className="font-heading text-xl font-bold">Qué hacer ahora</h2>
      {present.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {present.map(({ list, label, className }) => (
            <button
              key={list}
              type="button"
              aria-pressed={active === list}
              onClick={() => onToggle(list)}
              className={`inline-flex items-center rounded-xl px-2 py-0.5 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${className} ${
                active === list
                  ? 'ring-2 ring-accent-600 ring-offset-2 ring-offset-background-100'
                  : ''
              }`}
            >
              {label} · {actionKeys(map.actions, list).length}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-text-600">Ninguna lista tiene historias.</p>
      )}
      <Recommendation map={map} />
    </Card>
  );
}

function Item({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-sm font-bold text-text-600">{title}</div>
      <div>{children}</div>
    </div>
  );
}

export function RisksCard({ map }: { map: SprintMap }) {
  const { criticalPath, risks } = map;
  const lines = [
    ...risks.bottlenecks.map((bottleneck) =>
      bottleneck.kind === 'issue'
        ? `${bottleneck.key} bloquea ${stories(bottleneck.dependents.length)} del sprint`
        : `Las historias de ${bottleneck.assignee.name} bloquean ${stories(bottleneck.dependents.length)}`,
    ),
  ];
  return (
    <Card aria-label="Riesgos" className="flex flex-col gap-3">
      <h2 className="font-heading text-xl font-bold">Riesgos</h2>
      <Item
        title={
          criticalPath ? `Camino crítico · ${unit(criticalPath.total, map)}` : 'Camino crítico'
        }
      >
        {criticalPath ? criticalPath.keys.join(' → ') : 'Ninguno'}
      </Item>
      <Item title="Cuellos de botella">
        {lines.length > 0 ? (
          <ul className="m-0 list-none p-0">
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : (
          'Ninguno'
        )}
      </Item>
      <Item title="Bloqueadas por historias sin iniciar">
        {risks.blockedByNotStarted.length > 0 ? (
          <ul className="m-0 list-none p-0">
            {risks.blockedByNotStarted.map(({ key, blockedBy }) => (
              <li key={key}>
                {key} espera por {blockedBy.join(', ')}
              </li>
            ))}
          </ul>
        ) : (
          'Ninguna'
        )}
      </Item>
      <Item title="Ciclos de bloqueo">
        {risks.cycles.length > 0 ? (
          <ul className="m-0 list-none p-0">
            {risks.cycles.map((cycle) => (
              <li key={cycle.join()}>{[...cycle, cycle[0]].join(' → ')}</li>
            ))}
          </ul>
        ) : (
          'Ninguno'
        )}
      </Item>
    </Card>
  );
}
