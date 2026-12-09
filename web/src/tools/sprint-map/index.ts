import type { WebToolModule } from '../types';
import { TOOL_ID } from './paths';
import { SettingsForm } from './SettingsForm';
import { SprintMapTab } from './SprintMapTab';

/** La pantalla del mapa del sprint en la web. */
export const sprintMap: WebToolModule = {
  toolId: TOOL_ID,
  repoTabs: [{ id: 'map', label: 'Mapa del sprint', component: SprintMapTab }],
  SettingsComponent: SettingsForm,
};
