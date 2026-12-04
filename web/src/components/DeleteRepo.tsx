import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Repo } from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { usePlatform } from '../hooks/usePlatform';
import { Button } from './Button';
import { ErrorBox } from './ErrorBox';
import { Modal } from './Modal';
import { SettingsSection } from './SettingsSection';

/** Quita el repositorio de Atalaya, con confirmación, y vuelve al inicio. */
export function DeleteRepo({ repo }: { repo: Repo }) {
  const { repos } = usePlatform();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (deleting) return;
    setOpen(false);
    setError(null);
  };

  const remove = async () => {
    setError(null);
    setDeleting(true);
    try {
      await api.deleteRepo(repo.id);
      repos.reload();
      navigate('/', { replace: true });
    } catch (reason) {
      setError(describeApiError(reason));
      setDeleting(false);
    }
  };

  return (
    <SettingsSection title="Eliminar">
      <p className="text-text-600">
        Quita el repositorio de Atalaya junto con su configuración. En GitHub no cambia nada.
      </p>
      <Button variant="danger" onClick={() => setOpen(true)}>
        Eliminar repositorio
      </Button>
      <Modal open={open} title="¿Eliminar el repositorio?" onClose={close}>
        <div className="space-y-4">
          <p className="break-words">
            Se va a eliminar{' '}
            <strong className="font-bold">
              {repo.owner}/{repo.name}
            </strong>{' '}
            de Atalaya, junto con su configuración. No se puede deshacer.
          </p>
          {error && <ErrorBox title="No se pudo eliminar">{error}</ErrorBox>}
          <div className="flex flex-wrap justify-end gap-3">
            <Button variant="secondary" onClick={close} disabled={deleting}>
              Cancelar
            </Button>
            <Button variant="danger" onClick={() => void remove()} disabled={deleting}>
              {deleting ? 'Eliminando…' : 'Sí, eliminar'}
            </Button>
          </div>
        </div>
      </Modal>
    </SettingsSection>
  );
}
