/**
 * El texto que el usuario copia en Claude Code para pedir el resumen. La web no inicia nada ni
 * llama a un modelo (ADR-002). No incluye texto de Jira: solo el repositorio y el id del sprint.
 */
const PROMPT = '/mcp__atalaya__sprint_map_summarize_sprint';

/** `sprint` es lo elegido en el selector: `active` o el id de un sprint. */
export function summaryTexts(repo: string, sprint: string) {
  const which = sprint === 'active' ? 'el sprint activo' : `el sprint con id ${sprint}`;
  return {
    command: `${PROMPT} ${repo} ${sprint}`,
    sentence: `Resume con Atalaya ${which} de ${repo}: sigue las instrucciones de su prompt summarize_sprint, lee el estado con sprint_map_get_sprint_state y guarda el resumen con sprint_map_submit_sprint_summary.`,
  };
}
