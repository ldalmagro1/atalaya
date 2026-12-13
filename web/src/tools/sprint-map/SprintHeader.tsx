import type { ReactNode } from 'react';
import type { SprintMap, TaskSprint } from '@atalaya/contracts';
import { businessDays, formatRange } from './format';
import { SprintPicker } from './SprintPicker';

export function SprintHeader({
  header,
  sprints,
  sprint,
  onSprint,
  refreshing,
  action,
}: {
  header: SprintMap['header'];
  sprints: TaskSprint[];
  sprint: string;
  onSprint: (sprint: string) => void;
  refreshing: boolean;
  /** El botón principal, a la derecha del selector. */
  action?: ReactNode;
}) {
  const range = formatRange(header.sprint.startDate, header.sprint.endDate);
  const measure = header.unit === 'points' && header.points ? header.points : header.issues;
  const percent =
    measure.total > 0 ? Math.min(100, Math.round((measure.done / measure.total) * 100)) : 0;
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
        <div className="flex flex-wrap items-center gap-2">
          <SprintPicker
            sprints={sprints}
            sprint={sprint}
            onSprint={onSprint}
            name={header.sprint.name}
          />
          {action}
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
