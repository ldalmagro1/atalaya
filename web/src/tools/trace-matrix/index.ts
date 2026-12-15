import type { WebToolModule } from '../types';
import { TAB_ID, TOOL_ID } from './paths';
import { SettingsForm } from './SettingsForm';
import { TraceMatrixTab } from './TraceMatrixTab';

/** La pantalla de la matriz de trazabilidad en la web. */
export const traceMatrix: WebToolModule = {
  toolId: TOOL_ID,
  repoTabs: [{ id: TAB_ID, label: 'Matriz de trazabilidad', component: TraceMatrixTab }],
  SettingsComponent: SettingsForm,
};
