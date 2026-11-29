import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { Repo } from '@atalaya/contracts';
import { AddRepoForm } from '../components/AddRepoForm';
import { Card } from '../components/Card';
import { GitHubAccessCheck } from '../components/GitHubAccessCheck';
import { buttonClass } from '../components/buttonClass';
import { usePlatform } from '../hooks/usePlatform';

/** Alta de un repositorio; al registrarlo verifica enseguida el acceso a GitHub. */
export function AddRepoPage() {
  const { repos } = usePlatform();
  const [added, setAdded] = useState<Repo | null>(null);

  return (
    <>
      <h1>Agregar repositorio</h1>
      <Card>
        <AddRepoForm
          onAdded={(repo) => {
            setAdded(repo);
            repos.reload();
          }}
        />
      </Card>

      {added && (
        <Card className="space-y-3">
          <h2 className="break-all">
            Se agregó {added.owner}/{added.name}
          </h2>
          <GitHubAccessCheck key={added.id} repoId={added.id} autoRun />
          <Link to={`/repos/${added.id}`} className={buttonClass('secondary')}>
            Ir al repositorio
          </Link>
        </Card>
      )}
    </>
  );
}
