import { ACCESS_LOGOUT_PATH } from '@atalaya/contracts';
import { buttonClass } from './buttonClass';

/**
 * Cierra la sesión de Access. Solo aparece con acceso público configurado y en el dominio
 * publicado (`publicHostname`, que informa el gateway): en local la ruta no existe.
 */
export function LogoutLink({
  publicHostname,
  hostname = window.location.hostname,
}: {
  publicHostname: string | null;
  hostname?: string;
}) {
  if (publicHostname === null || hostname !== publicHostname) return null;
  // Enlace común y no de React Router: la ruta la atiende Cloudflare.
  return (
    <a href={ACCESS_LOGOUT_PATH} className={buttonClass('ghost')}>
      Cerrar sesión
    </a>
  );
}
