import { useState } from 'react';
import {
  MCP_REGISTER_COMMAND,
  MCP_REPO_PLACEHOLDER,
  mcpRemoteRegisterCommand,
  type ClaudeManifest,
  type ClaudeToolGroup,
  type ToolsResponse,
} from '@atalaya/contracts';
import { api } from '../api/client';
import { describeApiError } from '../api/errorMessages';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { Notice } from '../components/Notice';
import { SubpageHeader } from '../components/SubpageHeader';
import { Spinner } from '../components/Spinner';
import { useAsync } from '../hooks/useAsync';
import { usePlatform } from '../hooks/usePlatform';

// Sin tamaño propio: el código toma el del texto que lo rodea.
const code = 'font-mono';

function CopyCommand({ command }: { command: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setState('copied');
    } catch {
      setState('failed');
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        {/* El comando se parte en varias líneas en lugar de desplazarse. */}
        <pre className="min-w-0 flex-1 whitespace-pre-wrap break-words rounded-xl border border-background-200 bg-background-50 p-3">
          <code className={code}>{command}</code>
        </pre>
        <Button variant="secondary" className="shrink-0" onClick={() => void copy()}>
          Copiar
        </Button>
      </div>
      <p role="status" className="text-sm text-text-600">
        {state === 'copied' && 'Comando copiado.'}
        {state === 'failed' && 'No se pudo copiar. Selecciona el comando y cópialo a mano.'}
      </p>
    </div>
  );
}

function Register() {
  return (
    <Card className="space-y-4">
      <h2 className="text-xl">Registrar el servidor</h2>
      <p className="text-text-600">
        Atalaya se conecta a Claude Code con un servidor MCP local. Se registra una sola vez, con el
        gateway compilado (<span className={code}>npm run build</span>).
      </p>
      <CopyCommand command={MCP_REGISTER_COMMAND} />
      <p className="text-text-600">
        Reemplaza <span className={code}>{MCP_REPO_PLACEHOLDER}</span> por la ruta absoluta de la
        carpeta donde clonaste Atalaya: el navegador no la conoce. Si el gateway no escucha en{' '}
        <span className={code}>http://127.0.0.1:3001</span>, agrega{' '}
        <span className={code}>-e ATALAYA_GATEWAY_URL=&lt;url&gt;</span> antes del{' '}
        <span className={code}>--</span>.
      </p>
      <p className="text-text-600">
        Para comprobarlo, abre Claude Code y corre <span className={code}>/mcp</span>: debe aparecer{' '}
        <span className={code}>atalaya</span> conectado, con las herramientas de abajo.
      </p>
      <Notice variant="info">
        Las revisiones las hace Claude en tu sesión y consumen tu plan. Ninguna herramienta MCP
        publica en GitHub: publicar solo se puede desde esta web.
      </Notice>
    </Card>
  );
}

function RemoteRegister() {
  const { instance } = usePlatform();
  const hostname = instance.data?.publicHostname ?? null;
  if (instance.error) {
    return (
      <Card className="space-y-2">
        <h2 className="text-xl">Desde otra computadora</h2>
        <Notice
          variant="error"
          action={
            <Button variant="secondary" onClick={instance.reload}>
              Reintentar
            </Button>
          }
        >
          <span className="font-bold">No se pudo saber el dominio publicado.</span>{' '}
          {describeApiError(instance.error)}
        </Notice>
      </Card>
    );
  }
  if (!instance.data) {
    return (
      <Card className="space-y-2">
        <h2 className="text-xl">Desde otra computadora</h2>
        <Spinner label="Cargando el dominio publicado…" />
      </Card>
    );
  }
  if (hostname === null) {
    return (
      <Card className="space-y-2">
        <h2 className="text-xl">Desde otra computadora</h2>
        <p className="text-text-600">
          Esta instalación no está publicada, así que no se puede usar desde otro equipo. Para
          publicarla hacen falta <span className={code}>PUBLIC_HOSTNAME</span> y los datos de
          Cloudflare Access en el <span className={code}>.env</span> (están en la guía de
          instalación).
        </p>
      </Card>
    );
  }
  const command = mcpRemoteRegisterCommand(hostname);
  return (
    <Card className="space-y-4">
      <h2 className="text-xl">Desde otra computadora</h2>
      <p className="text-text-600">
        Para usar Atalaya desde Claude Code en otro equipo, a través del dominio publicado. Allí no
        hace falta clonar el repositorio; el equipo que aloja Atalaya tiene que estar encendido.
      </p>
      <p>1. Registra el servidor:</p>
      <CopyCommand command={command} />
      <p>
        2. Abre Claude Code, corre <span className={code}>/mcp</span>, elige{' '}
        <span className={code}>atalaya</span> y luego <span className={code}>Authenticate</span>.
      </p>
      <p className="text-text-600">
        Se abre el navegador: entra con la cuenta de GitHub autorizada en Cloudflare Access. No hay
        claves que copiar ni pegar. Al terminar, <span className={code}>atalaya</span> debe aparecer
        conectado. Cuando la sesión venza, repite este paso. Usa este camino:{' '}
        <span className={code}>claude mcp login</span> falló en las pruebas.
      </p>
      <Notice variant="info">
        Mientras dure la sesión, quien use esa computadora puede usar las herramientas de Atalaya.
        Al terminar en un equipo ajeno, corre{' '}
        <span className={code}>claude mcp logout atalaya</span> y revoca la sesión en Cloudflare.
      </Notice>
    </Card>
  );
}

function Group({ group, name }: { group: ClaudeToolGroup; name: string }) {
  return (
    <Card className="space-y-4" aria-labelledby={`grupo-${group.toolId}`}>
      <h3 id={`grupo-${group.toolId}`} className="text-base">
        {name}
      </h3>
      {group.tools.length > 0 && (
        <div className="space-y-2">
          <h4>Herramientas</h4>
          <ul className="space-y-3">
            {group.tools.map((tool) => (
              <li key={tool.name} className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`${code} font-bold`}>{tool.name}</span>
                  <Badge variant={tool.access === 'draft' ? 'minor' : 'neutral'}>
                    {tool.access}
                  </Badge>
                </div>
                <p className="text-text-600">{tool.description}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
      {group.prompts.length > 0 && (
        <div className="space-y-2">
          <h4>Prompts</h4>
          <ul className="space-y-3">
            {group.prompts.map((prompt) => (
              <li key={prompt.name} className="space-y-1">
                <span className={`${code} font-bold`}>{prompt.name}</span>
                <p className="text-text-600">{prompt.description}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}

/** Nombre visible de la herramienta, si responde; si no, su id. */
function displayName(toolId: string, tools: ToolsResponse | null): string {
  return tools?.tools.find((tool) => tool.id === toolId)?.name ?? toolId;
}

function Exposed({ manifest }: { manifest: ClaudeManifest }) {
  const { health, tools } = usePlatform();
  const down = health.data?.tools.filter((tool) => !tool.ok) ?? [];

  return (
    <div className="space-y-4">
      {down.length > 0 && (
        <Notice variant="warning">
          <span className="font-bold">Herramientas sin respuesta:</span>{' '}
          {down.map((tool) => tool.id).join(', ')}. No aparecen en la lista hasta que vuelvan.
        </Notice>
      )}
      {manifest.groups.length === 0 ? (
        <Card className="space-y-1">
          <h3 className="text-base">Todavía no hay herramientas MCP</h3>
          <p className="text-text-600">
            Ninguna herramienta de Atalaya expone herramientas ni prompts por MCP. Aparecerán aquí
            cuando alguna las declare.
          </p>
        </Card>
      ) : (
        manifest.groups.map((group) => (
          <Group key={group.toolId} group={group} name={displayName(group.toolId, tools.data)} />
        ))
      )}
    </div>
  );
}

function Available() {
  const manifest = useAsync((signal) => api.claudeManifest(signal));

  if (manifest.error) {
    return (
      <Notice
        variant="error"
        action={
          <Button variant="secondary" onClick={manifest.reload}>
            Reintentar
          </Button>
        }
      >
        <span className="font-bold">No se pudo cargar la lista.</span>{' '}
        {describeApiError(manifest.error)} Comprueba que el gateway esté en marcha.
      </Notice>
    );
  }
  if (!manifest.data) return <Spinner label="Cargando las herramientas…" />;
  return <Exposed manifest={manifest.data} />;
}

export function ClaudePage() {
  return (
    <>
      <SubpageHeader title="Conectar con Claude" />
      <Register />
      <RemoteRegister />
      <section className="space-y-4">
        <h2 className="text-xl">Qué expone Atalaya</h2>
        <p className="text-text-600">
          Las herramientas y prompts que Claude ve, agrupados por herramienta de Atalaya.{' '}
          <span className={code}>read</span> solo lee; <span className={code}>draft</span> guarda un
          borrador local. Ninguna publica ni escribe en GitHub o Jira.
        </p>
        <Available />
      </section>
    </>
  );
}
