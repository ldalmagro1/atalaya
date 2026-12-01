import { ACCESS_LOGOUT_PATH, PUBLIC_HOSTNAME } from '@atalaya/contracts';
import { buttonClass } from './buttonClass';

/** Cierra la sesión de Access. Solo en el dominio publicado: en local la ruta no existe. */
export function LogoutLink({ hostname = window.location.hostname }: { hostname?: string }) {
  if (hostname !== PUBLIC_HOSTNAME) return null;
  // Enlace común y no de React Router: la ruta la atiende Cloudflare.
  return (
    <a href={ACCESS_LOGOUT_PATH} className={buttonClass('ghost')}>
      Cerrar sesión
    </a>
  );
}
