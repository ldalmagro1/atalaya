import { useState } from 'react';
import type { RepoDetailView } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { useAsync } from '../hooks/useAsync';
import { MenuSelect } from './MenuSelect';

/**
 * «Rama por defecto» del repositorio, con las ramas de origin para elegir otra. Mientras cargan
 * (o si no se pueden leer) se muestra solo la rama guardada.
 */
export function DefaultBranchSelect({
  repo,
  branch,
  onSaved,
}: {
  repo: RepoDetailView;
  branch: string;
  onSaved: () => void;
}) {
  const branches = useAsync((signal) => api.repoBranches(repo.id, signal), [repo.id]);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const names = branches.data?.branches ?? [];
  // La guardada va siempre en la lista, aunque ya no exista en origin.
  const options = (names.includes(branch) ? names : [branch, ...names]).map((name) => ({
    value: name,
    label: name,
  }));

  const choose = async (next: string) => {
    setFailure(null);
    setSaving(true);
    try {
      // La ruta reemplaza la config entera: se relee para no pisar lo guardado entretanto.
      const { config } = await api.repo(repo.id);
      await api.saveRepoConfig(repo.id, {
        ...config,
        github: { ...config.github, defaultBranch: next },
      });
      onSaved();
    } catch (reason) {
      setFailure(describeApiError(reason));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-1 text-text-600">
      {branches.data ? (
        <div className={saving ? 'pointer-events-none opacity-60' : ''}>
          <MenuSelect
            label="Rama por defecto:"
            labelClassName="font-normal"
            value={branch}
            options={options}
            onChange={(next) => void choose(next)}
          />
        </div>
      ) : (
        <p>
          Rama por defecto: <strong className="font-bold text-text-900">{branch}</strong>
        </p>
      )}
      {branches.data?.truncated && (
        <p className="text-sm">Hay más ramas de las que se listan: se muestran las primeras.</p>
      )}
      {failure && (
        <p role="alert" className="text-text-900">
          No se pudo guardar la rama: {failure}
        </p>
      )}
    </div>
  );
}
