export const TOOL_ID = 'pr_reviewer';
export const PULLS_TAB = 'pulls';
export const HISTORY_TAB = 'historial';
/** Parámetro de `/repos/:id` con la revisión abierta en el historial. */
export const REVIEW_PARAM = 'review';

export const historyPath = (repoId: number): string =>
  `/repos/${repoId}?tool=${TOOL_ID}&tab=${HISTORY_TAB}`;

/** El informe dentro de su repositorio, con la herramienta marcada en la barra. */
export const reportPath = (repoId: number, reviewId: number): string =>
  `${historyPath(repoId)}&${REVIEW_PARAM}=${reviewId}`;

/** La dirección propia de una revisión: encuentra sola su repositorio. */
export const reviewRoutePath = (reviewId: number): string =>
  `/tools/${TOOL_ID}/reviews/${reviewId}`;
