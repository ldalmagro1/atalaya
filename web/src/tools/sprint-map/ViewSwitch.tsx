import { TAB_LIST_CLASS, tabClass } from '../../components/tabStyles';

export type View = 'sprint' | 'list';

const VIEWS: { value: View; label: string }[] = [
  { value: 'sprint', label: 'Mapa' },
  { value: 'list', label: 'Listado' },
];

/** Selector entre el diagrama del sprint y el listado de todo el proyecto, con el estilo de las pestañas. */
export function ViewSwitch({ view, onView }: { view: View; onView: (view: View) => void }) {
  return (
    <div data-view-switch role="group" aria-label="Vista" className={TAB_LIST_CLASS}>
      {VIEWS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onView(value)}
          className={tabClass(view === value)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
