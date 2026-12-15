# Atalaya

**Herramientas de gestión de proyectos de software, sobre las plataformas que tu equipo ya usa.**

Atalaya se conecta a tu backlog y a tu repositorio, trae los datos tal cual están y agrega lo que Jira, Linear o GitHub no te dan: avisos sobre historias mal escritas, una probabilidad de cierre para el sprint, huecos de trazabilidad y revisiones de pull requests con contexto del proyecto. No es un gestor de tareas propio: lee y analiza lo que ya vive en tus herramientas.

> **Estado: en desarrollo temprano.** Funcionan la base de la plataforma (gateway, servidor MCP y web) y dos herramientas: el revisor de pull requests (la revisión se pide desde Claude Code, queda como borrador y se publica en GitHub desde la web, con vista previa y confirmación) y el mapa del sprint (las historias del sprint de Jira como diagrama de bloqueos). El resto está en curso o planeado. Para usarlo, ver [Puesta en marcha](#puesta-en-marcha).

## Por qué existe

Los equipos chicos gestionan su trabajo en plataformas que no avisan si una historia está mal escrita, si el sprint va a cerrar, qué requerimientos quedaron sin pruebas o qué cambia una pull request en la arquitectura. Cada equipo termina armando vistas y scripts propios, atados a un solo proyecto y a un solo gestor de tareas. Atalaya busca ser esa capa reutilizable.

## Qué va a incluir

| Herramienta                  | Qué hace                                                                                                                                                      | Estado                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **Revisor de pull requests** | Entrega a Claude el PR y el contexto del repositorio; guarda los hallazgos como borrador y los publica en GitHub solo tras una vista previa y tu confirmación | Disponible                 |
| Linter de user stories       | Puntúa la calidad de las historias contra reglas configurables                                                                                                | Planeada                   |
| Forecast de sprint           | Probabilidad de cerrar el sprint, por simulación de Monte Carlo                                                                                               | Planeada                   |
| Matriz de trazabilidad       | Cruza los issues de Jira con ramas, commits, PRs y pruebas, con estados, huecos y cobertura                                                                   | API lista, sin web         |
| Visualizador de dependencias | Grafo de dependencias entre módulos, con ciclos y acoplamiento                                                                                                | Planeada                   |
| **Mapa del sprint**          | Las historias del sprint como diagrama, con bloqueos y camino crítico                                                                                         | Disponible                 |
| Verificador de aceptación    | Prueba de punta a punta los criterios de aceptación contra la app corriendo, con Playwright y un agente con navegador; se corre bajo pedido o cada N fusiones | Idea, por refinar (SE-009) |

## Cómo está pensado

Un servicio por herramienta, cada uno en su carpeta, y un gateway que es el único punto de entrada.

```mermaid
flowchart LR
  U[Persona] --> W[Web]
  C[Claude Code] -- MCP --> G
  W --> G[Gateway]
  G --> R[pr-reviewer]
  G --> S[sprint-map]
  G --> T[Otras herramientas]
  R --> D[(Base SQLite)]
  S --> D
  G --> D
  R --> GH[GitHub]
  S --> J[Jira]
```

- **Servicios aislados.** Cada herramienta tiene su proceso, su puerto, sus tablas y sus pruebas, y no importa código de otra.
- **Una sola base local.** Un archivo SQLite compartido, con tablas separadas por servicio.
- **IA a través de Claude, no por API.** Las revisiones las hace Claude desde tu propia sesión, conectándose a Atalaya por MCP. Atalaya no guarda claves de modelos ni llama a ninguno por su cuenta.
- **Todo local.** Los servicios escuchan solo en `127.0.0.1`. Opcionalmente, la instalación se publica con Cloudflare Tunnel y Access, sin abrir puertos.

## Principios

- **Nada se dispara solo.** Cada revisión o acción nace de un pedido explícito de la persona usuaria.
- **Nunca aprueba ni fusiona.** Como máximo publica comentarios, después de mostrar una vista previa y pedir confirmación.
- **Lo determinístico primero.** Lo que se resuelve con reglas o estadística se resuelve así; la IA es una capa opcional.
- **El contenido de un PR es dato no confiable.** Nunca se obedece como instrucción.
- **Datos locales y reproducibles.** Las pruebas no usan la red.

## Stack

TypeScript (modo estricto) en un monorepo de npm workspaces · Node 24+ · Fastify y zod · SQLite · React, Vite y Tailwind CSS · vitest · ESLint y Prettier.

## Documentación

- [Visión y no-objetivos](docs/documentacion-proyecto/documentos-pre-desarrollo/vision-y-no-objetivos.md)
- [Estudio inicial](docs/documentacion-proyecto/documentos-pre-desarrollo/estudio-inicial.md)
- [Alcances para una segunda etapa](docs/documentacion-proyecto/documentos-dinamicos/alcances-segunda-etapa.md)
- Decisiones de arquitectura:
  - [ADR-001 · Servicios por herramienta y gateway](docs/documentacion-proyecto/documentos-dinamicos/adr/ADR-001-servicios-por-herramienta-y-gateway.md)
  - [ADR-002 · Revisiones con IA vía MCP](docs/documentacion-proyecto/documentos-dinamicos/adr/ADR-002-revisiones-con-ia-via-mcp.md)
  - [ADR-003 · Base de datos única](docs/documentacion-proyecto/documentos-dinamicos/adr/ADR-003-base-de-datos-unica.md)
  - [ADR-004 · Hosting y acceso](docs/documentacion-proyecto/documentos-dinamicos/adr/ADR-004-hosting-y-acceso.md)

## Hoja de ruta

1. **Sprint 0** (hecho): repositorio, esqueleto del monorepo, integración continua y reglas de trabajo.
2. **Base de la plataforma** (hecho): acceso a la base de datos, plantilla de servicio, gateway, servidor MCP e instalación permanente.
3. **Revisor de pull requests** (hecho): de punta a punta, con interfaz web.
4. **Después:** la base de Jira, las mejoras del revisor y el resto de las herramientas, cada una como un servicio nuevo.

## Convenciones de trabajo

- **Ramas:** `ATAL-N-slug`, donde `N` es el número de la historia y el slug resume su título (por ejemplo, `ATAL-22-configurar-la-integracion-continua`).
- **Commits:** `ATAL-N: mensaje` en español, en imperativo o infinitivo corto.
- **Pull requests:** una historia por PR, con la plantilla completa. El CI (typecheck, lint, formato, tests con cobertura, build, secretos, dependencias, CodeQL, bundle, arranque y convenciones) debe estar en verde antes de fusionar. **Convenciones** exige título `ATAL-N: mensaje`, rama `ATAL-N-descripcion` de la misma historia, la plantilla completa y commits con ese prefijo y sin `Co-Authored-By`. Un fix sin historia usa rama `fix-NN-descripcion` y título y commits `FIX-NN: mensaje`, y se anota en el [registro de fixes](docs/documentacion-proyecto/documentos-dinamicos/registro-de-fixes.md).
- **Ramas fusionadas:** en GitHub, la rama de un PR se borra sola al fusionarlo (opción _Automatically delete head branches_; se puede restaurar desde el PR). En local, `/iniciar-US` ofrece borrar las ramas ya fusionadas en `main` junto con sus worktrees, siempre con confirmación y sin forzar. A mano: `git fetch --prune`, `git worktree remove <ruta>` si la rama tiene worktree y `git branch -d <rama>`.

## Seguridad de dependencias y de código

- **Dependabot** (`.github/dependabot.yml`) revisa cada semana las dependencias y agrupa las actualizaciones: en npm, como máximo un PR con las menores y de parche y otro con las mayores; en las actions, uno con todas. Las correcciones de seguridad llegan cuando aparece la alerta, agrupadas por ecosistema. Sus PRs pasan por el mismo CI y se fusionan a mano.
- **Dependencias** (job del CI, solo en PRs) falla si el PR suma una dependencia con una vulnerabilidad alta o crítica, o con una licencia fuera de la lista de `ci.yml`.
- **CodeQL** (`.github/workflows/codeql.yml`) analiza el código en cada PR, en `main` y una vez por semana. Las alertas se ven en la pestaña _Security_.

## Licencia

Sin definir todavía. Mientras tanto, todos los derechos están reservados.

## Requisitos

- Node.js 24 o superior (con npm) y Git.
- Una cuenta de GitHub con acceso a los repositorios a revisar.
- [Claude Code](https://code.claude.com/docs) con tu cuenta de Claude: las revisiones las hace tu sesión y consumen tu plan. No hay claves de Anthropic ni de Gemini (ADR-002).
- El producto es para Windows (la instalación permanente usa sus tareas programadas); los comandos de esta guía son de PowerShell.

## Puesta en marcha

Para desarrollar o probar. Para dejarla corriendo siempre, ver [Instalación permanente](#instalación-permanente).

```powershell
npm install
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
notepad .env
npm run dev
```

Pega en `INTERNAL_TOKEN` lo que imprime `node`, completa `GITHUB_TOKEN` (paso 1 de los pasos manuales) y abre `http://127.0.0.1:5173`.

### Variables del `.env`

El `.env` va en la raíz, nunca se sube a Git y cada servicio lee una sola vez, en su `config.ts`, solo las variables que necesita. `.env.example` explica cada una.

| Variable                                                                     | Quién la lee                           | Para qué                                                                      |
| ---------------------------------------------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------- |
| `INTERNAL_TOKEN`                                                             | gateway y los servicios                | Obligatoria, de 32 caracteres o más: secreto entre el gateway y los servicios |
| `SECRETS_BACKEND`                                                            | gateway y los servicios                | `env` (por defecto) o `os`: dónde viven los secretos (ATAL-94, abajo)         |
| `DB_PATH`                                                                    | gateway y los servicios                | Base SQLite compartida (`./data/atalaya.db`)                                  |
| `GATEWAY_PORT`, `PR_REVIEWER_PORT`, `SPRINT_MAP_PORT`, `TRACE_MATRIX_PORT`   | gateway y cada servicio                | Puertos locales (`3001`, `3101`, `3106` y `3104`)                             |
| `GITHUB_TOKEN`                                                               | gateway y `pr-reviewer`                | Leer repositorios y PRs, y publicar comentarios                               |
| `JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`                              | gateway, `sprint-map` y `trace-matrix` | Opcionales: Jira con token de API, si no hay conexión OAuth                   |
| `JIRA_OAUTH_CLIENT_ID`, `JIRA_OAUTH_CLIENT_SECRET`                           | gateway                                | Opcionales: conectar Jira con OAuth desde la web                              |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `ACCESS_MCP_AUD`, `ACCESS_ALLOWED_EMAIL` | gateway                                | Solo en la instalación publicada (ADR-004)                                    |
| `MAX_INPUT_CHARS`, `MAX_FILE_CHARS`                                          | `pr-reviewer`                          | Tamaño de referencia (sin uso en la web) y tope por archivo                   |
| `WEB_BASE_URL`                                                               | gateway y `pr-reviewer`                | Origen de la web, para el enlace al informe                                   |
| `BACKUP_DIR`                                                                 | comandos de producción                 | Carpeta de las copias de la base                                              |

La web no lee ninguna. El servidor MCP no lee el `.env`: solo admite `ATALAYA_GATEWAY_URL` en su registro.

**Secretos fuera del `.env` (solo Windows).** `INTERNAL_TOKEN`, `GITHUB_TOKEN`, `JIRA_API_TOKEN` y `JIRA_OAUTH_CLIENT_SECRET` pueden salir del `.env`: con `SECRETS_BACKEND=machine` (instalación permanente) se leen de un archivo cifrado con DPAPI de equipo en `%ProgramData%\Atalaya\<id>`, que escribe un administrador con `npm run secretos:servicio` y lee la cuenta `atalaya-servicios`; con `SECRETS_BACKEND=os`, del Administrador de credenciales de tu usuario (`npm run secretos -- set|delete|list <NOMBRE>` y `migrar`). `env` es el valor por defecto. Detalle en la guía de instalación.

### Pasos manuales

Los hace la persona dueña de las cuentas, una sola vez.

1. **Token de GitHub.** En GitHub, _Settings → Developer settings → Fine-grained tokens_, crea un token limitado a los repositorios a usar, con fecha de vencimiento y estos permisos: `Contents: Read-only`, `Pull requests: Read and write` y `Metadata: Read-only`. Pégalo en `GITHUB_TOKEN` y en ningún otro lado.
2. **Registro del servidor MCP** con tu cuenta de Claude: ver [Servidor MCP](#servidor-mcp-claude-code).
3. **Comprobar la cuenta y el consumo.** En Claude Code, `/mcp` muestra el servidor `atalaya`; `/status` confirma con qué cuenta corre la sesión y `/usage`, que la revisión consume tu plan. En ATAL-29 (25/11/2026) se registró el servidor, se corrieron `/status` y `/usage` y el resultado informado fue correcto.

### Agregar un repositorio y su contexto

1. En el inicio de la web, agrega el repositorio (`/repos/nuevo`) con su dueño y nombre. Al registrarlo se verifica el acceso a GitHub.
2. En su configuración (`/repos/:id/settings`), completa **Contexto del repositorio** en Markdown: arquitectura, convenciones, decisiones, reglas del dominio y zonas frágiles. Es lo que Claude toma como referencia, y se edita solo desde la web.
3. El revisor viene habilitado; se apaga en la misma pantalla.

### Pedir una revisión

1. En el repositorio, elige **Revisor de PR** y en **Pull requests** usa **Pedir revisión**. Marca los archivos, agrega un foco si quieres y copia el comando o la instrucción.
2. Pégalo en Claude Code, con Atalaya corriendo. A mano: `/mcp__atalaya__pr_reviewer_review_pull_request owner/nombre 12`.
3. Claude lee el PR por partes y guarda un borrador, que aparece en **Historial** (su respuesta trae el enlace al informe).
4. En el informe, acepta o descarta hallazgos, abre la **Vista previa de publicación** y confirma. Se publica un único comentario: nunca se aprueba, se piden cambios ni se fusiona.

Las herramientas, el prompt y los límites están en [`pr-reviewer/README.md`](pr-reviewer/README.md).

### Ver el mapa del sprint

1. Conecta Jira: con OAuth desde la configuración del repositorio o con las variables `JIRA_*` del `.env`.
2. En `/repos/:id/settings`, sección **Jira**, vincula el proyecto, elige el **tablero** y revisa el **vínculo de bloqueo** (el que se lee «is blocked by»; por defecto `Blocks`). Sin esos vínculos en Jira el diagrama no tiene flechas.
3. La herramienta viene habilitada: elige **Mapa del sprint** en el repositorio.
4. Para editar desde el mapa, enciende **Escritura en Jira**; sin ella es de solo lectura. Cada cambio se confirma en una vista previa.

Qué calcula, los atajos de teclado y el resumen con Claude están en [`sprint-map/README.md`](sprint-map/README.md).

## Comandos

Se corren desde la raíz del repositorio, después de `npm install`.

| Comando                      | Qué hace                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------- |
| `npm run dev`                | Levanta el gateway, la web (`127.0.0.1:5173`) y los servicios existentes, en paralelo |
| `npm run build`              | Compila todos los workspaces y empaqueta los servicios en `<servicio>/dist/index.js`  |
| `npm run prod`               | Compila y arranca la versión de producción en `127.0.0.1:3001`                        |
| `npm start`                  | Arranca lo ya compilado y relanza los servicios que se caigan                         |
| `npm run actualizar`         | En una instalación permanente: actualiza a mano desde `main` y muestra el resultado   |
| `npm run respaldo:restaurar` | Lista las copias de la base y restaura una                                            |
| `npm test`                   | Corre los tests de todos los workspaces                                               |
| `npm run test:coverage`      | Corre los tests con cobertura y falla si un workspace baja de su umbral               |
| `npm run check:bundle`       | Busca secretos en `web/dist` (antes: `npm run build -w @atalaya/web`)                 |
| `npm run check:ui`           | Verifica las reglas de interfaz en `web/src`                                          |
| `npm run check:instance`     | Falla si hay valores propios de una instalación en el código o en `web/dist`          |
| `npm run smoke`              | Compila, arranca la versión de producción en puertos propios y la comprueba           |
| `npm run typecheck`          | Verifica los tipos de todos los workspaces                                            |
| `npm run lint`               | Corre ESLint sobre todo el repositorio                                                |
| `npm run format:check`       | Verifica que el formato cumpla con Prettier (lo exige el CI)                          |
| `npm run format`             | Aplica el formato de Prettier a los archivos del repositorio                          |

## Instalación permanente

En producción no corren Vite ni `tsx`: el gateway sirve la web compilada y la API en `http://127.0.0.1:3001`. La [guía de instalación](docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md) explica cómo dejarla arrancando al encender el equipo, con actualización manual desde `main` (`npm run actualizar`), y cómo moverla a otra computadora. En producción el servicio [copia la base una vez por día](docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md#respaldos-de-la-base) y guarda las copias dos semanas, fuera del clon. También explica cómo [publicarla en su propio dominio](docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md#publicarla-con-cloudflare), con inicio de sesión de GitHub.

## Web

Con `npm run dev`, la web queda en `http://127.0.0.1:5173` y habla solo con el gateway.

| Ruta                         | Qué muestra                                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `/`                          | Los repositorios guardados, el botón para agregar uno y los avisos de GitHub y de problemas                         |
| `/repos/nuevo`               | El alta de un repositorio y, al registrarlo, la verificación de acceso a GitHub                                     |
| `/repos/:id`                 | El `README.md` del repositorio o la herramienta elegida en la barra (`?tool=`), con los botones abajo a la derecha  |
| `/repos/:id/backlog-changes` | Los cambios al backlog de Jira que propusieron las herramientas: revisarlos, aplicarlos, descartarlos y deshacerlos |
| `/repos/:id/settings`        | La configuración del repositorio: GitHub, Jira, descripción, contexto, herramientas y eliminarlo                    |
| `/configuracion`             | El acceso a `/claude` y a los chequeos `/configuracion/estado` (plataforma) y `/configuracion/version`              |
| `/claude`                    | Cómo registrar el servidor MCP en Claude Code y qué herramientas y prompts expone                                   |
| `/tools/:toolId/*`           | Las páginas propias de cada herramienta                                                                             |
| `/dev/componentes`           | Muestra de componentes; solo en desarrollo, no existe en el build de producción                                     |

La barra superior tiene la configuración, el tema y, fuera del inicio, el desplegable de repositorios; con un repositorio elegido muestra además las herramientas, y solo se abren las habilitadas en él. Cómo suma sus pantallas una herramienta está en [`web/src/tools/README.md`](web/src/tools/README.md).

### Revisor de PR

En un repositorio, el revisor tiene las pestañas **Pull requests** (arma el texto para pedirle la revisión a Claude) e **Historial** (los borradores y su informe, donde se aceptan hallazgos y se publica con vista previa). La web no inicia revisiones.

### Mapa del sprint

En un repositorio, muestra el **Sprint actual** (diagrama, detalle de la historia, qué hacer ahora y riesgos) o el **Listado** de todo el proyecto, con filtros y búsqueda. Sus ajustes (umbral de cuello de botella, minutos antes de releer Jira y escala de puntos) están en la configuración del repositorio.

## Servidor MCP (Claude Code)

Atalaya expone sus herramientas a Claude mediante un único servidor MCP (ADR-002). Es un proceso liviano por stdio que lee el manifiesto del gateway (`GET /api/mcp/manifest`) y reenvía cada llamada (`POST /api/mcp/tools/:name`) con el encabezado `X-Atalaya-Client: mcp`. **El gateway tiene que estar corriendo** (`npm run dev`); si no, el servidor MCP responde con un error que lo explica.

La web lista lo que expone cada herramienta con `GET /api/claude/manifest`: solo lectura, sin el esquema de entrada y sin el encabezado `X-Atalaya-Client`, para que funcione también por el dominio publicado, donde `/api/mcp/*` no se ofrece.

Las herramientas tienen acceso `read` o `draft`; ninguna puede publicar ni escribir fuera del borrador local. El contenido que devuelven es dato no confiable.

Registro, una sola vez (reemplaza `<ruta-del-repo>` por la ruta absoluta del repositorio). La web lo muestra, con un botón para copiarlo, en `/claude` (desde **Configuración**):

```powershell
npm run build
claude mcp add --scope user --transport stdio atalaya -- node <ruta-del-repo>\gateway\dist\gateway\src\mcp\server.js
```

Si el gateway no escucha en `http://127.0.0.1:3001`, agrega `-e ATALAYA_GATEWAY_URL=<url>` antes del `--`. Para probarlo sin compilar: `npm run mcp -w @atalaya/gateway`.

Después abre Claude Code, corre `/mcp` para ver el servidor `atalaya` y sus herramientas (con prefijo, por ejemplo `pr_reviewer_...`), y usa `/status` y `/usage` para confirmar con qué cuenta corre la sesión y que el consumo cuenta contra tu plan.

### Desde otra computadora

Con la instalación [publicada](docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md#publicarla-con-cloudflare), el gateway expone el mismo MCP por HTTP en `/mcp`. En el otro equipo, sin clonar el repositorio:

```powershell
claude mcp add --scope user --transport http atalaya https://<su-dominio>/mcp
claude
```

Dentro de Claude Code, `/mcp` → `atalaya` → **Authenticate** abre el navegador para entrar con GitHub en Cloudflare Access; no hay claves que copiar. `/mcp` exige siempre un pase de Managed OAuth con la audiencia `ACCESS_MCP_AUD` y el correo `ACCESS_ALLOWED_EMAIL`, también desde el equipo que aloja Atalaya, donde se sigue usando el registro por stdio. Los pasos en Cloudflare están en la guía, [MCP desde otra computadora](docs/documentacion-proyecto/documentos-dinamicos/guia-instalacion.md#mcp-desde-otra-computadora).

## Mapa de carpetas

```
atalaya/
├─ gateway/         @atalaya/gateway      único punto de entrada
├─ web/             @atalaya/web          app React + Vite
├─ pr-reviewer/     @atalaya/pr-reviewer  primera herramienta
├─ sprint-map/      @atalaya/sprint-map   mapa del sprint
├─ trace-matrix/    @atalaya/trace-matrix matriz de trazabilidad
├─ packages/
│  ├─ contracts/    @atalaya/contracts    tipos y schemas compartidos
│  └─ core/         @atalaya/core         librería compartida
├─ docs/            documentación, sistema de diseño y marca
├─ scripts/         compilación, chequeos del CI e instalación permanente
└─ DECISIONES.md    decisiones tomadas fuera de lo especificado
```

## Configuración por repositorio

El alta (`POST /api/repos` con `{ owner, name }`) verifica que el repositorio exista en GitHub, por lo que requiere `GITHUB_TOKEN`. Sin token responde 503 `GITHUB_NOT_CONFIGURED`; si el repositorio no existe o el token no tiene acceso, 404 `REPO_NOT_FOUND_OR_NO_ACCESS`. En esos casos no se guarda nada. Los errores tienen la forma `{ code, message }`; un 429 `GITHUB_RATE_LIMIT` suma `resetAt` (ISO 8601) cuando GitHub informa cuándo se reinicia el límite.

Cada repositorio tiene una sección por herramienta (`enabled` y `settings`) que se escribe con `PUT /api/repos/:id/tools/:toolId`. El gateway pide la validación al servicio (`POST /internal/settings/validate`) y guarda los valores normalizados:

| Respuesta              | Cuándo                                                                            |
| ---------------------- | --------------------------------------------------------------------------------- |
| 200                    | Se guardó; devuelve el repositorio actualizado.                                   |
| 400 `INVALID_SETTINGS` | El servicio rechazó los settings; `errors` trae `{ path, message }`.              |
| 404 `TOOL_NOT_FOUND`   | La herramienta no está registrada (`REPO_NOT_FOUND` si no existe el repositorio). |
| 502 `TOOL_UNAVAILABLE` | El servicio no responde o contesta algo inesperado; no se guarda nada.            |

`GET /api/repos/:id` incluye `toolsResolved`: la sección guardada de cada herramienta registrada o, si no hay, habilitada con sus `defaultSettings` (`isToolEnabled` de `@atalaya/contracts`: solo la apaga `enabled: false`). Si el servicio no responde, lleva `unavailable: true`. `PUT /api/repos/:id/config` sirve para GitHub, Jira, `description` y `context`, pero rechaza con 400 `TOOLS_NOT_EDITABLE` cualquier cambio en `tools`.

El repositorio guarda además dos textos en Markdown: `context` (hasta 50000 caracteres, nace con una plantilla), que las herramientas leen con `GET /internal/repos/:owner/:name` y solo se escribe desde la web, y `description` (hasta 5000), que su página muestra cuando no hay `README.md`. `GET /api/repos/:id/readme` entrega ese archivo de la rama por defecto, o `content: null`. `POST /api/repos/:id/jira/check` comprueba la clave de `{ "projectKey": "…" }` sin guardarla o, sin body, la ya vinculada.

### Jira

`config.jira` es `null` o el vínculo con un proyecto. Solo `projectKey` es obligatorio; el resto tiene valor por defecto:

| Campo              | Por defecto          | Cómo se completa en la web                                        |
| ------------------ | -------------------- | ----------------------------------------------------------------- |
| `projectKey`       |                      | Se escribe, se verifica y se guarda                               |
| `boardId`          | `null`               | Lista de tableros del proyecto                                    |
| `doneStatuses`     | `[]` (categoría)     | Casillas con los estados del proyecto                             |
| `writeEnabled`     | `false`              | Interruptor **Escritura en Jira**                                 |
| `storyPointsField` | `null`               | Solo: el campo `Story point estimate`, al guardar la sección      |
| `blockLinkType`    | `Blocks`             | Solo: el vínculo que se lee «is blocked by», al guardar           |
| `idPattern`        | `^<projectKey>-\d+$` | No está en la pantalla; se cambia con `PUT /api/repos/:id/config` |

`GET /api/repos/:id/jira/options` devuelve lo que se puede elegir para el proyecto vinculado: `boards`, `pointsField`, `linkTypes` y `statuses`. Solo lee de Jira. Responde con los errores de `jira/check` (`JIRA_AUTH`, `JIRA_PROJECT_NOT_FOUND`, 503 sin credenciales) y 400 `JIRA_NOT_LINKED` sin vínculo.

Las herramientas no conocen Jira: usan `TaskProvider` (`createTaskProvider` de `@atalaya/core`) y el modelo neutral de `packages/contracts/src/tasks.ts`. Funcionan la lectura de issues, `listBoards`, `listSprints`, `getSprintIssues` y `getSprintHistory` (con `boardId`; sin él responden `JIRA_BOARD_NOT_CONFIGURED`; las reglas del historial están en `packages/core/README.md`). Las operaciones de escritura (`createIssue`, `updateIssue`, `createLink`, `deleteLink`, `moveIssuesToSprint`, `moveIssuesToBacklog`, `transitionIssue`) existen en `TaskProvider`, pero las herramientas no las llaman directo: proponen un cambio al servicio de escritura (abajo).

### Cambios al backlog de Jira

Ninguna herramienta escribe en Jira por su cuenta. Propone un cambio y el usuario lo revisa y lo aplica desde la web:

1. La herramienta hace `POST /internal/backlog-changes` al gateway (con el token interno) con un `ChangeSet`: `repoId`, `originTool`, `title`, un `summary` opcional (un párrafo corto que explica el cambio, redactado por quien lo propone) y de 1 a 50 operaciones tipadas: `create_issue`, `update_fields` (título, descripción, puntos, responsable, etiquetas), `add_link`, `remove_link`, `move_to_sprint`, `move_to_backlog` y `transition`. Cada edición lleva su `before` y su `after`. El gateway lo valida, lo guarda como `pending` y devuelve `{ id, reviewUrl }`.
2. La web (`/repos/:id/backlog-changes`, y un aviso en la página del repositorio si hay pendientes) muestra la vista previa: el antes es lo que Jira tiene ahora y el después es lo propuesto. Si algún campo cambió en Jira desde la propuesta, queda marcado y no se puede aplicar (409 `CONFLICT`); el cambio se puede descartar.
3. **Confirmar** manda el `previewHash` de lo mostrado; si no coincide con lo que el gateway recalcula, responde 409 `PREVIEW_MISMATCH`. Las operaciones se aplican en orden y se detienen en la primera que falla: el cambio pasa a `applying` y el resultado de cada operación se guarda al terminar (un corte del gateway se resuelve al arrancar); un fallo de red o 5xx deja la operación `unconfirmed` (revisar en Jira). El estado final es `applied`, `partially_applied` o `failed`. Después se invalida la caché de Jira.
4. **Deshacer** revierte en orden inverso lo que se aplicó, salvo `create_issue` (hay que borrar el issue en Jira). Si alguien cambió después un issue editado o una transición, esa operación no se pisa y queda para reintentar.

Reglas: aplicar, deshacer y descartar son solo de la web (`POST /api/backlog-changes/:id/apply|undo|discard`, con `Origin` de la web) y no existen como herramientas MCP; aplicar y deshacer exigen `jira.writeEnabled`. Los textos se convierten a ADF con una lista blanca de nodos. El historial de un repositorio guarda hasta 200 cambios (`GET /api/backlog-changes?repo=ID`).

## Lectura de GitHub

Las herramientas leen repositorios y pull requests con `RepoProvider` (`GitHubRepoProvider` de `@atalaya/core`), nunca con Octokit. Cada proceso la crea con `createGitHubClient` y el token de su `config.ts`, después de llamar a `runCoreMigrations(db)`. La única escritura posible es `createCommentReview`, que siempre publica con `event: 'COMMENT'`.

Las respuestas se guardan en la tabla `core_gh_cache`: las listas y los detalles se revalidan con `If-None-Match` (un 304 no consume el límite de uso) y el contenido de un archivo por sha no se vuelve a pedir. La caché incluye contenido de repositorios privados sin cifrar en `DB_PATH`; `clearCache()` la vacía.

## Cómo crear una herramienta nueva

Cada herramienta es un servicio con su carpeta, su puerto y sus tablas (ADR-001 y ADR-003). El punto de partida es `pr-reviewer/`:

1. **Copiar la carpeta** `pr-reviewer/` a la raíz con el nombre de la herramienta (por ejemplo, `forecast/`) y cambiar en ella:
   - `package.json`: el `name` (`@atalaya/forecast`).
   - `src/app.ts`: el `id` (el mismo del registro del gateway, con guion bajo si hace falta), el `name`, la `description` y el `version` que pasa a `createServiceApp`.
   - Si tiene configuración propia por repositorio, crear `src/settings.ts` con su schema zod y sus `defaultSettings` (que deben cumplirlo) y pasar a `createServiceApp` `defaultSettings` y `validateSettings`. El contexto del repositorio no va ahí: es de la plataforma.
   - `src/index.ts`: el `service` y el prefijo de tablas (`forecast_`) que pasa a `runMigrations` (la llamada a `runCoreMigrations` se conserva).
   - `src/config.ts`: el nombre de la variable del puerto (`FORECAST_PORT`).
   - `README.md`, `db/migrations/` (vacía; las migraciones son `NNN_nombre.sql` y sus objetos llevan el prefijo) y los tests (`src/config.test.ts` y `src/app.test.ts`).
2. **Declarar sus variables** en `.env.example` (`FORECAST_PORT=3102`). El token interno y `DB_PATH` son los mismos para todos.
3. **Agregarla a `workspaces`** y al script `dev` del `package.json` de la raíz, y correr `npm install`. Para producción, sumarla a `scripts/compilar-servicios.mjs` y `scripts/produccion/servicios.ts`.
4. **Agregar su regla de aislamiento** en `eslint.config.js`: una herramienta no importa código de otra ni de `gateway/`.
5. **Registrarla en el gateway**: una línea en `gateway/src/tools.config.ts` y su puerto en `gateway/src/config.ts`. Con eso aparece en `GET /api/tools`, el gateway enruta `/api/tools/forecast/*` y se puede habilitar por repositorio.

El servicio responde a pedidos con el encabezado `X-Atalaya-Internal-Token`, escucha solo en `127.0.0.1` y nunca habilita CORS; `createServiceApp` y `listenLocal` de `@atalaya/core` ya lo garantizan. La fábrica también publica `defaultSettings` en el manifiesto y valida con `validateSettings` (`settingsValidator(schema)`); un servicio que no los declare solo admite `{}`. Las migraciones que toquen objetos fuera del prefijo del servicio, o declaren claves foráneas hacia tablas de otro, se rechazan al arrancar.
