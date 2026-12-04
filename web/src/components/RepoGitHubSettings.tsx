import { api } from '../api/client';
import { useAsync } from '../hooks/useAsync';
import { GitHubIcon } from './GitHub';
import { GitHubAccessCheck } from './GitHubAccessCheck';
import { GitHubStatusNotice } from './GitHubStatusNotice';
import { SettingsSection } from './SettingsSection';
import { Spinner } from './Spinner';

/** Estado de la conexión con GitHub y verificación del acceso al repositorio. */
export function RepoGitHubSettings({
  repoId,
  onChecked,
}: {
  repoId: number;
  onChecked: () => void;
}) {
  const status = useAsync((signal) => api.githubStatus(signal));

  return (
    <SettingsSection
      title={
        <span className="flex items-center gap-2 font-github">
          <GitHubIcon />
          GitHub
        </span>
      }
    >
      {status.loading && !status.data && <Spinner label="Comprobando la conexión…" />}
      {status.data?.valid && (
        <p className="font-github">
          Conectado a GitHub como <strong className="font-bold">{status.data.login}</strong>.
        </p>
      )}
      <GitHubStatusNotice status={status} />
      <GitHubAccessCheck repoId={repoId} onChecked={onChecked} />
    </SettingsSection>
  );
}
