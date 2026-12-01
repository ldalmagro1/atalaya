import { useEffect, useState } from 'react';
import { onSessionExpired } from '../api/client';
import { Button } from './Button';
import { Notice } from './Notice';

const reloadPage = () => window.location.reload();

/** Aviso de sesión vencida. Recargar la página hace que Access pida iniciar sesión otra vez. */
export function SessionNotice({ onReload = reloadPage }: { onReload?: () => void }) {
  const [expired, setExpired] = useState(false);
  useEffect(() => onSessionExpired(() => setExpired(true)), []);

  if (!expired) return null;
  return (
    <Notice variant="warning" action={<Button onClick={onReload}>Recargar</Button>}>
      Tu sesión venció
    </Notice>
  );
}
