# @atalaya/core

Librería compartida por el gateway y los servicios (no es un servicio). Contiene el acceso a GitHub (`src/github/`), el acceso a Jira (`src/jira/`), la base de datos y los errores comunes. Ninguna herramienta importa código de Jira: usan `TaskProvider` (`createTaskProvider`).

## Secretos (`src/secrets/`)

`SecretStore` (`get`, `set`, `delete`, `list`) guarda los secretos de la plataforma. Los nombres salen de la lista cerrada `SECRET_NAMES` (`GITHUB_TOKEN`, `JIRA_API_TOKEN`, `INTERNAL_TOKEN`); otro nombre se rechaza sin repetirlo. `list` devuelve solo nombres. Dos backends, elegidos con `SECRETS_BACKEND`:

- `env` (por defecto, CI y tests): lee de las variables de entorno, de solo lectura.
- `os`: Windows Credential Manager mediante `@napi-rs/keyring`, que se carga solo con este backend. Entradas `atalaya/<installationId(raíz del clon)>` + nombre del secreto. Es del usuario de Windows y su cifrado depende de su contraseña: sirve para tu usuario, no para la cuenta del servicio.
- `machine` (FIX-05): `secretos.json` en `%ProgramData%\Atalaya\<installationId>` con un valor por secreto, cifrado con DPAPI de ámbito de equipo (`createPowerShellDpapi`: PowerShell del sistema, datos por la entrada estándar). No depende de la contraseña de ninguna cuenta, así que resetearla no lo borra. El acceso lo da la carpeta (la crea `tareas.ps1 secretos` con permisos de solo lectura para la cuenta del servicio).

En `os` y `machine`, si un secreto falta en el almacén pero está en el entorno, se usa y se avisa (sin el valor).

Cada servicio llama a `resolveSecretEnv(nombres, { root })` antes de `loadConfig(env)`: devuelve el entorno del proceso sin ningún secreto salvo los suyos. `loadConfig` sigue siendo síncrono. Los tests usan un doble de `Keyring` (ver `secrets.test.ts`).

## Historial de sprints de Jira

`TaskProvider.getSprintHistory(config, { lastClosed?, onCalls? })` devuelve un `SprintHistory` por cada uno de los últimos `lastClosed` sprints cerrados (por defecto 10, los de `completeDate` más reciente). Necesita `boardId` configurado: sin él responde `JIRA_BOARD_NOT_CONFIGURED`, igual que `listSprints`. `onCalls` recibe al terminar cuántos pedidos se hicieron a Jira (los reintentos de un 429 no se cuentan).

El cálculo es una función pura (`computeSprintHistory`, `src/jira/sprintHistory.ts`) que recibe los issues del sprint y el historial de cambios de cada uno (`GET /rest/api/3/issue/{key}/changelog`). Reglas, con `inicio = startDate` y `cierre = completeDate`:

| Campo         | Qué cuenta                                                                                                 | Puntos que usa              |
| ------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------- |
| `committed`   | Estaba en el sprint al inicio (una entrada exactamente en `startDate` cuenta como comprometida).           | Los que tenía **al inicio** |
| `added`       | Entró después del inicio y seguía en el sprint al cierre.                                                  | Los que tenía al cierre     |
| `removed`     | Estuvo en el sprint (al inicio o porque entró después) y ya no estaba al cierre.                           | Los que tenía al cierre     |
| `completed`   | Estaba en el sprint al cierre y en un estado terminado en ese momento (`doneStatuses` o categoría `done`). | Los **finales**, al cierre  |
| `carriedOver` | Estaba en el sprint al cierre y no estaba terminado: sigue en otro sprint o volvió al backlog.             | —                           |

**Re-estimaciones.** Un issue que se re-estima durante el sprint cuenta en `committed` con los puntos que tenía al inicio y en `completed` con los finales. Así `committed` refleja lo que el equipo se comprometió a hacer y `completed` lo que de verdad entregó. Un issue que entra y sale dentro del sprint cuenta en `removed` y no en `added`.

**Cuentas.** Todo issue que está en el sprint al cierre o terminó (`completed`) o no (`carriedOver`), así que `committed + added - removed = completed + carriedOver` en cantidad de issues. Jira saca los issues del sprint al cerrarlo unos segundos después de `completeDate`; esos cambios cuentan después del cierre, no como `removed`.

**Sin historial.** Si falta el campo de puntos (`storyPointsField`), los `points` de todos los totales son `null`; si falta el historial de un issue (sin permiso, error o más de 20 páginas) o el sprint no tiene fechas, ese issue se cuenta como comprometido con su estado de hoy. En ambos casos el sprint sale con `historyComplete: false` y nunca falla, salvo por credenciales inválidas. También queda en `false` si un issue estaba en un estado que ya no existe en el proyecto (no se puede saber si estaba terminado, salvo que esté en `doneStatuses`) y si la lectura de issues llegó al tope de páginas (`JIRA_MAX_PAGES`).

**Limitación de `removed`.** Los issues del sprint se leen con `sprint = <id>`, que no devuelve los que se quitaron y quedaron sin ningún sprint (en el backlog). `removed` cubre los quitados que siguen en algún otro sprint.

**Costo.** Se pide el historial de cada issue de cada sprint cerrado (dentro de una llamada, el de un issue que reaparece en varios sprints se pide una sola vez): con 10 sprints de unos 30 issues son unos 300 pedidos. Con `CachedTaskReader` (abajo) eso se paga una sola vez por sprint.

## Caché de Jira

`createCachedTaskReader({ provider, db, baseUrl, ttlSeconds? })` envuelve un `TaskProvider` y guarda sus lecturas en `core_jira_cache (scope, cache_key, payload_json, fetched_at)`. `TaskProvider` no cambia: el lector tiene las mismas lecturas (`searchIssues`, `getIssue`, `listBoards`, `listSprints`, `getSprintIssues`, `getSprintHistory`), cada una con `{ refresh? }`, y devuelve `{ data, cachedAt, stale }`.

- **Clave.** `scope` es `<sitio>/<projectKey>` (por ejemplo `ejemplo.atlassian.net/DEMO`). `cache_key` es `<operación>:<parámetros>@<huella>`, como `sprint-issues:42@3fa9…`. La huella resume la configuración de Jira del repositorio (tablero, campo de puntos, estados terminados, etc., sin `writeEnabled`): si cambia, es otra entrada, porque cambia lo que se calcula.
- **Vencimiento.** Issues, tableros y sprints vencen a los `JIRA_CACHE_TTL_SECONDS` (por defecto 300; lo lee el gateway). El historial de un sprint **cerrado y completo** (`historyComplete: true`) no vence nunca y no se vuelve a pedir; uno incompleto vence como el resto.
- **`refresh: true`** ignora la caché, consulta a Jira y actualiza `cachedAt`. En `getSprintHistory` vuelve a pedir también los historiales completos (es un pedido explícito y caro).
- **`stale: true`.** Si Jira no responde (`JIRA_UNAVAILABLE`: red caída, 5xx, 429 agotado, formato inesperado) y hay un dato guardado, aun vencido, se devuelve ese con su `cachedAt` original. Los demás errores (credenciales, permisos, no encontrado) no se tapan con la caché. En `getSprintHistory` también aplica a los historiales: si Jira no responde, se devuelven los guardados (aunque hayan vencido o se haya pedido `refresh`); si a algún sprint no le queda ninguno, falla.
- **`invalidate(config, prefixes?)`.** Borra las entradas del proyecto cuya clave empieza con alguno de los prefijos (`issue:DEMO-1`, `search:`, `sprints:`…); sin prefijos, todas menos el historial de sprints cerrados. Lo llama el servicio de escritura del gateway (ATAL-49) tras aplicar un cambio.
- **Lecturas simultáneas.** Varias lecturas iguales a la vez comparten un solo pedido a Jira. Un `invalidate` que ocurre mientras se carga un dato evita que ese dato (anterior al cambio) se guarde, y una lectura posterior al `invalidate` no se suma a la que empezó antes. Vale dentro de un mismo proceso.
- **Poda.** Al crear el lector se borran las entradas pedidas hace más de 30 días, salvo el historial de sprints cerrados. La tabla guarda en claro lo que devuelve Jira (descripciones, asignados, etiquetas) en `data/atalaya.db`, igual que `core_gh_cache` con GitHub.
- `getSprintHistory` guarda cada sprint por separado: pedir 5 sprints después de 10 no repite pedidos. Al proveedor solo le pide los que faltan (`sprintIds`). `onCalls` cuenta los pedidos de esa parte; con todo en caché recibe 0.

## Escritura en Jira

`JiraProvider` (`TaskProvider`) escribe con `src/jira/writes.ts`: `createIssue`, `updateIssue`, `createLink`, `deleteLink`, `moveIssuesToSprint`, `moveIssuesToBacklog` (hasta 50 claves) y `transitionIssue`. No son lecturas: no se reintentan en un 429 y todo error se traduce a un código (`JIRA_WRITE_FORBIDDEN`, `JIRA_WRITE_INVALID`, `JIRA_ISSUE_NOT_FOUND`, `JIRA_TRANSITION_NOT_AVAILABLE`…). Las claves deben ser del proyecto vinculado.

- **Texto a ADF.** `markdownToSafeAdf` (`src/jira/markdown.ts`) convierte Markdown con `marklassian` (versión exacta, sin `^`) y pasa el resultado por una lista blanca de nodos y marcas: bloquea el nodo de extensión `<adf>`, los enlaces que no sean `http`, `https` o `mailto` y las imágenes externas. Un nodo desconocido se vuelve un párrafo `[contenido no soportado]`. Tope de 32.000 caracteres.
- **Vínculos.** Para «X bloquea a Y» Jira recibe `inwardIssue = X` y `outwardIssue = Y`; `is_blocked_by` lo invierte. `createLink` lee el vínculo creado para confirmarlo.
- **Estados.** `transitionIssue` recibe el nombre del estado de destino y busca la transición que llega a él; si no está disponible, 409.

## Fixtures de Jira

Los tests del adaptador corren contra respuestas grabadas en `test/fixtures/jira/` con un cliente falso (`src/jira/fixtures.test.ts`): sin red ni credenciales, también en CI. Para renovarlas:

1. Fuera del repositorio: `node --env-file=.env scripts/capture-jira-fixture.ts <PROYECTO> <idTablero> <carpeta>` (solo lecturas; `JIRA_BASE_URL` debe ser `https://<sitio>.atlassian.net`). Pide solo los campos que lee el adaptador, no `*all`.
2. `node scripts/anonymize-jira-fixture.ts <carpeta> packages/core/test/fixtures/jira`: de cada issue conserva solo los campos que lee el adaptador (descarta comentarios, componentes, versiones, adjuntos y campos personalizados de texto) y reemplaza nombres, correos, `accountId`, URL del sitio, avatares, resúmenes y descripciones por valores ficticios estables; no escribe nada si queda algo identificable.
3. Correr `npm run format` (el anonimizador no escribe con el formato de Prettier), revisar el resultado a mano (etiquetas, versiones o campos personalizados con texto libre) y correr `npm test`: `scripts/anonymize-jira-fixture.test.ts` falla si algún fixture tiene correos, dominios `atlassian.net` reales, `accountId` con formato real hosts de Atlassian o Jira (`*.atlassian.com`, `*.jira.com`) o avatares de Atlassian o Gravatar.

Los fixtures actuales están armados con la estructura de las respuestas reales (proyecto ficticio `DEMO`) y pasados por el anonimizador.
