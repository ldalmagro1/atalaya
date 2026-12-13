export type View = 'sprint' | 'list';

const VIEWS: { value: View; label: string }[] = [
  { value: 'sprint', label: 'Sprint actual' },
  { value: 'list', label: 'Listado' },
];

/** Selector segmentado entre el diagrama del sprint y el listado de todo el proyecto. */
export function ViewSwitch({ view, onView }: { view: View; onView: (view: View) => void }) {
  return (
    <div
      data-view-switch
      role="group"
      aria-label="Vista"
      className="flex overflow-hidden rounded-xl border border-background-300"
    >
      {VIEWS.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onView(value)}
          className={`px-4 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500 ${
            view === value
              ? 'bg-primary-200 font-bold text-primary-900'
              : 'bg-background-100 text-text-900 hover:bg-background-200'
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
