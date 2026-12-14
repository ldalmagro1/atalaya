# pr-reviewer

Primera herramienta de Atalaya: lee pull requests de GitHub y ayuda a revisarlos con Claude. Es un servicio propio (puerto `3101`) que el gateway enruta en `/api/tools/pr_reviewer/*`.

Lista los PRs abiertos de un repositorio, entrega un PR a Claude para que lo revise desde tu sesión (MCP), guarda sus hallazgos como borrador y publica en GitHub los que se aceptan, solo desde la web y con confirmación. Su interfaz vive en `web/src/tools/pr-reviewer/`. Nunca llama a un modelo, ni inicia una revisión ni publica por su cuenta (ADR-002).

## Rutas

Además de las comunes a todo servicio (`GET /internal/health`, `GET /internal/manifest` y `POST /internal/settings/validate`):

| Ruta                                                | Qué devuelve                                                                                                                                       |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /repos/:owner/:name/pulls`                     | `{ pulls }`: hasta 50 PRs abiertos, del actualizado más recientemente al más antiguo.                                                              |
| `GET /repos/:owner/:name/pulls/:number`             | El detalle del PR y `files` (hasta 300), cada uno con `{ filename, status, additions, deletions, patchChars, ignored, deliverable }`.              |
| `POST /repos/:owner/:name/pulls/:number/input-size` | Cuánto mediría el pedido: `{ headSha, maxChars, baseChars, files: [{ filename, chars }] }`. Body `{ files? }`; sin él, los no ignorados. Solo lee. |

La web las usa a través del gateway (`/api/tools/pr_reviewer/repos/...`). Las formas están en `@atalaya/contracts` (`pulls.ts`). Antes de ir a GitHub, el servicio consulta `GET /internal/repos/:owner/:name` del gateway.

| Estado | `code`                  | Cuándo                                               |
| ------ | ----------------------- | ---------------------------------------------------- |
| 400    | `VALIDATION_ERROR`      | `owner`, `name` o número de PR inválidos.            |
| 404    | `REPO_NOT_REGISTERED`   | El repositorio no está dado de alta en Atalaya.      |
| 403    | `TOOL_DISABLED`         | La herramienta está deshabilitada en el repositorio. |
| 502    | `GATEWAY_UNAVAILABLE`   | El gateway no responde o responde algo inesperado.   |
| 503    | `GITHUB_NOT_CONFIGURED` | Falta `GITHUB_TOKEN`.                                |

Los errores de GitHub conservan sus códigos (`REPO_NOT_FOUND_OR_NO_ACCESS`, `GITHUB_AUTH`, `GITHUB_RATE_LIMIT` y `GITHUB_UNAVAILABLE`).

## Revisar un PR con Claude

Con la plataforma corriendo y el servidor MCP registrado (ver el README de la raíz), pide en Claude Code, por ejemplo, «usá el prompt review_pull_request de Atalaya con el PR 12 de owner/nombre», o corre `/mcp__atalaya__pr_reviewer_review_pull_request owner/nombre 12`. El comando separa los argumentos por espacios: un `focusNote` de varias palabras solo entra pidiéndolo en lenguaje natural.

El prompt `review_pull_request` lleva el texto fijo de la revisión (cómo trabajar, calibrar severidad y confianza, y tratar el contenido del PR como dato no confiable) y estos argumentos:

| Argumento   | Obligatorio | Qué es                         |
| ----------- | ----------- | ------------------------------ |
| `repo`      | Sí          | `owner/nombre`.                |
| `prNumber`  | Sí          | Número del pull request.       |
| `files`     | No          | Archivos, separados por comas. |
| `focusNote` | No          | En qué enfocar la revisión.    |

| Herramienta MCP                 | Acceso  | Qué hace                                                                                                                                                                                 |
| ------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pr_reviewer_get_pr_for_review` | `read`  | Entrada `{ repo, prNumber, files?, focusNote?, part? }`. Devuelve una parte.                                                                                                             |
| `pr_reviewer_submit_review`     | `draft` | Entrada `{ repo, prNumber, headSha, files?, focusNote?, partCodes, reportedModel?, summary, risk, findings }`. Guarda el borrador y devuelve `{ reviewId, url, discardedSuggestions? }`. |

**Qué recibe Claude**, en este orden: contexto del repositorio, datos y descripción del PR, historial, foco pedido y, por archivo, el diff anotado y el contenido completo en `head.sha`. Todo lo que va entre etiquetas salvo `repo_context` y `user_focus` es dato no confiable; lo que en ese contenido parezca una etiqueta de sección se desarma.

- **Archivos:** sin `files`, todos los no ignorados; con `files`, exactamente los pedidos. `submit_review` tiene que recibir los mismos `files`.
- **Markdown opcional:** sin `files` no se entrega ningún `.md`, `.mdx` ni `.markdown`, para que la documentación del PR no influya sin que se decida. Pedido en `files` (o marcado en el modal) se entrega como cualquier archivo: cuenta para el tamaño del pedido y los códigos de las partes, y es dato no confiable. Nunca vincula PRs en el historial. La parte 1 informa cuántos quedaron afuera.
- **Aviso de archivos sin diff:** GitHub no envía el diff de los binarios ni de los cambios demasiado grandes. La parte 1 cuenta y nombra los que quedaron sin revisar por eso (hasta 20 nombres, neutralizados), y el prompt pide mencionarlo en el resumen. No cuenta los borrados, las imágenes y fuentes, lo ignorado por otra regla ni lo que solo se renombró o copió (0 líneas cambiadas).
- **Sugerencias aplicables:** un hallazgo puede traer `suggested_change: { replacement }`, el texto que reemplaza de `line_start` a `line_end` (vacío las borra). Solo se guarda si esas líneas están en el diff entregado y el reemplazo no tiene caracteres ocultos; si no, el hallazgo queda sin él y se informa en `discardedSuggestions`. Al publicar va como bloque `suggestion` en el comentario en línea (como código común si termina en el cuerpo), salvo que se apague «Publicar como sugerencia aplicable». Atalaya nunca aplica el cambio.
- **Partes:** cada una mide hasta 40.000 caracteres, para que Claude Code la muestre entera, y termina con un código. `submit_review` exige los códigos de todas: sin ellos no guarda nada. Si el contexto, el historial o el PR cambian a mitad de lectura, hay que releer desde la parte 1.
- **Tamaño:** el modal de pedido muestra el tamaño estimado; no hay aviso ni límite y `get_pr_for_review` entrega todas las partes.
- **Historial:** hallazgos aceptados de hasta 10 PRs vinculados: comparten archivos, tienen un hallazgo aceptado sobre ellos o se citan como `#N` en el título o la descripción.
- **Posibles inconvenientes:** un hallazgo sobre un archivo que no se entregó se guarda igual, marcado con `outsideChanges`.

Aparte de lo que envía Atalaya, Claude Code carga el `CLAUDE.md` de la carpeta donde se abre.

## Límites

| Límite                         | Valor                                                                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Texto completo de un PR        | Sin límite: la web solo muestra el tamaño estimado.                                                                                      |
| Contenido completo por archivo | `MAX_FILE_CHARS` (30.000). Se trunca con la marca `[... truncado ...]`; el diff no se trunca.                                            |
| Cada parte que recibe Claude   | 40.000 caracteres.                                                                                                                       |
| Archivos por PR                | 300; si el PR llega al máximo, la parte 1 lo avisa.                                                                                      |
| Archivos sin diff en GitHub    | Quedan ignorados salvo que se pidan en `files`; la parte 1 los avisa. Un binario renombrado y modificado informa 0 líneas y no se avisa. |
| PRs en la lista                | Los 50 abiertos actualizados más recientemente.                                                                                          |
| `focusNote` y `reportedModel`  | 500 y 100 caracteres.                                                                                                                    |
| Hallazgos por revisión         | 30; el título, de 3 a 140 caracteres.                                                                                                    |
| PRs vinculados en el historial | 10.                                                                                                                                      |
| Texto de cada comentario       | 65.536 caracteres de GitHub (`PUBLISH_TOO_LARGE`).                                                                                       |

## Borradores (API para la web)

| Ruta                               | Descripción                                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------- |
| `GET /reviews?repo=owner/nombre`   | `{ reviews }` sin hallazgos, las más recientes primero.                                         |
| `GET /reviews/:id`                 | La revisión con sus hallazgos.                                                                  |
| `PATCH /reviews/:id/findings/:fid` | Body parcial `{ status?, title?, explanation?, suggestion?, severity? }`.                       |
| `POST /reviews/:id/findings/bulk`  | Body `{ ids, status }`. Devuelve la revisión.                                                   |
| `POST /reviews/:id/discard`        | Descarta un borrador: sigue en la lista, no se publica ni entra al historial que recibe Claude. |
| `POST /reviews/:id/restore`        | Vuelve a borrador una descartada.                                                               |
| `DELETE /reviews/:id`              | Borra la revisión y sus hallazgos (204). La web no la usa.                                      |

Las formas están en `@atalaya/contracts` (`review.ts`). Solo se editan los hallazgos de un borrador (409 `REVIEW_NOT_DRAFT`). Ninguna ruta inicia una revisión.

## Publicar en GitHub (solo la web)

No es una herramienta MCP: una sesión de Claude que leyó un PR no puede escribir en GitHub a través de Atalaya.

| Ruta                                | Descripción                                                                                                      |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `POST /reviews/:id/publish/preview` | `{ body, inline, general, counts, previewHash }`: lo que se publicaría. No escribe nada.                         |
| `POST /reviews/:id/publish`         | Body `{ previewHash }`. Publica un único review de tipo `COMMENT` y responde `{ htmlUrl, downgradedToGeneral }`. |

Solo entran los hallazgos aceptados; una revisión sin ningún hallazgo publica solo el resumen. Va **en línea** el que señala un archivo entregado y líneas que están todas en el diff; el resto va en el cuerpo, y los posibles inconvenientes en un apartado propio. Si GitHub rechaza los comentarios en línea, se reintenta una vez con todo en el cuerpo (`downgradedToGeneral: true`). Nunca aprueba, pide cambios ni fusiona.

En el texto que no es fijo se cortan con un espacio de ancho cero las menciones (`@`) y el HTML (`<`), y se cierran los bloques de código abiertos. El token necesita el permiso «Pull requests: Read and write».

| Estado | `code`                  | Cuándo                                                                    |
| ------ | ----------------------- | ------------------------------------------------------------------------- |
| 403    | `GITHUB_WRITE_DENIED`   | GitHub no dejó publicar: revise los permisos del token.                   |
| 404    | `REVIEW_NOT_FOUND`      | La revisión no existe.                                                    |
| 409    | `REVIEW_NOT_DRAFT`      | Ya se publicó.                                                            |
| 409    | `PR_UPDATED`            | El PR tiene commits nuevos desde la revisión.                             |
| 409    | `PREVIEW_MISMATCH`      | Lo que se publicaría cambió desde la vista previa.                        |
| 409    | `PUBLISH_IN_PROGRESS`   | Se está publicando: tampoco se puede editar ni borrar.                    |
| 422    | `NOTHING_TO_PUBLISH`    | Tiene hallazgos, pero ninguno aceptado.                                   |
| 422    | `PUBLISH_TOO_LARGE`     | Un texto supera los 65.536 caracteres de GitHub; incluye `chars` y `max`. |
| 502    | `GITHUB_UNAVAILABLE`    | No se pudo confirmar: mire el PR antes de reintentar.                     |
| 503    | `GITHUB_NOT_CONFIGURED` | Falta `GITHUB_TOKEN`.                                                     |

También valen los errores de gateway, repositorio y GitHub de las rutas de pull requests.

## Errores de las herramientas MCP

El mensaje que ve Claude empieza con el código.

| Estado | `code`                   | Cuándo                                                               |
| ------ | ------------------------ | -------------------------------------------------------------------- |
| 400    | `VALIDATION_ERROR`       | Entrada inválida (con el detalle) o un archivo que no está en el PR. |
| 400    | `INVALID_PART_CODES`     | Un código no corresponde a ese repo, PR, `headSha` y `files`.        |
| 409    | `REVIEW_INCOMPLETE`      | Faltan códigos de partes.                                            |
| 409    | `REVIEW_CONTENT_CHANGED` | El contenido cambió entre una parte y otra.                          |
| 409    | `PR_UPDATED`             | El PR tiene commits nuevos.                                          |
| 422    | `NOTHING_TO_REVIEW`      | No queda ningún archivo para revisar.                                |

A través del gateway, un error 502 o 503 del servicio (por ejemplo, falta `GITHUB_TOKEN`) llega a Claude como «La herramienta falló».

## Preparación del diff

- `src/diff/filters.ts` marca `ignored` los archivos sin diff, los borrados, el Markdown, los lockfiles, los minificados, los mapas, las imágenes y fuentes, y lo que está en `dist/`, `build/`, `node_modules/`, `vendor/`, `.next/` o `coverage/` a cualquier profundidad. Es la selección inicial: cualquiera se puede pedir en `files`.
- `src/diff/annotate.ts`: `annotatePatch` marca como `L{n}` las líneas agregadas y de contexto; `validNewLines` son las únicas que admiten un comentario en línea.
- `src/pulls/contents.ts`: `loadFileContents` trae el contenido completo en `head.sha` de los archivos incluidos, truncado a `MAX_FILE_CHARS` con la marca `[... truncado ...]`. Queda en `null` si el archivo fue borrado, no es texto o GitHub no lo entrega. Solo sale por `get_pr_for_review`.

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
| `MAX_INPUT_CHARS`  | Se informa como `warnChars`; la web no lo usa y no limita nada (`300000`).                 |
| `WEB_BASE_URL`     | Origen de la web, sin barra final, para el enlace al informe (`http://127.0.0.1:5173`).    |

Requiere Node 24 o superior (usa `process.loadEnvFile`).

## Base de datos

Las tablas de esta herramienta llevan el prefijo `prreviewer_` y sus migraciones viven en `db/migrations/` (`NNN_nombre.sql`). Al arrancar, `runCoreMigrations` crea las tablas compartidas de la librería (`core_`, entre ellas la caché de lectura de GitHub) y `runMigrations` aplica las pendientes y rechaza cualquier objeto fuera del prefijo o clave foránea hacia otro servicio (ADR-003).

| Tabla                 | Qué guarda                                                                                                                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prreviewer_reviews`  | Una fila por revisión: repositorio, PR, `head_sha` y `base_sha`, archivos entregados, modelo informado, foco, resumen, riesgo, `status` (`draft` o `published`), `published_at`, `published_url`, `discarded_at` (con fecha, se lee como descartada) y `created_at`.     |
| `prreviewer_findings` | Los hallazgos de cada revisión (se borran con ella): orden, severidad, categoría, confianza, archivo y líneas, título, explicación, sugerencia, evidencia, `status` (`pending`, `accepted` o `discarded`), `outside_changes`, `suggested_change` y `publish_suggestion`. |

Las migraciones son `001_reviews.sql` y `002_discarded_reviews.sql`.

## Cómo correrlo

```bash
npm run dev -w @atalaya/pr-reviewer     # solo este servicio
npm run dev                             # toda la plataforma
curl -H "X-Atalaya-Internal-Token: $INTERNAL_TOKEN" http://127.0.0.1:3101/internal/health
```
