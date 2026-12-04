# pr-reviewer

Primera herramienta de Atalaya: lee pull requests de GitHub y ayuda a revisarlos con Claude. Es un servicio propio (puerto `3101`) que el gateway enruta en `/api/tools/pr_reviewer/*`.

Hoy lista los PRs abiertos de un repositorio, muestra el detalle de cada uno y prepara el diff para revisarlo. Las herramientas MCP, la publicación y la interfaz llegan en las historias del épico.

## Rutas

Además de las comunes a todo servicio (`GET /internal/health`, `GET /internal/manifest` y `POST /internal/settings/validate`):

| Ruta                                    | Qué devuelve                                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `GET /repos/:owner/:name/pulls`         | `{ pulls }`: hasta 50 PRs abiertos, del actualizado más recientemente al más antiguo.                                    |
| `GET /repos/:owner/:name/pulls/:number` | El detalle del PR y `files` (hasta 300), cada uno con `{ filename, status, additions, deletions, patchChars, ignored }`. |

La web las usa a través del gateway (`/api/tools/pr_reviewer/repos/...`). Las formas están en `@atalaya/contracts` (`pulls.ts`). Antes de ir a GitHub, el servicio consulta `GET /internal/repos/:owner/:name` del gateway.

| Estado | `code`                  | Cuándo                                               |
| ------ | ----------------------- | ---------------------------------------------------- |
| 400    | `VALIDATION_ERROR`      | `owner`, `name` o número de PR inválidos.            |
| 404    | `REPO_NOT_REGISTERED`   | El repositorio no está dado de alta en Atalaya.      |
| 403    | `TOOL_DISABLED`         | La herramienta está deshabilitada en el repositorio. |
| 502    | `GATEWAY_UNAVAILABLE`   | El gateway no responde o responde algo inesperado.   |
| 503    | `GITHUB_NOT_CONFIGURED` | Falta `GITHUB_TOKEN`.                                |

Los errores de GitHub conservan sus códigos (`REPO_NOT_FOUND_OR_NO_ACCESS`, `GITHUB_AUTH`, `GITHUB_RATE_LIMIT` y `GITHUB_UNAVAILABLE`).

## Preparación del diff

- `src/diff/filters.ts` marca `ignored` los archivos sin diff, los borrados, los lockfiles, los minificados, los mapas, las imágenes y fuentes, y lo que está en `dist/`, `build/`, `node_modules/`, `vendor/`, `.next/` o `coverage/` a cualquier profundidad. Es solo la selección inicial.
- `src/diff/annotate.ts`: `annotatePatch` marca como `L{n}` las líneas agregadas y de contexto; `validNewLines` son las únicas que admiten un comentario en línea.
- `src/pulls/contents.ts`: `loadFileContents` trae el contenido completo en `head.sha` de los archivos incluidos, truncado a `MAX_FILE_CHARS` con la marca `[... truncado ...]`. Queda en `null` si el archivo fue borrado, no es texto o GitHub no lo entrega. Ninguna ruta lo expone.

Todo lo que viene de GitHub (títulos, descripciones, diffs y contenido) es dato no confiable.

## Configuración por repositorio

El revisor no tiene settings propios: solo se habilita o deshabilita (sin sección guardada está habilitado). El contexto del repositorio es de la plataforma (`config.context`).

No hay selección de proveedor ni de modelo de IA: la revisión la hace Claude desde la sesión del usuario (ADR-002).

## Variables de entorno

`src/config.ts` lee y valida, una sola vez, estas variables del `.env` de la raíz (ver `.env.example`):

| Variable           | Qué es                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `PR_REVIEWER_PORT` | Puerto local del servicio (`3101`).                                                        |
| `INTERNAL_TOKEN`   | Secreto de 32 caracteres o más; todo pedido debe traerlo en `X-Atalaya-Internal-Token`.    |
| `DB_PATH`          | Base SQLite compartida (`./data/atalaya.db`); una ruta relativa parte de la raíz del repo. |
| `GATEWAY_PORT`     | Puerto del gateway en `127.0.0.1` (`3001`).                                                |
| `GITHUB_TOKEN`     | Opcional: sin él, el servicio arranca y las rutas de pull requests responden 503.          |
| `MAX_FILE_CHARS`   | Máximo del contenido completo de cada archivo (`30000`).                                   |

Requiere Node 24 o superior (usa `process.loadEnvFile`).

## Base de datos

Las tablas de esta herramienta llevan el prefijo `prreviewer_` y sus migraciones viven en `db/migrations/` (`NNN_nombre.sql`). Al arrancar, `runCoreMigrations` crea las tablas compartidas de la librería (`core_`, entre ellas la caché de lectura de GitHub) y `runMigrations` aplica las pendientes y rechaza cualquier objeto fuera del prefijo o clave foránea hacia otro servicio (ADR-003).

## Cómo correrlo

```bash
npm run dev -w @atalaya/pr-reviewer     # solo este servicio
npm run dev                             # toda la plataforma
curl -H "X-Atalaya-Internal-Token: $INTERNAL_TOKEN" http://127.0.0.1:3101/internal/health
```
