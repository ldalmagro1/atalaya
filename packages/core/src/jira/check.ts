import type { JiraCheckResult } from '@atalaya/contracts';
import type { JiraSetup } from './types.js';

/** Verifica que el proyecto exista y sea accesible; si no, `getProject` lanza `AppError`. */
export async function checkJiraProject(
  jira: Pick<JiraSetup, 'getProject'>,
  projectKey: string,
): Promise<JiraCheckResult> {
  const project = await jira.getProject(projectKey);
  return {
    ok: true,
    projectKey: project.key,
    projectName: project.name,
    message: `La cuenta accede al proyecto ${project.key} (${project.name}).`,
  };
}
