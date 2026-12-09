import type { TaskSprint } from '@atalaya/contracts';
import { MenuSelect } from '../../components/MenuSelect';

const STATE_LABEL = { future: 'próximo', active: 'activo', closed: 'cerrado' } as const;

/** Id para pedir el sprint activo sin conocerlo. */
export const ACTIVE_SPRINT = 'active';

/**
 * Selector de sprint. Se muestra también mientras el mapa carga o si falla, para poder cambiar de
 * sprint o volver al activo sin recargar la página. `name` es el nombre del sprint elegido, si se
 * conoce, para un sprint que la lista no trae.
 */
export function SprintPicker({
  sprints,
  sprint,
  onSprint,
  name,
}: {
  sprints: TaskSprint[];
  sprint: string;
  onSprint: (sprint: string) => void;
  name?: string;
}) {
  const actives = sprints.filter((entry) => entry.state === 'active');
  // Con un único sprint activo, la opción «activo» ya lo nombra.
  const listed =
    actives.length === 1 ? sprints.filter((entry) => entry.state !== 'active') : sprints;
  const known = sprint === ACTIVE_SPRINT || sprints.some((entry) => entry.id === sprint);
  const options = [
    { value: ACTIVE_SPRINT, label: 'Sprint activo' },
    ...(known ? [] : [{ value: sprint, label: name ?? `Sprint ${sprint}` }]),
    ...listed.map((entry) => ({
      value: entry.id,
      label: `${entry.name} (${STATE_LABEL[entry.state]})`,
    })),
  ];
  return (
    <MenuSelect label="Sprint" value={sprint} options={options} onChange={onSprint} align="right" />
  );
}
