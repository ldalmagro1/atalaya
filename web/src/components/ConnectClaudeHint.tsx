import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { useAsync } from '../hooks/useAsync';

/**
 * Cómo conectar Claude, solo si no hay un Claude Code conectado al MCP. Mientras se consulta no
 * aparece; si la consulta falla, sí (más vale mostrarlo de más que dejar a alguien sin la salida).
 */
export function ConnectClaudeHint({ linkClassName }: { linkClassName: string }) {
  const status = useAsync((signal) => api.claudeStatus(signal));
  if (status.loading || status.data?.connected) return null;
  return (
    <p className="text-text-600">
      ¿Todavía no registraste el servidor?{' '}
      <Link to="/claude" className={linkClassName}>
        Conectar con Claude
      </Link>
      .
    </p>
  );
}
