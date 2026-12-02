export interface OpcionesSalud {
  puerto: number;
  esperaMs?: number;
  intervaloMs?: number;
  fetchFn?: typeof fetch;
}

/** Un intento: la API responde, todas las herramientas están bien y se sirve la web. */
export async function problemaDeSalud(
  puerto: number,
  fetchFn: typeof fetch = fetch,
): Promise<string | null> {
  const origen = `http://127.0.0.1:${puerto}`;
  try {
    const api = await fetchFn(`${origen}/api/health`, { signal: AbortSignal.timeout(5000) });
    if (!api.ok) return `/api/health respondió ${api.status}`;
    const cuerpo = (await api.json()) as { tools?: { id: string; ok: boolean }[] };
    if (!Array.isArray(cuerpo.tools)) return '/api/health respondió algo inesperado';
    const caidas = cuerpo.tools.filter((tool) => !tool.ok).map((tool) => tool.id);
    if (caidas.length > 0) return `herramientas sin respuesta: ${caidas.join(', ')}`;
    const web = await fetchFn(`${origen}/`, { signal: AbortSignal.timeout(5000) });
    if (!web.ok || !web.headers.get('content-type')?.includes('text/html')) {
      return 'el gateway no sirve la web';
    }
    return null;
  } catch {
    return 'el gateway no responde';
  }
}

const ALERTAS: Record<string, string> = {
  missing_oauth: 'un pase del MCP llegó sin la marca `oauth`',
  foreign_email: 'intentó entrar un correo no autorizado',
};

/** Una línea por alerta de acceso abierta; sin respuesta o en una versión sin alertas, ninguna. */
export async function alertasDeAcceso(
  puerto: number,
  fetchFn: typeof fetch = fetch,
): Promise<string[]> {
  try {
    const respuesta = await fetchFn(`http://127.0.0.1:${puerto}/api/access/alerts`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!respuesta.ok) return [];
    const cuerpo = (await respuesta.json()) as {
      alerts?: { kind: string; detail: string; occurrences: number; lastSeenAt: string }[];
    };
    return (cuerpo.alerts ?? []).map(({ kind, detail, occurrences, lastSeenAt }) => {
      const que = `${ALERTAS[kind] ?? kind}${detail ? ` (${detail})` : ''}`;
      const ultima = new Date(lastSeenAt).toLocaleString('es-AR');
      return `ALERTA de acceso: ${que}. Veces: ${occurrences}, última: ${ultima}.`;
    });
  } catch {
    return [];
  }
}

/** Reintenta hasta que la plataforma esté sana o se agote el tiempo. */
export async function esperarSalud({
  puerto,
  esperaMs = 180_000,
  intervaloMs = 2000,
  fetchFn,
}: OpcionesSalud): Promise<string | null> {
  const limite = Date.now() + esperaMs;
  for (;;) {
    const problema = await problemaDeSalud(puerto, fetchFn);
    if (!problema || Date.now() >= limite) return problema;
    await new Promise((seguir) => setTimeout(seguir, intervaloMs));
  }
}
