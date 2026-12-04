import { createElement } from 'react';
import type { WebToolModule } from '../types';
import { HistoryTab } from './HistoryTab';
import { PullsTab } from './PullsTab';
import { ReportRoute } from './ReportRoute';
import { HISTORY_TAB, PULLS_TAB, TOOL_ID } from './paths';

/** Las pantallas del revisor de PR en la web. */
export const prReviewer: WebToolModule = {
  toolId: TOOL_ID,
  // La dirección que devuelve `submit_review`.
  routes: [{ path: 'reviews/:id', element: createElement(ReportRoute) }],
  repoTabs: [
    { id: PULLS_TAB, label: 'Pull requests', component: PullsTab },
    { id: HISTORY_TAB, label: 'Historial', component: HistoryTab },
  ],
};
