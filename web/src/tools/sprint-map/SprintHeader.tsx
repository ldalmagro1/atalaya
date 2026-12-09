import type { SprintMap, TaskSprint } from '@atalaya/contracts';
import { MenuSelect } from '../../components/MenuSelect';
import { businessDays, formatRange } from './format';

const STATE_LABEL = { future: 'próximo', active: 'activo', closed: 'cerrado' } as const;

/** Id para pedir el sprint activo sin conocerlo. */
export const ACTIVE_SPRINT = 'active';

export function SprintHeader({
  header,
  sprints,
  sprint,
  onSprint,
  refreshing,
}: {
  header: SprintMap['header'];
  sprints: TaskSprint[];
  sprint: string;
  onSprint: (sprint: string) => void;
  refreshing: boolean;
}) {
  const range = formatRange(header.sprint.startDate, header.sprint.endDate);
  const measure = header.unit === 'points' && header.points ? header.points : header.issues;
  const percent =
    measure.total > 0 ? Math.min(100, Math.round((measure.done / measure.total) * 100)) : 0;
  const actives = sprints.filter((entry) => entry.state === 'active');
  // Con un único sprint activo, la opción «activo» ya lo nombra.
  const listed =
    actives.length === 1 ? sprints.filter((entry) => entry.state !== 'active') : sprints;
  const known = sprint === ACTIVE_SPRINT || sprints.some((entry) => entry.id === sprint);
  const options = [
    { value: ACTIVE_SPRINT, label: 'Sprint activo' },
    ...(known ? [] : [{ value: sprint, label: header.sprint.name }]),
    ...listed.map((entry) => ({
      value: entry.id,
      label: `${entry.name} (${STATE_LABEL[entry.state]})`,
    })),
  ];

  return (
    <section aria-label="Sprint" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
          <h2 className="font-heading text-xl font-bold">{header.sprint.name}</h2>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <span>
              <strong className="font-bold">
                {header.issues.done} / {header.issues.total}
              </strong>{' '}
              <span className="text-text-600">historias</span>
            </span>
            {header.points && (
              <span>
                <strong className="font-bold">
                  {header.points.done} / {header.points.total}
                </strong>{' '}
                <span className="text-text-600">puntos</span>
              </span>
            )}
          </div>
          <span className="text-sm text-text-600">
            {[
              range,
              header.businessDaysLeft === null ? null : businessDays(header.businessDaysLeft),
            ]
              .filter(Boolean)
              .join(' · ')}
            {refreshing && ' · Actualizando desde Jira…'}
          </span>
        </div>
        <div className="flex flex-none items-center gap-2">
          <MenuSelect
            label="Sprint"
            value={sprint}
            options={options}
            onChange={onSprint}
            align="right"
          />
          {/* Aquí va «Generar resumen con Claude» (ATAL-80). */}
        </div>
      </div>
      <div
        role="progressbar"
        aria-label="Avance del sprint"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${percent}% completado`}
        className="h-2 overflow-hidden rounded-xl bg-background-200"
      >
        <div className="h-2 bg-primary-500" style={{ width: `${percent}%` }} />
      </div>
    </section>
  );
}
