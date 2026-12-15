/** Barra de pestañas: la comparten `Tabs` y el selector de vista del mapa del sprint. */
export const TAB_LIST_CLASS = 'flex gap-1 border-b border-background-300';

export const tabClass = (selected: boolean): string =>
  `-mb-px rounded-t-xl border-b-2 px-4 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 ${
    selected
      ? 'border-accent-600 font-bold text-text-900'
      : 'border-transparent text-text-600 hover:bg-background-200'
  }`;
