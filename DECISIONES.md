# Decisiones fuera de lo especificado

Decisiones tomadas durante ATAL-5 que la historia no fijaba.

- **`/iniciar-US` sin subagentes.** El comando lee Jira, explora el repo y arma el plan directamente en la sesión, sin delegar en subagentes.
- **`/iniciar-US` no commitea por su cuenta ni suma coautor.** Los commits solo se hacen con autorización explícita del usuario y sin línea `Co-Authored-By`.

- **Paquetes compartidos sin paso de build.** `@atalaya/contracts` y `@atalaya/core` exponen `src/index.ts` directamente (`exports`), para que `typecheck` y `lint` funcionen en un clon limpio sin compilar antes. Su script `build` es `tsc --noEmit`. Los consumen `tsx`, Vite y `tsc` con `moduleResolution: Bundler`.
- **Salida de build de los servicios.** `gateway` y `pr-reviewer` compilan con `rootDir: ".."`, por lo que `dist/` refleja la estructura del repositorio. Es suficiente para un placeholder; se revisa en ATAL-6 si hace falta ejecutar desde `dist/`.
- **Aislamiento entre herramientas con ESLint.** La regla `no-restricted-imports` en `eslint.config.js` prohíbe que `pr-reviewer`, `gateway` y `web` se importen entre sí, por nombre de paquete o por ruta relativa. Se verificó que falla con un import prohibido.
- **ESLint sin `@eslint/js` ni `globals`.** No están en la lista de dependencias permitidas; se usa solo `typescript-eslint` (recomendado) y `eslint-config-prettier`.
- **Prettier.** `singleQuote`, `trailingComma: all`, `printWidth: 100` y `endOfLine: lf`. `lint` no verifica el formato. Se agrega `.gitattributes` con `* text=auto eol=lf`.
- **TypeScript.** Además de `strict`, se activan `noUncheckedIndexedAccess` y `noImplicitOverride`.
- **Placeholders.** Cada servicio importa `serviceBanner` de `@atalaya/contracts` e imprime su nombre, lo que prueba que el paquete se resuelve.
- **Web.** Vite está fijo a `127.0.0.1:5173` con `--strictPort`, como indica ADR-001.

## ATAL-22

- **CI.** `actions/checkout@v4` y `actions/setup-node@v4`, un solo job en `ubuntu-latest`, `permissions: contents: read` y `concurrency` que cancela runs obsoletos del mismo ref.
- **Nombre de ramas.** Se usa `ATAL-N-slug` (mayúsculas), como genera `/iniciar-US`, en lugar del `atal-N-slug` de la nota de la historia.
- **`.claude/`** se agrega a `.gitignore`.
- **Lockfile y `npm ci` en Linux.** El lock generado en Windows omitía `@emnapi/core` y `@emnapi/runtime` (dependencias del binding wasm opcional), y `npm ci` fallaba en el runner. Se agregan como `devDependencies` exactas (`2.0.0-beta.2`) para que el lock quede completo en cualquier plataforma.
- **CI desglosado.** Cada paso (Typecheck, Lint, Formato, Tests, Build) es un job propio, definido con una matriz, para que cada uno aparezca como un chequeo separado en el PR. `fail-fast: false` deja correr todos aunque uno falle. Al activar la protección de `main`, exigir los cinco chequeos.
- **Secretos, tres capas.** (1) Hook de pre-commit con husky y `secretlint` (paquete de npm, sin binarios que instalar; se activa solo con `npm install` por el script `prepare`); `npm run secrets:check` lo corre sobre todo el repo. (2) Job `Secretos` en el CI con `gitleaks-action`, que escanea el historial del PR con `fetch-depth: 0`; es un sexto chequeo a exigir en la protección de `main`. (3) Secret scanning y push protection de GitHub, que ya vienen activos en repos públicos. Los patrones genéricos de GitHub (`secret_scanning_non_provider_patterns`) no están disponibles en el plan gratuito: la API los rechaza y la opción no aparece en la web. Los secretos genéricos (contraseñas, claves privadas) los cubren gitleaks en el CI y secretlint en el pre-commit. Se usan dos herramientas (secretlint local, gitleaks en CI) para no exigir un binario en cada máquina.
- **Verificador de aceptación E2E.** Se registra como idea en `alcances-segunda-etapa.md` (SE-009) y en la tabla del README, sin compromiso de sprint.

## ATAL-26

- **Escalones de hosting.** Local con Cloudflare Tunnel y Access en `atalaya-dev.lucasdalmagro.com` (este equipo), luego otra computadora de casa y, solo si no hay máquina, Google Cloud e2-micro (Always Free). Detalle en `ADR-004`.
- **Raspberry Pi como idea a muy largo plazo.** Se anota en `ADR-004` sin compromiso ni plan de compra; no se investigó su compatibilidad.
- **Un solo usuario al inicio.** El multiusuario (login propio con GitHub App, tokens por usuario cifrados, datos por usuario) es una fase posterior y no se implementa ni se documenta como regla vigente. ADR-003 no cambia.
- **Disponibilidad.** La URL responde solo mientras el equipo esté encendido; se acepta. Sin CD ni ambiente productivo (SE-006 sigue fuera de alcance).
- **`CLAUDE.md` y ADR-001.** Se agrega la regla de publicación (Tunnel, Access, validación del JWT, CORS con el dominio) sin cambiar el resto. La regla de tokens solo en `.env` se mantiene mientras haya un solo usuario.
- **Delegación a subagentes.** Durante el discovery se intentó delegar la lectura de páginas oficiales en subagentes, contra la regla del proyecto. Una lectura se ejecutó (Litestream y R2) y las demás se hicieron con búsquedas directas.
- **Sin historias creadas.** Las historias derivadas se proponen en el comentario de ATAL-26; las crea Lucas si las acepta.
- **Fuentes.** Las cifras de precios y límites son del 23/11/2026, de resúmenes de búsqueda y no de lecturas completas, y se marcan como no verificadas cuando corresponde.

## ATAL-21

- **`CLAUDE.md` adaptado a lo posterior a la historia.** Se parte del texto de la historia y se actualiza con lo que se implementó después: `/iniciar-US` como forma de arrancar (sin subagentes y con confirmación del plan), commits solo con autorización y sin coautor, registro de decisiones en `DECISIONES.md`, control de secretos (secretlint, gitleaks) y `secrets:check` entre los comandos. Se conservan las reglas que ya tenía el archivo (idioma, commits, decisiones).
- **Ramas `ATAL-N-slug`** en mayúsculas, como en ATAL-22, en lugar del `atal-N-slug` de la historia.
- **Español neutro** en lugar del voseo del texto de la historia, como el resto del repo. El archivo lo cumple y la regla de Lucas «responde siempre en español» pasa a la primera sección.
- **Husky y secretlint** se suman a las herramientas de desarrollo que no cuentan como dependencias de stack nuevas.

## ATAL-27

- **`CLAUDE.md`: nueva regla de dependencias.** Antes exigía una historia aparte para sumar una dependencia de stack. Ahora basta justificarla en el plan de la historia y que el usuario la confirme; la decisión se registra aquí. Lo pidió Lucas al elegir el parser SQL.
- **`node-sql-parser` para validar migraciones.** El ejecutor parsea cada migración con el dialecto SQLite y recorre el AST: toda tabla, índice, trigger o vista (incluidos los de dentro de un trigger), todo `REFERENCES` (en línea, de tabla o en `ALTER ... ADD COLUMN`) y todo `RENAME TO` debe empezar con el prefijo del servicio. Se probó antes de adoptarlo; la alternativa de respaldo era correr la migración en una base en memoria y leer `sqlite_master`. Pesa unos 90 MB en `node_modules` (trae todos los dialectos), pero solo se usa en `packages/core`.
- **La validación falla cerrado.** Lo que el parser no entiende se rechaza: `PRAGMA`, `CREATE VIRTUAL TABLE`, `DROP INDEX` y cualquier sentencia que no sea `CREATE`, `ALTER`, `DROP`, `INSERT`, `UPDATE`, `DELETE` o `REPLACE` (por ejemplo `BEGIN`/`COMMIT`, que chocarían con la transacción del ejecutor). Si una herramienta necesita algo de eso, se amplía el validador en una historia propia. También se rechazan los nombres calificados con esquema (`main.tabla`).
- **Se valida todo antes de aplicar nada.** Si una migración pendiente es inválida, ninguna de las pendientes de ese servicio se ejecuta. Cada migración válida corre en su propia transacción junto con su registro en `core_migrations`.
- **Nombres de migración.** `NNN_nombre.sql` (tres dígitos o más, letras, números, `_` y `-`); un `.sql` que no cumpla el patrón es un error y no se ignora. El orden es el alfabético del nombre. La carpeta debe existir (en `pr-reviewer` se conserva con un `.gitkeep`).
- **Prefijos.** Deben ser minúsculas con un `_` final. `core_` solo lo puede usar el servicio `core`; la tabla `core_migrations` la crea el propio ejecutor, sin pasar por la validación.
- **Errores.** Además de lo que pide la historia: un error HTTP 4xx de Fastify (por ejemplo, JSON mal formado) responde con su estado y `code: BAD_REQUEST`, y cualquier otro error responde 500 `INTERNAL_ERROR` con un mensaje fijo, sin filtrar el detalle (queda en el log).
- **Token en todas las rutas.** El hook `onRequest` corre antes que el manejador de rutas inexistentes, así que un pedido sin token recibe 401 incluso en rutas que no existen. La comparación es en tiempo constante (`timingSafeEqual` sobre el SHA-256 de ambos valores, para que el largo no cuente). `createServiceApp` rechaza un token vacío.
- **Logs.** Se redactan `x-atalaya-internal-token`, `authorization`, `cookie` y `set-cookie` (Fastify de por sí no registra cabeceras de pedido). `createServiceApp` acepta un `logger` opcional (nivel y destino) solo para poder capturar los logs en los tests.
- **`config.ts` de `pr-reviewer`.** Valida con zod: `PR_REVIEWER_PORT` (1-65535), `INTERNAL_TOKEN` (32 caracteres o más, como pide `.env.example`) y `DB_PATH` (por defecto `./data/atalaya.db`). Una ruta relativa se resuelve desde la raíz del repo y no desde el directorio actual, porque `npm run dev -w` corre dentro de `pr-reviewer/`. Los errores nombran las variables, nunca sus valores. El `.env` de la raíz se carga con `process.loadEnvFile`, sin dependencia nueva (requiere Node 20.12 o superior; el mínimo del proyecto es Node 24, ver más abajo).
- **Build de `pr-reviewer`.** Sigue con `tsc` y `rootDir: ".."`; el servicio se ejecuta con `tsx`, no desde `dist/` (lo retoma ATAL-6, como ya se anotó).
- **Fuera de alcance.** El registro del servicio en el gateway (ATAL-6) y el test que recorre las consultas SQL de cada servicio (ADR-003, punto 4).
- **Mínimo de Node sube a 24.** `better-sqlite3` 13 exige Node 22 o superior y el CI corría con Node 20: el binario nativo terminaba el worker de vitest con SIGSEGV. Además, Node 20 salió de soporte en abril de 2026. En vez de fijar `better-sqlite3` en la serie 12, se sube el mínimo del proyecto a Node 24 (LTS activa, con soporte hasta 2028, la misma que usa Lucas en local): `ci.yml`, `engines`, `CLAUDE.md` y los README. Node 22 se descartó por su fin de vida en abril de 2027.

## ATAL-6

- **`createServiceApp` no se usa en el gateway.** Esa fábrica es para los servicios (sin CORS, con token obligatorio). El gateway arma su propia app Fastify con `registerErrorHandling` de core, CORS acotado y el mismo `redact` de logs.
- **Módulos.** `app.ts` exporta `buildApp(opciones)`, que no lee `process.env` ni abre la base, así que los tests lo usan con servicios de prueba. `index.ts` lee la config, abre la base, corre las migraciones (carpeta vacía, con `.gitkeep`) y escucha con `listenLocal`. `upstream.ts` concentra la llamada a los servicios (token interno, tiempo máximo y sin seguir redirecciones).
- **`GET /api/health` usa health y manifest.** `/internal/health` no trae la versión, así que se consultan ambos endpoints. Una herramienta es `ok: true` solo si los dos responden bien; si no, `ok: false` y `version: null`. Tiempo máximo de 1,5 s por herramienta.
- **`GET /api/tools` omite las herramientas que no responden.** La historia no dice qué hacer con una herramienta caída; se devuelve solo las que entregan manifiesto y el estado de las caídas se ve en `/api/health`.
- **Validación 400 real: el id de herramienta.** `:toolId` debe cumplir `^[a-z][a-z0-9_]*$` (zod); si no, 400 `VALIDATION_ERROR`. Un id válido pero no registrado da 404 `TOOL_NOT_FOUND`.
- **El proxy no expone `/internal/*` ni acepta `.` o `..`.** Cualquier ruta restante que empiece con `internal/` o tenga segmentos `.`/`..` (también codificados) da 404 `NOT_FOUND`. Si no, el gateway, que agrega el token, serviría los endpoints internos de cada servicio. No lo pedía la historia.
- **El proxy usa listas de cabeceras permitidas.** Al servicio solo van `content-type`, `accept`, `accept-language` y el token interno (el del navegador, si lo trae, se descarta). Del servicio al navegador solo vuelven `content-type`, `cache-control` y `etag`, así que no pasan `set-cookie` ni el token. El cuerpo se reenvía como bytes, sin parsearlo; el tiempo máximo del proxy es de 30 s.
- **CORS.** `@fastify/cors` con la lista fija de orígenes; un origen ajeno no recibe cabeceras `access-control-*` (el navegador lo bloquea). El rechazo de la conexión no se hace en el servidor.
- **Dependencias.** `fastify`, `zod`, `@fastify/cors` (con `@atalaya/core`) declaradas en `gateway/package.json`; `@fastify/cors` es la que nombra la historia.
- **Puertos en `config.ts`.** `GATEWAY_PORT` y `PR_REVIEWER_PORT` tienen valor por defecto (3001 y 3101); `INTERNAL_TOKEN` es obligatorio. Sin token válido, `index.ts` imprime el error y sale con código 1.

## ATAL-25

- **Dependencias nuevas (confirmadas por Lucas en el plan).** En `web`: `react-router-dom` 6, `react-markdown`, `remark-gfm`, `@fontsource/inter`, `@fontsource/ibm-plex-sans-thai` y `zod` (para tipar el cliente de API); como herramientas de build `tailwindcss` 3, `postcss` y `autoprefixer`; como herramientas de test `jsdom`, `@testing-library/react` y `@testing-library/user-event`. En `@atalaya/contracts`: `zod`. `react-router-dom` queda en la serie 6 (la 7 cambia el paquete y la API; la historia solo dice «React Router»).
- **Tipos de salud en `contracts`.** Se agregan `healthResponseSchema`, `toolsResponseSchema` y `apiErrorSchema` (zod) a `packages/contracts`. El cliente de la web valida con ellos toda respuesta del gateway; el gateway todavía no los usa (queda para una historia propia).
- **Hover del botón primario.** Con `hover:bg-primary-600` el texto oscuro fijo daba unos 4:1 en tema claro, por debajo del 6:1 de la historia. Se usa `hover:bg-primary-400` en claro y `dark:hover:bg-primary-600` en oscuro (la escala está invertida, así que ambos son el lado más claro). Un test lee `main.css` y verifica ≥ 6:1 para el estado normal y el hover en los dos temas.
- **Tests de la web.** vitest con `jsdom` y Testing Library. `test.css.include` deja pasar `main.css` para que el test de contraste lo lea con `?raw` (por defecto vitest vacía los CSS).
- **Errores del cliente de API.** `ApiRequestError` con `code`, `message` y `status`: `NETWORK_ERROR` (sin respuesta, `status` 0), `HTTP_ERROR` (error sin la forma `{ code, message }`) e `INVALID_RESPONSE` (la respuesta no cumple el schema).
- **`HealthBanner`.** Tres estados: gateway inaccesible (alerta roja con «Reintentar»), herramientas caídas (alerta ámbar con sus ids) y todo en orden. `useAsync` cancela con `AbortSignal` al desmontar o al recargar.
- **`MarkdownView`.** Sin `rehype-raw`: el HTML crudo se ve como texto. Los enlaces abren con `target="_blank"` y `rel="noopener noreferrer"`. react-markdown ya descarta URLs `javascript:`; hay un test.
- **Aislamiento de `web/src/tools/<toolId>/`.** `eslint.config.js` tiene una lista `webTools`: cada herramienta no puede importar de la carpeta de otra. Hay que sumar el id de cada herramienta nueva a esa lista. También se acotó la regla de `web` de `**/pr-reviewer/**` a `**/pr-reviewer/src/**`, para no bloquear la futura carpeta `web/src/tools/pr-reviewer/`. Se verificó con dos herramientas de prueba (bloquea el cruce, permite imports propios).
- **Tema.** Clave de `localStorage`: `atalaya-theme`. Un valor guardado inválido se ignora y se usa `prefers-color-scheme`.
- **Textos en español neutro** (sin voseo) en la interfaz.
- **Paleta turquesa en lugar del verde oliva de la historia.** Lucas pidió, tras ver la interfaz, cambiar las escalas verdes «militares» por verdes turquesa, sobre todo en tema oscuro. Se regeneran las cinco escalas (`text`, `background`, `primary`, `secondary`, `accent`) con HSL: `text` 164°/10 %, `background` 162°/22 %, `primary` 158°/62 %, `secondary` 168°/58 % y `accent` 152°/66 % (una primera versión, con matices de 166° a 186°, salió demasiado celeste y Lucas pidió acercarla al verde), con 11 escalones de luminosidad (97 % a 6 %) y el tema oscuro como inversión del claro. Los nombres de tokens no cambian. Solo en el tema claro se oscurecen `text-600` y `accent-600/700` para cumplir 4,5:1 en texto y enlaces. Un test lee `main.css` y lo verifica, además del 6:1 del botón primario.
- **Scrim del modal.** Usa `bg-black/60`: `background-950` es el color más claro en tema oscuro y aclaraba la página. Es el único color fijo fuera de los estados.
- **`MarkdownView` restituye listas, tablas y citas.** El preflight de Tailwind les quita viñetas, numeración y bordes; se definen `ul`, `ol`, `blockquote`, `table`, `th` y `td` con clases de la paleta.
- **Fondo negro en tema oscuro.** Tras ver la paleta turquesa, Lucas pidió un fondo negro. La escala `background` del tema oscuro pasa a gris neutro sin tinte (`background-50` es `0 0 0`; las tarjetas usan `background-100`, `15 15 15`), y los verdes quedan como color de énfasis (botón primario, enlaces, foco). El tema claro conserva su fondo con tinte turquesa. Los tests de contraste siguen pasando (texto 16,5:1 y enlaces 11,7:1 sobre las tarjetas oscuras).

## ATAL-14

- **`z.record` con dos argumentos.** La historia escribe `z.record(z.unknown())`, que en zod 4 no existe. Se usa `z.record(z.string(), z.unknown())`, equivalente.
- **Owner y name sin distinguir mayúsculas.** Se guardan tal cual los escribe el usuario, pero el alta (409 `REPO_EXISTS`) y la ruta interna comparan con `COLLATE NOCASE`, porque GitHub no distingue mayúsculas y el `UNIQUE(owner, name)` de la migración sí. La migración queda idéntica a la de la historia.
- **Formato de owner y name.** `POST /api/repos` valida con el patrón de GitHub: owner de letras, números y guiones (hasta 39, sin empezar con guion); name de letras, números, `.`, `_` y `-` (hasta 100, y no `.` ni `..`). La misma validación protege la ruta interna.
- **Forma de las respuestas.** `Repo` es `{ id, owner, name, config, createdAt, updatedAt }` (fechas tal como las guarda SQLite, en UTC). `GET /api/repos` devuelve `{ repos: Repo[] }` con la config parseada; la ruta interna devuelve el mismo `Repo`. Los schemas viven en `packages/contracts/src/repoConfig.ts`.
- **Códigos HTTP no fijados por la historia.** Crear responde 201; borrar, 204; un id inexistente, 404 `REPO_NOT_FOUND`; un id que no es entero positivo, 400 `VALIDATION_ERROR`.
- **Ruta interna sin CORS.** El gateway tiene CORS, pero la historia pide que `/internal/repos/*` no lo tenga. El plugin de CORS se registra solo en el contexto de `/api`, y la ruta interna vive en otro contexto con su propio chequeo de token. Un test verifica que no devuelve `access-control-*` ni a un origen permitido.
- **`requireInternalToken` en core.** La comparación del token (hash SHA-256 y `timingSafeEqual`) se extrae de `createServiceApp` a `requireInternalToken(app, token)`, para que el gateway la reutilice en su ruta interna sin duplicarla. `createServiceApp` se comporta igual.
- **Config guardada inválida.** Al leer (detalle, lista o ruta interna) se hace `RepoConfig.parse`; si falla, 500 `INVALID_STORED_CONFIG` con el repo y los campos que fallan, sin repararla. Un solo repo corrupto hace fallar también la lista.
- **`buildApp` recibe `db`.** El gateway ya abría la base en `index.ts`; ahora se la pasa a `buildApp`. Los tests usan una base en memoria con las migraciones reales (`gateway/src/test-db.ts`).
- **Fuera de alcance.** Verificar que el repo exista en GitHub (ATAL-16), validar los `settings` de cada herramienta (ATAL-18) y la interfaz web.

## ATAL-15

- **Dos procesos leen el mismo token (trade-off de ADR-001).** `GITHUB_TOKEN` lo lee y valida el `config.ts` del gateway (para verificar y dar de alta repos) y lo leerá el de `pr-reviewer` cuando publique en GitHub. Se acepta mientras haya un solo usuario; esta historia solo toca el gateway. Es opcional: sin él (o vacío) el gateway arranca y lo informa en `status`, `check` y `/api/health`.
- **`@octokit/rest` ^22 en `packages/core`.** Octokit ya estaba en el stack fijo. La única instancia se crea en `packages/core/src/github/client.ts`. Los consumidores usan la interfaz estrecha `GitHubApi` (solo las cuatro llamadas que se necesitan), que Octokit cumple y los tests reemplazan con un cliente falso.
- **Test de arquitectura.** `packages/core/src/github/architecture.test.ts` recorre el repo (sin `node_modules`, `dist`, `.git` ni `.claude`) y falla si un `.ts`/`.js` o un `package.json` fuera de `packages/core/src/github/` nombra `@octokit/`. La única excepción es `packages/core/package.json`, que declara la dependencia. Un caso aparte, con un directorio temporal, comprueba que detecta la violación. `package-lock.json` queda fuera por naturaleza.
- **Traducción de errores por estado HTTP, no por mensaje.** 401 → `GITHUB_AUTH` (502); 404 → `REPO_NOT_FOUND_OR_NO_ACCESS` (404); límite de uso → `GITHUB_RATE_LIMIT` (429) con la hora de reinicio (`x-ratelimit-reset` o `retry-after`); 5xx, errores de red y cualquier otro estado → `GITHUB_UNAVAILABLE` (502). Un 403 es límite de uso si `x-ratelimit-remaining` es `0`, hay `retry-after` o el mensaje habla de «rate limit»; cualquier otro 403 cuenta como `REPO_NOT_FOUND_OR_NO_ACCESS` (GitHub devuelve 403 o 404 según el permiso). Los mensajes son fijos: no se copia nada del error original, así el token no puede filtrarse.
- **`status` y `check` ante errores.** `GET /api/github/status` convierte un 401 en `valid: false` (200); los demás errores de GitHub responden con su `AppError`. `check` lanza el `AppError` si `repos.get` falla o si hay 401, límite de uso o 5xx en cualquier prueba. Si `repos.get` funciona y `pulls.list` o `getContent` dan 403/404, responde 200 con `ok: false`, el permiso en `false` y un mensaje que nombra el permiso que falta.
- **`GITHUB_NOT_CONFIGURED` (503).** Código de `check` sin token; la historia solo pide 503 «claro». Un repo no registrado en `check` responde 404 `REPO_NOT_FOUND`, como el resto de las rutas.
- **`defaultBranch` se guarda siempre que `repos.get` funciona**, aunque falte un permiso posterior. Se actualiza solo `config.github.defaultBranch`; el resto de la config se conserva.
- **`githubConfigured` obligatorio en `/api/health`.** Se suma a `healthResponseSchema` en `contracts` y se actualizaron las fixtures de la web. Indica si hay token, no si es válido (eso lo dice `status`).
- **Test de ATAL-6 ajustado.** `config.test.ts` afirmaba que el gateway no lee `GITHUB_TOKEN`; ahora lo lee a propósito, así que la prueba de «no lee variables de otras herramientas» usa otra variable.
- **No se pudo comprobar la escritura (`canWritePulls: 'unverified'`).** Es lo que pide la historia: probarla exigiría escribir en GitHub.
- **Instalación en el worktree.** `npm install` falló al compilar `better-sqlite3` en la carpeta del worktree; se instaló con `--ignore-scripts` (el paquete trae binarios precompilados).

## ATAL-17

- **Guardar y limpiar `config.jira` no necesita ruta nueva.** `PUT /api/repos/:id/config` (ATAL-14) ya valida `jira` con `RepoConfig` (`^[A-Z][A-Z0-9]+$`) y acepta `null` para limpiar. Esta historia solo lo cubre con tests.
- **`jira/check` sin vínculo: 400 `JIRA_NOT_LINKED`.** La ruta valida el vínculo ya guardado y no recibe body; no permite probar una key antes de guardarla. No guarda nada en la config (el modelo solo tiene `projectKey`; `projectName` solo viaja en la respuesta).
- **Orden de los errores del check.** Id inválido → 400; sin credenciales → 503 `JIRA_NOT_CONFIGURED`; repo inexistente → 404 `REPO_NOT_FOUND`; repo sin vínculo → 400 `JIRA_NOT_LINKED`; luego los errores de Jira.
- **Traducción de errores por estado HTTP.** 401 → `JIRA_AUTH` (502); 404 → `JIRA_PROJECT_NOT_FOUND` (404); 5xx, 429, red, timeout o respuesta con forma inesperada → `JIRA_UNAVAILABLE` (502). Jira responde 404 cuando la cuenta no tiene permiso sobre un proyecto, y un 403 puede significar lo mismo, así que 403 también es `JIRA_PROJECT_NOT_FOUND` (el mensaje habla de «no existe o sin permiso»). Los mensajes son fijos: no se copia nada de la respuesta ni del error original, para que las credenciales no puedan filtrarse.
- **Cliente con `fetch`, sin dependencias nuevas.** `createJiraProvider` (en `packages/core/src/jira/client.ts`) usa autenticación Basic (`email:token`), no sigue redirecciones, tiene un tiempo máximo de 10 s y rechaza keys con formato inválido antes de llamar a Jira (la key se codifica en la URL).
- **Tres variables, todas o ninguna.** `JIRA_BASE_URL`, `JIRA_EMAIL` y `JIRA_API_TOKEN` son opcionales en `config.ts` del gateway; vacías cuentan como no definidas y si falta alguna, `config.jira` es `null` y `jiraConfigured` es `false`. `JIRA_BASE_URL` se valida con la forma `https://<sitio>.atlassian.net` (se quita la barra final); un valor inválido hace fallar el arranque nombrando la variable, no su valor. `.env.example` solo trae `https://su-sitio.atlassian.net`.
- **`jiraConfigured` obligatorio en `/api/health`.** Se suma a `healthResponseSchema` como `githubConfigured` (ATAL-15) e indica si hay credenciales, no si son válidas; se actualizaron las fixtures de la web.
- **Test de arquitectura.** `packages/core/src/jira/architecture.test.ts` recorre el repo (sin `node_modules`, `dist`, `.git` ni `.claude`) y falla si un `.ts`/`.js` fuera de `packages/core/src/jira/` contiene una ruta `/rest/api/<n>`. Un caso con un directorio temporal comprueba que detecta la violación.
- **Fuera de alcance.** La interfaz web para vincular el repo, leer historias o sprints de Jira, y que las herramientas lean las credenciales (cada una lo hará en su `config.ts`).
- **`npm test` del gateway ignora `dist/`.** `npm run build` emite también los `*.test.js` a `gateway/dist/` (el `tsconfig` incluye `src` completo para tipar los tests) y vitest los recogía: fallaban porque buscan las migraciones relativas a `dist`. Se agrega `gateway/vitest.config.ts`, que suma `**/dist/**` a las exclusiones por defecto de vitest; así vale también al correr `npx vitest` directo. El archivo queda fuera del `tsconfig` (no se tipa ni se emite).

## ATAL-29

- **Dependencia nueva, confirmada por Lucas en el plan: `@modelcontextprotocol/sdk` 1.32.2** (`^1.32.2`, en `gateway/package.json`). Se leyó su API vigente en el paquete instalado: se usa el `Server` de bajo nivel con `setRequestHandler`, porque las herramientas llegan con JSON Schema (generado desde zod en cada servicio) y `McpServer.registerTool` espera schemas de zod.
- **Contrato.** `packages/contracts/src/mcp.ts`: `McpToolDef` (`access` solo `read` o `draft`), `McpPromptDef`, la respuesta de `/internal/mcp`, el manifiesto agregado y el cuerpo de la llamada (`{ arguments }`). Los nombres de herramienta y prompt son `^[a-z][a-z0-9_]*$`.
- **Prompts con `text` opcional.** La historia define `name`, `description` y `arguments`, pero un prompt MCP necesita contenido: se suma `text`, con `{{argumento}}` como marcador. Si falta, se usa la descripción. ATAL-8 lo completa con las instrucciones de revisión.
- **Ruta de llamada en el servicio.** El contrato de la historia solo nombra `GET /internal/mcp`; para ejecutar se suma `POST /internal/mcp/tools/:name` (cuerpo `{ arguments }`, respuesta `{ result }`). La fábrica la registra a partir del `handler` de cada herramienta (`mcp.tools[]` de `createServiceApp`); el handler valida sus argumentos con zod. El manejador nunca sale en `/internal/mcp`. `toolInputSchema` (en core) genera el JSON Schema con `z.toJSONSchema`.
- **`write` falla en dos lugares.** `createServiceApp` lanza al crearse (`parseServiceMcp`) y el gateway vuelve a validar al agregar: un servicio que declare otra cosa hace fallar `GET /api/mcp/manifest` con 500 `MCP_INVALID_DECLARATION`. También se rechazan nombres repetidos.
- **Servicio caído.** Se omite del manifiesto (queda un `warn` en el log) para no dejar a Claude sin las herramientas de los demás. Una llamada a un servicio que no responde da 502 `TOOL_UNAVAILABLE`; un nombre inexistente, 404 `MCP_TOOL_NOT_FOUND`; sin `X-Atalaya-Client: mcp`, 403 `MCP_CLIENT_REQUIRED`. Un error 4xx del servicio con forma `{ code, message }` se devuelve tal cual; cualquier otro fallo, 502.
- **Nombre → dueño.** El gateway resuelve el dueño buscando el nombre prefijado en el manifiesto recién armado (los ids pueden tener `_`, así que no se separa por el primer guion bajo). Se consulta a los servicios en cada llamada: no hay caché.
- **Ruta del proceso compilado: `gateway/dist/gateway/src/mcp/server.js`.** El `tsconfig` del gateway tiene `rootDir: ".."`, así que `dist/` conserva la ruta `gateway/src`; la historia decía `dist/mcp/server.js`. Para que `node` lo ejecute sin tsx, el proceso solo importa el SDK en runtime (de `@atalaya/contracts` solo tipos): los paquetes del workspace son TypeScript y Node no los carga desde `dist/`. Por eso `CLIENT_HEADER` y `CLIENT_VALUE` se repiten en `mcp-server.ts`, con un test que los compara con los de contracts. Se verificó ejecutando el JS compilado por stdio.
- **Errores del proceso MCP.** Con el gateway caído, `tools/list` y `prompts/list` fallan con un error MCP que lo explica; `tools/call` devuelve un resultado `isError` con el mismo texto, para que Claude lo lea. Todas las llamadas tienen tiempo máximo (10 s el manifiesto, 60 s las herramientas), así que no se cuelga. Los logs van a stderr (stdout es el protocolo) y no incluyen tokens ni cuerpos.
- **`readOnlyHint`.** Cada herramienta se anuncia con `readOnlyHint: true` si es `read` y `false` si es `draft`.
- **Fuera de alcance.** Las herramientas reales del revisor y el envoltorio de «dato no confiable» de su contenido (ATAL-8). `pr-reviewer` no declara nada todavía.

## ATAL-18

- **`PUT /api/repos/:id/config` ya no cambia `tools` (elegido por Lucas).** Los settings solo entran por `PUT /api/repos/:id/tools/:toolId`, validados por su servicio. La ruta de ATAL-14 acepta el body solo si `tools` es igual a lo guardado (sin importar el orden de las claves); si difiere, 400 `TOOLS_NOT_EDITABLE` y no guarda nada. Se prefiere rechazar a ignorar en silencio. Se ajustaron los tests de ATAL-14.
- **Reparar una config inválida.** Esa ruta sigue siendo la forma de corregir una config guardada que no pasa `RepoConfig`: si las secciones de `tools` se pueden leer, hay que enviarlas iguales; si no, solo se acepta `tools: {}`.
- **Servicio caído sin sección guardada (elegido por Lucas).** `toolsResolved` devuelve `{ enabled: false, settings: {}, unavailable: true }`; el gateway no guarda manifiestos. `unavailable` solo aparece cuando es `true`.
- **Plantilla en español neutro (elegido por Lucas).** La `contextMd` por defecto cambia «Describí» por «Describe»; el resto es el texto de la historia.
- **`PUT` de una herramienta.** El body exige `enabled` y `settings`, así que deshabilitar reenvía los settings. Se valida siempre contra el servicio, también al deshabilitar: con el servicio caído no se puede deshabilitar (502). Responde el `Repo` actualizado (sin `toolsResolved`) y relee la config después de validar para no pisar cambios simultáneos.
- **Errores de validación.** 400 `{ code: 'INVALID_SETTINGS', message, errors: [{ path, message }] }`, con `path` separado por puntos. Un estado distinto de 2xx o una respuesta con otra forma al validar es 502 `TOOL_UNAVAILABLE`.
- **Tiempos máximos.** El manifiesto para `toolsResolved` usa el de salud (1,5 s) y la validación, el del proxy (30 s).
- **Secciones guardadas.** Se devuelven tal cual, sin mezclarlas con los `defaultSettings` ni revalidarlas. Las de herramientas no registradas se conservan en `config` y no aparecen en `toolsResolved`.
- **Fábrica de servicio.** `defaultSettings` y `validateSettings` son opcionales; sin ellos el manifiesto publica `{}` y solo se admite `{}` (falla cerrado). `settingsValidator(schema)` arma el validador desde zod, que descarta las claves desconocidas salvo que el schema diga otra cosa.
- **`ToolManifest` obligatorio completo.** El gateway considera caída a una herramienta cuyo manifiesto no cumpla el schema (id con formato `ToolId` y `defaultSettings`). El id que se publica es el del registro.
- **Id de `pr_reviewer`.** El servicio declaraba `pr-reviewer`, que no cumple `ToolId` ni coincide con el registro; pasa a `pr_reviewer`. La app se arma en `pr-reviewer/src/app.ts` para poder probarla.
- **Verificación de GitHub.** `github/check` releía la config antes de esperar a GitHub y podía revertir una sección guardada entretanto; ahora relee antes de escribir `defaultBranch`.
- **Fuera de alcance.** La pantalla de configuración (ATAL-19) y leer la configuración desde `pr-reviewer` (ATAL-7).

## ATAL-16

- **Alta sin token: 503 y no se crea (elegido por Lucas).** `POST /api/repos` responde `GITHUB_NOT_CONFIGURED` como `github/check`. El orden es: body (400), token (503), duplicado (409, sin llamar a GitHub) y `getRepo`. Cualquier error de GitHub deja el alta sin guardar.
- **La rama por defecto no se guarda en el alta (elegido por Lucas).** El repo nace con la config por defecto de ATAL-14; `defaultBranch` la completa `github/check`.
- **`new GitHubRepoProvider(octokit, db)`.** Además del cliente que pide la historia, recibe la base para la caché. `clearCache(ref?)` es de la clase y no de la interfaz. Los tipos no pasan todavía a `contracts` porque la web no los usa.
- **Claves de la caché.** `owner/name:` en minúsculas (GitHub no distingue mayúsculas), seguido del recurso; el sha va en minúsculas y la ruta tal cual. Cada página de archivos tiene su clave y su ETag. Se guarda el dato ya convertido y se valida con zod al leerlo: si no cumple, cuenta como no cacheado. Un 404 en una lectura borra la entrada.
- **`getFileContent`.** Exige un sha completo (cachear sin vencimiento una rama sería un error) y rechaza rutas con segmentos `.` o `..`. Devuelve `null` si la ruta no es un archivo (carpeta, submódulo, enlace simbólico) o supera 1 MB, caso en el que GitHub no envía el contenido; eso se cachea. Un 404 también es `null` pero no se cachea, porque puede ser un permiso que se corrige después. Decodifica como UTF-8; no detecta binarios.
- **Errores.** Se reutiliza la traducción de ATAL-15: un PR inexistente sale como `REPO_NOT_FOUND_OR_NO_ACCESS` y una respuesta con forma inesperada como `GITHUB_UNAVAILABLE`. `INVALID_INLINE_COMMENTS` (422) solo se lanza si GitHub responde 422 y la review llevaba comentarios en línea; no se interpreta el mensaje de GitHub, así que otra causa de 422 en ese caso se informa igual.
- **Entrada de la review validada.** zod descarta claves desconocidas, de modo que un `event` colado en la entrada no llega a GitHub; el tipo de `createReview` solo admite `'COMMENT'`.
- **Log de Octokit.** `createGitHubClient` silencia las líneas de estado 304, que Octokit registra como error y son la lectura normal desde la caché.
- **Dos procesos a la vez.** `runMigrations` aplicaba dos veces una migración si otro proceso la corría entre la lectura y la escritura; ahora relee dentro de una transacción `immediate`. Además, `openDatabase` reintenta activar WAL, que sobre una base nueva responde `SQLITE_BUSY` sin respetar `busy_timeout`. Ambos fallos se reprodujeron con tests antes de corregirlos.
- **Fuera de alcance.** Las rutas de PRs y el filtrado de diffs (ATAL-7), `GITHUB_TOKEN` en `pr-reviewer` y limpiar la caché al borrar un repo.

## ATAL-36

- **La limpieza borra también los worktrees (cambio pedido por Lucas en el plan).** La historia decía que el comando nunca los borraba. Ahora, si la rama está fusionada en `main` y se confirma, se borran el worktree y la rama, sin forzar. Se conservan el worktree principal, el de la sesión, los bloqueados y los que tienen cambios. Una rama con la remota borrada pero sin fusionar solo se informa. Se actualizó la historia.
- **Enlaces que salen del worktree.** Al probar la limpieza en Windows (Git 2.49), `git worktree remove` sin `--force` siguió una junction dentro de una carpeta ignorada y borró los archivos del destino, fuera del worktree. `scripts/enlaces-externos.mjs` los detecta y, si hay alguno o no puede revisar, el worktree se conserva. No lo pedía la historia.
- **Permisos de `/iniciar-US`.** `Bash(git branch:*)` también preaprobaba `-D`; se reemplaza por los permisos de lectura y `git branch -d:*`. `git branch -vv` va sin comodín porque admitiría agregar `-D`. `git worktree remove` y `git -C` no se preaprueban, así que piden permiso. `git branch -d:*` aún admite `-d -f`: lo prohíbe el texto del comando. `allowed-tools` preaprueba, no bloquea.
- **Máximo 3 PRs de Dependabot por ecosistema (elegido por Lucas)**, en lugar de los 5 de la historia.
- **Correcciones de seguridad agrupadas.** Un grupo por ecosistema, incluidas las versiones mayores, para que no llegue un PR por cada alerta. No lo pedía la historia.
- **Dependabot agrupa más (pedido por Lucas tras la fusión).** La configuración inicial abrió siete PRs el primer día. En npm hay dos PRs semanales como máximo: uno con las menores y de parche y otro con todas las mayores (opción elegida por Lucas), para que una mayor que falle no frene a las menores. En `github-actions` van todas en uno. Reemplaza los PRs separados por cada mayor que pedía la historia.
- **`@emnapi/*` ignorado en Dependabot.** Están fijadas a propósito para el lockfile (ATAL-22). El `ignore` sin `versions` no frena sus correcciones de seguridad (`ignore_condition.rb` de `dependabot-core`).
- **Dependencias revisa todos los alcances (elegido por Lucas):** `runtime`, `development` y `unknown`. Por defecto la action solo mira `runtime`.
- **Licencias (elegido por Lucas).** A la lista de la historia se suman las permisivas `Unlicense`, `MIT-0` y `PSF-2.0`. Se exceptúan por paquete, sin fijar versión: `@fontsource/inter` y `@fontsource/ibm-plex-sans-thai` (OFL-1.1); `lightningcss` y sus 11 binarios (MPL-2.0); `binaryextensions`, `editions`, `istextorbinary`, `textextensions` y `version-range` (Artistic-2.0); y `caniuse-lite` (CC-BY-4.0). Una excepción libera al paquete del control de licencia, no del de vulnerabilidades. Se verificó contra `package-lock.json`.
- **Versiones de las actions.** `dependency-review-action@v5` y `codeql-action@v4`; `checkout` sigue en `v4` como el resto, y Dependabot propondrá la subida.
- **`pull-requests: write` solo en Dependencias**, que lo necesita para comentar el motivo.
- **Alertas de CodeQL del código existente: tres falsos positivos, descartados en GitHub.** `js/remote-property-injection` en `repo-tools.ts` (`toolId` validado y registrado), `js/unvalidated-dynamic-method-call` en `create-service-app.ts` (el manejador sale de un `Map`; si no existe, 404) y `js/reflected-xss` en `service.test.ts` (ruta de un test que responde JSON validado).
- **El resultado de CodeQL en un PR no cubre todo el código.** El PR de la historia informó 0 alertas y el análisis de `main` tras la fusión encontró las tres. Las alertas existentes se revisan en la pestaña Security.

## ATAL-34

- **Barra superior (diseño de Lucas).** A todo el ancho: «Atalaya» y, fuera del inicio (que ya lista los repos), el desplegable de repositorios a la izquierda; a la derecha, configuración y tema. El desplegable lista solo los repos guardados (sin repos, «No se guardó ningún repositorio») y, con un repo elegido, su botón muestra el nombre. La historia pedía un enlace «Repositorios» a `/`; al inicio se vuelve con «Atalaya».
- **Las herramientas dependen del repo (elegido por Lucas).** La barra las muestra, sin rótulo, solo en `/repos/:id`. Solo se abren las habilitadas en ese repo que respondan; las demás se ven apagadas. La elegida va en `?tool=` y su contenido ocupa la página; si tiene varias pantallas, se eligen con pestañas (`?tab=`). Reemplaza la lista permanente de herramientas, la fila de pestañas de todas y la línea de «herramientas habilitadas» de la historia. Mientras no exista la pantalla de ATAL-19, habilitar solo se puede por la API.
- **`navPath` queda sin uso.** La barra ya no enlaza páginas propias de una herramienta, porque solo se accede con un repo; las rutas `/tools/:toolId/*` de cada módulo se siguen montando. ATAL-10 debe decidir si las necesita.
- **Herramientas caídas (elegido por Lucas).** `GET /api/tools` las omite (ATAL-6), así que la barra suma los ids que solo vienen en `/api/health`, con el id como nombre, apagadas y con «sin respuesta».
- **Sin punto de estado (pedido por Lucas).** El motivo de una herramienta apagada va en el `title` y para lectores de pantalla. `pr-reviewer` pasa a llamarse «Revisor de PR» en su manifiesto.
- **Campos de salud obligatorios (elegido por Lucas).** La historia pide que `githubConfigured` y `jiraConfigured` sean opcionales y que sin ellos no se muestre nada; se conservan obligatorios (ATAL-15 y ATAL-17). Esa parte del criterio no se cumple: una respuesta sin esos campos es inválida. `HealthBanner` avisa solo cuando vienen en `false`.
- **`resetAt` en los errores (pedido por Lucas, amplía la historia).** `AppError` admite `resetAt`, la respuesta de error lo incluye solo si existe, `translateGitHubError` lo completa en `GITHUB_RATE_LIMIT` y `apiErrorSchema` lo declara opcional. La web no lee la fecha del texto del mensaje. Muestra la hora local y suma el día si no es hoy.
- **`RepoDetailView` en `contracts`.** `RepoDetail` con `toolsResolved` opcional, para que la página del repo funcione sin el campo; el gateway sigue usando `RepoDetail`.
- **Datos compartidos.** `Layout` pide salud, herramientas, repos y el repo elegido una sola vez para la barra y las páginas. Los tres primeros se vuelven a pedir al cambiar de página; «Reintentar» recarga todo.
- **Estado de la plataforma en Configuración (pedido por Lucas).** El inicio muestra `HealthBanner` solo si hay algo que corregir (gateway caído, herramientas sin respuesta o falta GitHub). El estado completo, con «Todas las herramientas responden» y el dato de Jira, está en `/configuracion` al pulsar **Revisar estado**. La historia pedía el banner completo en el inicio. Sin token de GitHub el inicio muestra dos avisos (salud y estado de GitHub).
- **El alta tiene su página (pedido por Lucas).** El inicio ofrece el botón **Agregar repositorio**, que lleva a `/repos/nuevo`; la historia ponía el formulario en el inicio. Al registrar, esa página verifica sola el acceso a GitHub (`POST /api/repos/:id/github/check`, que además guarda la rama por defecto) y enlaza al repo. Lo dispara el click del alta y se pide una sola vez.
- **Estilo de GitHub (pedido por Lucas).** Lo que se refiere a GitHub usa la fuente del sistema que usa GitHub (`font-github`), su marca y, en «Ver en GitHub» y «Verificar acceso a GitHub», un botón sin borde, con tokens `github-*` para los dos temas. Es una excepción a la regla que reserva `font-body` para lo que no es título; quedó anotada en `CLAUDE.md`.
- **Rama por defecto.** Una sola tipografía, con el nombre de la rama en negrita.
- **Errores del alta.** Además de 400, 409 y 404, junto al campo se muestran el 503 sin token y los demás errores de GitHub (ATAL-16). Una entrada que no sea `owner/nombre` se rechaza sin llamar al gateway.
- **Página del repo (pedido por Lucas).** Bajo el título solo va la rama por defecto. «Ver en GitHub» y «Verificar acceso a GitHub» van juntos, fijos abajo a la derecha de la pantalla, sin borde ni tarjeta; el resultado de la verificación aparece en la página. En el inicio, «Conectado a GitHub como …» es un dato fijo en la esquina inferior derecha.
- **Ids de pestaña únicos.** Van en `?tab=`, así que un test exige que no se repitan entre módulos, además del `toolId`. Un `?tab=` desconocido muestra la primera pantalla de la herramienta.
- **Regla de ESLint.** Cubre todo `web/src` fuera de las carpetas de herramienta, no solo las cinco que nombra la historia; `types.ts` y `registry.ts` se pueden importar desde cualquier lado. Usa expresiones regulares, así que vale para carpetas nuevas sin mantener una lista.
- **React Router.** El proyecto ya usa la serie 7 (actualización de Dependabot, PR #13); reemplaza lo anotado en ATAL-25.
- **`package-lock.json`.** Se incluye la reescritura de las marcas `peer` que deja `npm install` (pedido por Lucas); no cambia ninguna versión.

## ATAL-31

- **Historia ampliada (pedido por Lucas).** Se suman el clon en `main`, la actualización diaria a las 4:00 y `npm run actualizar`; se actualizaron la historia en Jira y ADR-004, que decía «sin CD».
- **Sin `cloudflared` (elegido por Lucas).** La historia original lo nombraba; queda para ATAL-30, porque no se publica nada sin Access y sin validar el JWT.
- **Dependencias nuevas (confirmadas en el plan).** `@fastify/static` (MIT, oficial de Fastify) sirve la web con protección de rutas. `esbuild` (desarrollo, ya estaba en el lockfile) empaqueta cada servicio: el `dist/` de `tsc` no arranca porque `@atalaya/core` y `contracts` exponen TypeScript (ATAL-5).
- **Salida de producción.** `<servicio>/dist/index.js`, a la misma profundidad que `src/` para que sigan valiendo las rutas relativas. `tsc` se mantiene: la ruta compilada del MCP no cambia. `runCoreMigrations` ubica sus migraciones a partir del paquete `@atalaya/core` y no de su propio archivo.
- **Web en el gateway.** Solo con `SERVE_WEB=1`, que pone el lanzador; en desarrollo la sirve Vite. Además de `/api/*`, `/internal/*` inexistente responde 404 JSON. Un archivo de `assets/` que no existe devuelve `index.html`, como pide la historia. `assets/` se cachea un año; el resto se revalida.
- **Scripts de producción en TypeScript sin dependencias**, ejecutados por Node (quita los tipos solo): funcionan aun mientras `npm ci` rehace `node_modules`.
- **Tareas programadas y no un servicio de Windows,** que exigiría un binario externo (NSSM o WinSW). Inicio S4U (elegido: al encender, sin guardar la contraseña) y un disparador por minuto con `IgnoreNew`, que relanza el supervisor si muere y cubre el inicio rápido.
- **Canal local.** Un named pipe (socket Unix en Linux) por clon sirve de candado y de pausa: la pausa dura lo que la conexión, así que un actualizador muerto no deja el servicio detenido. `servicio:detener` usa un archivo en `data/`.
- **`npm ci --ignore-scripts`.** En un clon nuevo en Windows, npm corre `node-gyp rebuild` para `better-sqlite3` y falla sin Visual Studio, aunque el paquete trae el binario. De paso, la actualización automática no ejecuta scripts de instalación. Una dependencia futura que los necesite haría fallar la actualización y se volvería atrás.
- **Respaldo y vuelta atrás.** Copia de la base y su WAL con los servicios detenidos (últimos 5). La base se restaura solo si la versión nueva llegó a arrancar. Se vuelve con `git reset --keep`, que no pisa cambios locales. «Falló» incluye no responder bien en tres minutos, también por una herramienta caída. Si un gateway responde fuera del servicio (por ejemplo `npm run dev`), no se actualiza.
- **Logs.** Rotan a 5 MB con 5 copias; los escribe el supervisor, sin dependencias.
- **Linux sin probar.** La guía trae unidades de systemd marcadas como no probadas.
- **Tests de los scripts** en `scripts/`, que corren dentro de `npm test` y `npm run typecheck`.
- **Prioridad normal en las tareas.** Windows las corre por defecto con prioridad baja: una actualización tardó unos 6 minutos con el servicio detenido; con prioridad 4, unos 2.
- **Diseño en el mismo PR (pedido por Lucas),** fuera del alcance de la historia: sistema de diseño (`docs/design-system/`), manual de marca (`docs/marca/`), logo (`docs/logo/`) y colores de estado.
- **Logo en la barra (pedido por Lucas).** Usa una versión con solo la «A», al 38 % del alto; la que lleva el nombre completo queda para otros usos. Es decorativo (`alt=""`) porque el nombre va al lado.

### Corrección: privilegios y cuentas (sin historia nueva, pedido por Lucas)

El servicio instalado corría elevado y una consola normal no podía hablarle; la actualización fallaba diciendo que había un gateway ajeno. Reemplaza las decisiones anteriores sobre tareas S4U con el usuario y sobre el canal local.

- **Dos cuentas locales (elegido por Lucas: lo más seguro posible).** `atalaya-servicios` lee el código y escribe solo `data/`; `atalaya-update` escribe el código. Con una sola cuenta, un revisor comprometido podía modificar código que después ejecuta la persona.
- **Archivos en lugar del canal.** El plan proponía abrir el named pipe a otros usuarios y autenticarlo con HMAC sobre `INTERNAL_TOKEN`. Con archivos en carpetas con permisos distintos no hay nada escuchando ni secreto que manejar. Cada proceso publica un latido; lo que escribe el servicio se valida campo por campo.
- **La tarea de actualización corre cada minuto** y decide si hay un pedido, una corrida diaria o una recuperación. `npm run actualizar` solo deja un pedido sin parámetros; `actualizar:local` sirve para la primera instalación.
- **La recuperación pasó a la actualización,** porque el servicio ya no puede escribir el código. Con una actualización a medias y sin nadie atendiéndola, el servicio no arranca.
- **Clon fuera de los perfiles y Node en `Program Files`.** El perfil de Windows de este equipo es legible por cualquier cuenta local; además el instalador lo niega a las dos cuentas, les impide crear carpetas por encima del clon y rechaza enlaces en `data/` antes de cambiar permisos.
- **El instalador comprueba los permisos** con una tarea por cuenta y no instala si algo falla.
- **Git entre cuentas:** `safe.directory` solo en los comandos de estos scripts.
- **Sin probar:** cuentas, permisos e inicio S4U en un equipo real; la sección de Linux.
- **Quedan sin corregir** (revisión del PR #27): un fallo pasajero marca el commit como fallido; «detenido.» no se registra; el color fijo de `buttonClass.ts`. La cabecera `Host` se corrigió en la revisión de seguridad (abajo).

### Corrección: revisión de seguridad de ATAL-31 (pedido por Lucas)

Una revisión encontró que, con procesos de la cuenta del servicio vivos, una cuenta con más permisos borraba o escribía en `data/`, donde el servicio puede convertir la carpeta en un junction y redirigir esas operaciones.

- **La base la restaura el servicio (elegido por Lucas).** La actualización deja el pedido en su señal (`restaurar: { id, respaldo }`, solo el nombre del respaldo) y espera la respuesta en el informe del servicio. Así `atalaya-update` nunca escribe en `data/`. Con las tareas instaladas, si no hay servicio, la vuelta atrás falla y se reintenta; sin tareas (`actualizar:local`) todo es de la misma persona y se restaura directo. La copia de respaldo la sigue leyendo la actualización, con las comprobaciones de enlaces y exigiendo el ancla.
- **Ancla en `data/`.** `data/ancla.txt`, del administrador, sin herencia y de solo lectura para las cuentas. Un junction exige una carpeta vacía, así que con el ancla `data/` no se puede convertir en enlace. `data/` pasa a ser del administrador, para que una cuenta no pueda darse permiso de borrar el ancla.
- **`comprobar` sin procesos vivos.** Deshabilita las tareas, detiene los procesos de las cuentas, revisa enlaces y el ancla, comprueba y vuelve a habilitar y lanzar. No corre con una actualización en marcha.
- **Barrido de procesos (elegido por Lucas).** Con los servicios detenidos, el servicio termina cada 10 s cualquier otro proceso de su cuenta salvo él y su consola, y la pausa se confirma recién después del primer barrido. Solo corre con la tarea en Windows y si la cuenta se llama `atalaya-servicios`: con la de una persona terminaría sus programas (en una prueba simulada con la cuenta de Lucas habría terminado 193). Es de mejor esfuerzo: no se probó que Windows deje terminar procesos de la misma cuenta en otra sesión S4U.
- **Carpeta `\Atalaya\` cerrada.** Heredaba de la raíz del Programador que cualquier cuenta autenticada crea tareas. El instalador le pone un descriptor protegido (crear solo SYSTEM y administradores) y quita las tareas de las cuentas fuera de esa carpeta. Mientras la carpeta no estaba cerrada también quita las de adentro, aunque sean de otra instalación.
- **Git y programas del sistema por ruta completa** (`C:\Program Files\Git\cmd\git.exe`, `/usr/bin/git`, `System32`). `permisos.ts` comprueba que las cuentas no escriban en las carpetas del PATH, salvo en su propio perfil.
- **Cabecera `Host`.** El gateway acepta solo `127.0.0.1` y `localhost` en su puerto y en el 5173 (el proxy de Vite no cambia `Host`); responde 403 `HOST_NOT_ALLOWED`. Se activa con la opción `allowedHosts` de `buildApp`, que pasa `index.ts`; los tests que no la pasan no la comprueban.
- **Firmas en `main`: no se implementa (decisión de Lucas, sin llave física por ahora).** La actualización instala lo que llegue a `main` sin verificar firmas. GitHub firma los merges hechos desde la web con su propia clave, así que verificar esa firma no protege de una cuenta o un token robados. Queda como riesgo aceptado y documentado en la guía.
- **Tareas con contraseña y no S4U.** Al instalar en el equipo de Lucas (Windows 10.0.26300), registrar una tarea S4U para otra cuenta falla con `E_ACCESSDENIED` aun como administrador, en cualquier carpeta, con o sin los derechos de denegación y por la API COM; con contraseña funciona. El instalador pone una contraseña aleatoria nueva a cada cuenta en cada instalación y en cada `comprobar`, la usa solo en memoria y la deja guardada en el Programador (almacén protegido, solo SYSTEM y administradores). Al cambiarla actualiza la de las tareas ya registradas de esa cuenta, también las de otras instalaciones. Quien puede leerla ya es administrador; las cuentas siguen sin poder iniciar sesión.
- **Sin probar en un equipo real:** el descriptor de la carpeta de tareas, el ancla con las cuentas, el barrido con la cuenta real y la comprobación completa.

### Corrección: la pausa no alcanzaba para el barrido (pedido por Lucas)

En producción, con el servicio corriendo, `npm run actualizar` fallaba siempre con «El servicio no cumplió la pausa a tiempo». La actualización esperaba 30 s, y con la cuenta `atalaya-servicios` el barrido terminaba entre 43 y 47 s después de pedida la pausa (con la cuenta de Lucas tarda 1,5 s; no se pudo medir con la del servicio porque su contraseña es aleatoria).

- **Se mantiene que la pausa espere al primer barrido.** Era una decisión de Lucas; se descartó confirmarla antes. En cambio, el plazo de la actualización (`PLAZO_PAUSA_MS`) sale del tope del barrido (`LIMITE_BARRIDO_MS`, 60 s) más 30 s, que cubren detener a los hijos (a los 10 s se los fuerza). Si el barrido llega al tope, se lo corta, se anota y la pausa se confirma igual, como ya pasaba con un barrido que fallaba.
- **El barrido ya no cuenta la consola de su propio PowerShell.** Como se lo lanza sin ventana, nace con un `conhost.exe` hijo que el script no excluía: cada barrido lo terminaba y avisaba «ATENCIÓN: se terminaron 1 procesos… servicio comprometido». Ahora excluye a los hijos del supervisor y del PowerShell.
- **Log del barrido.** Sin barra de progreso (PowerShell la manda a stderr como CLIXML y tapaba el error real), errores en una línea sin la línea de comandos codificada, y aviso con la duración cuando un barrido pasa de 10 s, para ver en producción qué tan lento es.
- **Para destrabar una instalación con la versión anterior:** `npm run servicio:detener`, esperar un minuto y `npm run actualizar`. Con el servicio detenido a mano, el barrido ya terminó cuando llega la pausa y se confirma al instante; después, `npm run servicio:iniciar`.

## Colores de estado (pedido por Lucas, sin historia)

- **Se quitan `red`, `amber`, `sky` y `slate`.** La interfaz queda solo con las escalas de marca (`text`, `background`, `primary`, `secondary`, `accent`).
- **Gravedad por intensidad, no por tono.** Error y crítico: tinta sólida (`text-900` con texto `background-50`); advertencia y mayor: `background-200` con borde o anillo `text-900`; info y menor: `secondary-100`; éxito: `accent-100`. Como las escalas se invierten en el tema oscuro, ya no hacen falta variantes `dark:`.
- **El botón `danger` es tinta sólida**, y el campo inválido de «Agregar repositorio» usa borde `text-900` más un anillo, además del mensaje en negrita.
- **Se actualizó `CLAUDE.md`**, que permitía esos colores como excepción.

## ATAL-37

- **Scripts en TypeScript (elegido por Lucas).** La historia los nombraba `.mjs`; son `.ts`, como los de producción, y entran en `tsc -p scripts`.
- **Nombres de variables en el bundle (elegido por Lucas).** La web nombra `GITHUB_TOKEN` en textos de ayuda, así que `check:bundle` no falla con el nombre suelto sino con un acceso (`env.X`, `env['X']`) o un valor (`X="…"`, `X: "…"`, `X=…`). `xox` se busca como `xox[abprs]-`. No lee fuentes ni imágenes.
- **`check:ui` es una búsqueda de texto (elegido por Lucas),** también en comentarios; se reescribió el de `MarkdownView.tsx`.
- **Prueba de arranque.** Usa los puertos 3901 y 3911 para no chocar con desarrollo ni con la instalación permanente, vacía las variables de GitHub y Jira para no leer las del `.env`, y se niega a correr si en esa carpeta ya hay un servicio. La base es temporal, pero los logs quedan en `data/logs/`. En Windows termina el árbol con `taskkill`, sin apagado ordenado.
- **Convenciones en su propio workflow,** con el evento `edited`: volver a correr un job usa el título y la descripción viejos.
- **Commits (pedido por Lucas, fuera de la historia).** Convenciones exige `ATAL-N: ` en cada commit del PR, sin contar los merges, y rechaza `Co-Authored-By`. No exige que el número coincida con el del PR.
- **Endurecimiento del CI (pedido por Lucas, fuera de la historia).** `persist-credentials: false`, `timeout-minutes`, `cancel-in-progress` solo en PRs y cada acción fijada por SHA con su versión en un comentario (Dependabot actualiza ambos). Un test lo exige.
- **Interpolaciones en `run:`.** El test solo permite `${{ matrix.* }}`; todo lo demás va por `env:`.
- **Umbrales de cobertura** (líneas / ramas), medidos con Node 24+ en Windows: gateway 95 / 80 (97,19 / 83,89), web 90 / 85 (92,2 / 87,45), pr-reviewer 85 / 60 (87,5 / 60), contracts 100 / 100, core 95 / 90 (95,34 / 90,67). Subirlos es una decisión explícita.
- **Qué se mide.** Todo `src/`, también lo que ningún test importa. Fuera: tests y sus ayudantes (`test-*`, `mcp-test-service.ts`), `*.d.ts`, los `index.ts` que arrancan un proceso y `web/src/main.tsx`. «La configuración» de la historia se entiende como los archivos de configuración de las herramientas (quedan fuera de `src/`); los `config.ts` de cada servicio sí cuentan.
- **`scripts/` sin umbral:** no es un workspace; sus tests corren en `test:coverage` sin medir cobertura.
- **Sin instalación en Linux (pedido por Lucas, fuera de la historia).** El proyecto no se va a usar en Linux: se quitó de la guía de instalación la sección sin probar con las unidades de systemd, que ATAL-31 registraba aquí. El código de producción no cambia y el CI sigue en las máquinas Linux de GitHub, como pide la historia.

## ATAL-30

- **A quién se exige el JWT (elegido por Lucas).** A los pedidos con el `Host` público o con alguna cabecera `Cf-*`, para que un túnel que reescriba `Host` no saltee el control. Exigirlo a todos rompía el MCP, la salud y el acceso local. Un proceso local ya podía usar el gateway sin sesión.
- **Cerrado por defecto.** `ACCESS_TEAM_DOMAIN` y `ACCESS_AUD` van juntas (con una sola no arranca); sin ellas todo pedido del túnel recibe 403 y el dominio no entra en el CORS. El dominio público está fijo en `packages/contracts` porque no es secreto.
- **`jose` (dependencia confirmada por Lucas).** Ya llegaba con el SDK de MCP. Solo se acepta RS256, con `exp` obligatorio. Sin poder descargar las claves responde 503 `ACCESS_KEYS_UNAVAILABLE` y no 401, para que la web no pida iniciar sesión en vano.
- **Solo la cabecera.** La cookie `CF_Authorization` no se acepta como token. El gateway no comprueba el correo: quién entra lo decide la política de Access.
- **Defensas del dominio (elegidas por Lucas).** `/internal/*` y `/api/mcp/*` responden 404 por el túnel, y los cambios con un `Origin` distinto del público, 403. Sin `Origin` se aceptan: un navegador siempre lo envía desde otro sitio.
- **Sesión vencida en la web.** El cliente no sigue redirecciones y envía `X-Requested-With` para que Access pueda responder 401. Cuenta como vencida una redirección, un 401 sin JSON o con código de sesión, y un 2xx o 403 sin JSON. Un 5xx sin JSON (túnel o gateway caído) sigue siendo `HTTP_ERROR`, aunque la historia dice «una respuesta que no es JSON».
- **`cloudflared` sin privilegios (elegido por Lucas).** Servicio con la cuenta virtual `NT SERVICE\cloudflared`, creado a mano con `--token-file` en lugar de `service install`, que guarda el token en la configuración del servicio. `cloudflared` no se actualiza solo en Windows: se actualiza a mano. No lo instalan los scripts de Atalaya.
- **Límite de pedidos (pedido por Lucas, por una alerta de CodeQL).** `@fastify/rate-limit` (dependencia confirmada por Lucas): 600 pedidos públicos por minuto, contando los rechazados, con un solo contador porque el túnel llega desde `127.0.0.1`. Al pasarlo responde 429 `RATE_LIMITED`. Los locales no tienen límite.
- **`WEB_BASE_URL`** todavía no existe en el código (ATAL-8): solo queda en la guía.
- **Documentación en `docs/` (pedido por Lucas).** Lo de `documents/` pasa a `docs/`, junto al sistema de diseño y la marca. Prettier y ESLint siguen sin revisar solo `docs/documentacion-proyecto/`. Los `.docx` de `docs/.claude/documents/` se agregan con `git add -f`, porque `.gitignore` ignora `.claude/`.

## ATAL-35

- **Endpoint propio en lugar de `/api/mcp/manifest` (elegido por Lucas).** Desde ATAL-30 el gateway responde 404 a `/api/mcp/*` por el dominio publicado, así que la web no podía leer ahí la lista. `GET /api/claude/manifest` es de solo lectura, no exige `X-Atalaya-Client` y pasa por el control de Access como cualquier ruta de la API. `/api/mcp/*` sigue siendo solo local. La historia ya preveía este caso.
- **Qué devuelve.** `{ groups: [{ toolId, tools, prompts }] }`: los nombres ya llevan el prefijo del id (el gateway los arma, así la web no separa por `_`), cada herramienta con `description` y `access`, y cada prompt con `description`. No lleva el `inputSchema` ni el texto de los prompts. Un servicio caído o que no declara nada se omite; una declaración inválida sigue dando 500 `MCP_INVALID_DECLARATION`. Reutiliza `fetchDeclaration` de las rutas MCP.
- **Entrada en Configuración (elegido por Lucas).** Resuelve la pregunta del comentario de la historia: la barra no cambia y `/configuracion` tiene una tarjeta con el enlace «Conectar con Claude» a `/claude`.
- **Un solo texto del comando (elegido por Lucas).** `MCP_REGISTER_COMMAND` (en `packages/contracts`) usa `<ruta-del-repo>` y barras `\`, la forma natural en Windows. El README (que pasa de `<ruta>` y `/`, y de `bash` a `powershell`) y la guía (que decía `<ruta-del-clon>`) se alinean. Un test de `contracts` exige que ambos documentos contengan la constante tal cual.
- **Herramientas sin respuesta.** El manifiesto omite los servicios caídos, así que la página toma los ids de `/api/health` y avisa cuáles faltan en la lista. El nombre visible sale de `/api/tools`; si no responde, se muestra el id.
- **Insignias.** `draft` usa la variante `minor` y `read`, la `neutral`, para distinguirlas sin colores fijos.
- **Si la lista falla,** la página sigue mostrando cómo registrar el servidor y el botón **Copiar**; solo la sección de la lista muestra el error, con **Reintentar**.
- **Fuera de alcance.** Mostrar el esquema de entrada o los argumentos de los prompts, y el registro remoto (ATAL-33). `pr-reviewer` todavía no declara herramientas MCP (ATAL-8): hasta entonces la página real muestra «Todavía no hay herramientas MCP».

## FIX-01

- **Fixes sin historia (pedido por Lucas).** Rama `fix-NN-…`, commits `FIX-NN: …` y registro en `docs/documentacion-proyecto/documentos-dinamicos/registro-de-fixes.md`, como excepción a «cada tarea es una historia ATAL-N».
- **Ahorro de energía (elegido por Lucas).** Windows demora las tareas de Atalaya mientras está activo. No se cambia el actualizador ni el equipo.
- **Versión instalada.** El gateway solo lee `operacion/actualizador/` y `.git/HEAD`, y compara con `main` de `ldalmagro1/atalaya` (fijo en `packages/contracts`) con el token de GitHub ya configurado, a través de `compareWithBranch` en `core`. Se consulta solo al abrir o repetir el chequeo.
- **Atrasada** es: hay commits en `main` sin instalar y la última corrida diaria fue posterior al más antiguo, o ese commit tiene más de un día. Sin revisiones por más de 5 minutos se avisa que el actualizador está frenado.
- **Sin actualizador** (desarrollo) la versión instalada es el commit de `HEAD`.
- **Convenciones acepta fixes (confirmado por Lucas).** El chequeo admite rama `fix-NN-…` con título `FIX-NN: …` del mismo número, y commits `ATAL-N: ` o `FIX-NN: `.
- **Aviso del inicio.** `HealthBanner` perdió su modo completo, que solo usaba la pantalla anterior de Configuración.

## ATAL-32

- **Copia local y Google Drive para escritorio (elegido por Lucas).** Atalaya copia la base a una carpeta local y Drive la sincroniza: sin código de subida, credenciales ni método de pago. Se compararon Cloudflare R2, Backblaze B2 y Litestream hacia R2, y no se adoptan: no hay que verificar la compatibilidad con `better-sqlite3` ni el pago que pide la historia en caso de adoptarlos.
- **Sin cifrar (elegido por Lucas),** con la carpeta privada en Drive. Quien acceda a la cuenta de Google, o una aplicación con permiso sobre Drive, puede leer los datos. Cifrar exigiría guardar la clave fuera del equipo.
- **Cada 24 horas, 14 días y 14 copias como máximo (elegido por Lucas, sin registros infinitos).** Se borra solo después de una copia correcta y nunca la más reciente. La papelera de Drive suma hasta 30 días.
- **Carpeta en `C:\<clon>-respaldos` (elegido por Lucas).** Se descartó `Documentos`, que exigía abrir una excepción en el perfil a la cuenta del servicio. Se cambia con `BACKUP_DIR`, fuera del clon.
- **La copia la hace el supervisor,** con la cuenta dueña de la base. `atalaya-update` no entra en la carpeta. Un servicio comprometido puede borrar o alterar las copias; la validación detecta una copia dañada, no una manipulada.
- **`node:sqlite` en los scripts (confirmado en el plan)** en lugar de `better-sqlite3`: el supervisor sigue vivo durante las actualizaciones y, con el módulo nativo cargado, `npm ci` podría fallar en Windows. No suma dependencias.
- **La restauración es automática (elegido por Lucas) y la hace el servicio.** El usuario deja el nombre de una copia en `operacion/control`; el pedido vence a los dos minutos y se atiende una sola vez. Mientras restaura no toma pausas de la actualización, que desiste. Si la plataforma no responde bien, vuelve atrás. El comando exige escribir `restaurar`.
- **Una base dañada** no se puede copiar antes de restaurar: sus archivos se apartan en `data/base-descartada/`, solo la última vez.
- **Estado solo en consola y log (elegido por Lucas);** la web queda para otra historia.
- **El respaldo previo a cada actualización no cambia:** local, últimos 5, sin tope de antigüedad.
- **`npm run dev` no respalda;** sí cualquier ejecución del servicio de producción, también `npm start`.
- **Sin probar en un equipo real:** los permisos de la carpeta con las cuentas, `servicio:instalar` con estos cambios y la sincronización y el borrado en Google Drive.

## ATAL-33

- **Managed OAuth de Cloudflare Access (elegido por Lucas).** Claude Code inicia sesión con GitHub (desde `/mcp`) y Access entrega al gateway un JWT firmado, como a la web. Se descartaron el token de servicio (un secreto guardado en el otro equipo, que identifica una máquina y vence; hay reportes de cabeceras no enviadas por el CLI) y el Bypass con un token propio (apaga los controles y registros de Access).
- **Aplicación de Access y audiencia propias para `/mcp`.** `ACCESS_MCP_AUD` es opcional (sin ella, `/mcp` responde 403) y no puede ser igual a `ACCESS_AUD`.
- **Riesgos aceptados.** Quien controle el otro equipo puede usar las herramientas MCP (lectura de repos y borradores) mientras dure la sesión, hasta revocarla en Cloudflare. La autenticación depende de Cloudflare y de la cuenta de GitHub. Managed OAuth permite registrar clientes dinámicamente con redirección a `localhost`: el control es el login y la política de Access.
- **Probado en Cloudflare (02/12/2026, desde el equipo que aloja Atalaya, Claude Code 2.1.334).** Managed OAuth funciona en una aplicación limitada a `/mcp`. `claude mcp login` falla (`Unrecognized token '<'`): la dirección estándar de descubrimiento queda fuera de la ruta y devuelve el login de la web. Autenticar desde `/mcp` dentro de `claude` sí funciona.
- **La audiencia no separa los pases (elegido por Lucas: separar por `oauth`).** Una sonda en el origen mostró que el pase de Claude Code trae las audiencias de las dos aplicaciones, y el del navegador a veces también. Solo el de Claude Code trajo el claim `oauth`: `/mcp` lo exige y el resto rechaza todo pase que lo tenga. Se descartó la clave fija por máquina.
- **Riesgos de apoyarse en `oauth`.** No se consultó documentación que lo garantice. Si Cloudflare lo quitara, `/mcp` dejaría de responder y la web aceptaría los pases de Claude Code. Además, no se comprobó si Access admite ese token en las rutas de la web ni si el pase llegaría allí con la marca.
- **Alerta si falta `oauth` (pedida por Lucas).** Un `POST /mcp` con pase válido y sin la marca se rechaza y queda como alerta. No detecta un token usado solo contra la web.
- **Correo autorizado y alerta (pedidos por Lucas).** `ACCESS_ALLOWED_EMAIL` es una segunda barrera por si una política de Access se amplía: otro correo, o ninguno, se rechaza y deja una alerta con el correo parcialmente oculto. Sin la variable, el acceso público queda cerrado. No distingue a quien use la sesión o un token del usuario.
- **Alertas en la base del gateway** (`gateway_access_alerts`), una abierta por tipo y detalle, visibles en la web y en `servicio:estado` hasta descartarlas. Sin correo ni notificaciones: sumarían un servicio externo.
- **`/mcp` exige el JWT también en pedidos locales.** En el equipo que aloja Atalaya se sigue usando stdio.
- **Sin sesiones.** Streamable HTTP con respuestas JSON: un servidor por pedido y `405` a todo lo que no sea `POST`. Usa el SDK ya instalado; sin dependencias nuevas.
- **Lógica compartida.** `/api/mcp/*` y `/mcp` usan el mismo manifiesto y reenvío, y el protocolo es el mismo que el de stdio. Por HTTP solo salen los mensajes de `AppError`.
- **Nombre del servidor remoto: `atalaya`,** igual que el local; son equipos distintos.
- **Prueba con una herramienta de lectura pendiente (elegido por Lucas).** Ningún servicio declara herramientas MCP hasta ATAL-8; el criterio de punta a punta queda sin cumplir hasta entonces.
- **Avisos compactos en turquesa (pedido por Lucas).** `Notice` usa los tokens `secondary` también para advertencias y errores, con texto `text-base` y el botón a la derecha; al error lo distingue un borde más marcado. Reemplaza el gris y la tinta sólida en todos los avisos de la web.
- **Un solo aviso cuando falta GitHub (pedido por Lucas).** El inicio mostraba dos que decían lo mismo; queda el de `GitHubStatusNotice`, con la consecuencia y cómo corregirlo, y `HealthBanner` solo avisa gateway o herramientas caídas. Reemplaza lo registrado antes sobre los dos avisos.

## ATAL-19

- **El contexto pasa del revisor al repositorio (pedido por Lucas al revisar la vista previa).** `config.context` es de la plataforma para que lo lea cualquier herramienta. La migración `003_repo_context.sql` mueve `tools.pr_reviewer.settings.contextMd` o, sin él, pone la plantilla; `pr-reviewer` queda sin settings propios. Es obligatorio en `RepoConfig` para que un `PUT` incompleto falle en lugar de borrarlo. Se comentaron ATAL-7, 8, 10, 11, 14 y 18.
- **La IA no escribe ni propone cambios al contexto (elegido por Lucas).** Se edita solo desde la web, y no queda como historia aparte.
- **Herramientas habilitadas por defecto (pedido por Lucas).** Sin sección guardada están habilitadas, también con el servicio caído; reemplaza lo registrado en ATAL-18. `isToolEnabled` de `contracts` es la regla que deben usar las herramientas. Habilitar no dispara ninguna acción.
- **Verificar Jira antes de guardar (elegido por Lucas).** `jira/check` admite `{ projectKey }` y no guarda nada; sin body se comporta como en ATAL-17, que esto amplía. La pantalla solo habilita **Guardar** con la clave verificada; la regla es de la web, `PUT config` no cambia. Desvincular no necesita que Jira responda.
- **Enlace abajo, con los de GitHub (elegido por Lucas),** como «Configuración del repositorio»; la historia lo ponía en el encabezado.
- **Pantalla inicial del repo: su `README.md` (pedido por Lucas).** `RepoProvider.getReadme` lee ese nombre exacto en la rama por defecto, con la caché por ETag; un 404 o 403 es `null`, así que no se distingue «no está» de «sin permiso». Sin README se invita a crearlo en GitHub (un enlace: Atalaya no escribe nada) y se muestra `description`, opcional.
- **El README es contenido no confiable.** Se omite su HTML, las imágenes no se descargan (quedan como enlace con su texto) y los enlaces relativos apuntan a GitHub.
- **Una herramienta, un botón Guardar,** que envía interruptor y settings. El interruptor dice «Habilitado para…» o «No habilitado para…» con el nombre del repo (pedido por Lucas).
- **Lista de herramientas.** Une `GET /api/tools` con `toolsResolved`, porque la primera omite las caídas; esas se muestran con su id.
- **`SettingsComponent` suma la prop `errors`.** Ninguna herramienta registra uno todavía: se prueba con un módulo falso. Sin componente se muestra el JSON plegado, y nada si está vacío (pedido por Lucas).
- **La pantalla pide su propia copia del repo** al abrirse, y cada guardado de `config` la relee antes de escribir.
- **Sin dependencias nuevas.**

## ATAL-7

- **Cómo llega `pr-reviewer` al gateway.** `http://127.0.0.1:<GATEWAY_PORT>`, sin variable nueva; el gateway solo escucha ahí. La llamada lleva el token interno, no sigue redirecciones y tiene un tiempo máximo de 5 s.
- **Orden y errores.** Entrada (400 `VALIDATION_ERROR`), gateway (404 `REPO_NOT_REGISTERED`), herramienta (403 `TOOL_DISABLED`, solo con `enabled: false`), token (503 `GITHUB_NOT_CONFIGURED`) y recién entonces GitHub. Cualquier otro fallo del gateway, incluido un 404 sin ese código, es 502 `GATEWAY_UNAVAILABLE`.
- **`GITHUB_TOKEN` opcional en `pr-reviewer`.** Como en el gateway (ATAL-15): sin él el servicio arranca y lo informa. Es el segundo proceso que lee el token (trade-off de ADR-001).
- **Formas de respuesta.** La lista es `{ pulls }` y el detalle es el PR con `files` junto a sus campos; los schemas están en `contracts/pulls.ts`. El diff no sale en estas rutas, solo su largo (`patchChars`, 0 sin diff). A GitHub se le pide el `owner/name` que devuelve el gateway.
- **Carpetas ignoradas a cualquier profundidad (elegido por Lucas).** Así vale en monorepos. Los lockfiles se reconocen por nombre en cualquier carpeta y las extensiones sin distinguir mayúsculas; `svg` cuenta como imagen.
- **Diff anotado.** Los encabezados `@@` y `\ No newline at end of file` se conservan sin número y se quita el salto de línea final.
- **Contenido completo como función interna (elegido por Lucas).** `loadFileContents` no tiene ruta; la usará ATAL-8. Lee de a cinco archivos, la marca de truncado se agrega después de los `MAX_FILE_CHARS` caracteres y no se parte un par sustituto. Un error de GitHub se propaga: no se entrega un resultado parcial.
- **Binarios sin contenido (elegido por Lucas).** Un archivo marcado a mano cuyo texto tenga un byte nulo queda en `null`; también un texto en UTF-16.
- **Fuera de alcance.** Las herramientas MCP y `MAX_INPUT_CHARS` (ATAL-8), la publicación (ATAL-9), la interfaz y limpiar la caché al borrar un repo.

## ATAL-8

- **Respuesta en partes en lugar de un único texto (elegido por Lucas).** Claude Code guarda en un archivo los resultados de más de 50.000 caracteres (o 25.000 tokens), y Claude podría leer solo una parte. `get_pr_for_review` acepta `part` y reparte el texto en partes de hasta 40.000 caracteres, cortando entre líneas y cerrando y reabriendo las secciones. No se declara `anthropic/maxResultSizeChars` ni se toca el gateway. `MAX_INPUT_CHARS` sigue limitando el total.
- **Códigos de lectura.** Cada parte termina con un código firmado (HMAC derivado de `INTERNAL_TOKEN`) sobre repo, PR, `headSha`, archivos, número de parte, total y huella del texto. `submit_review` exige `partCodes` completos. No guarda estado: si el texto cambia entre partes (contexto, historial, foco o PR), responde `REVIEW_CONTENT_CHANGED`. Prueba que la parte llegó a Claude, no que la haya analizado.
- **`submit_review` recibe `files` (elegido por Lucas).** La entrada de la historia no lo tenía; sin él son todos los no ignorados. Los códigos obligan a repetir la misma lista.
- **Lo no entregado no se descarta (elegido por Lucas; cambia el primer criterio).** Un hallazgo sobre un archivo que no se entregó conserva archivo y líneas y queda con `outside_changes` («Posible inconveniente»), también si el archivo no existe. Se agregó una frase al texto fijo del prompt para admitirlo.
- **El Markdown no se entrega (pedido por Lucas).** `.md`, `.mdx` y `.markdown`, sea nuevo, modificado o pedido en `files`, para que la documentación del PR (decisiones, `CLAUDE.md`) no influya. Cuentan como ignorados y no vinculan PRs. Consecuencia: la documentación no se revisa. Claude Code sigue cargando el `CLAUDE.md` de la carpeta donde se abre (aceptado por Lucas).
- **Historial por vínculo (pedido por Lucas).** En lugar de las últimas 5 revisiones: hasta 10 PRs con hallazgos aceptados que compartan archivos (sin contar ignorados no pedidos), tengan un hallazgo sobre ellos o se citen como `#N`. Se juntan las revisiones de un mismo PR.
- **Memoria del proyecto.** Son el contexto del repositorio y ese historial; no se crea otra historia (elegido por Lucas).
- **Índices con prefijo.** Los nombres de la historia (`idx_prreviewer_…`) no pasan el validador de migraciones: son `prreviewer_idx_…`.
- **Argumentos del prompt.** El texto fijo no los incluye: se agregan debajo, con los marcadores `{{argumento}}`.
- **Etiquetas en contenido de terceros.** Lo que parezca una etiqueta de sección cambia `<` por `‹`, para que no cierre la suya ni se haga pasar por `repo_context` o `user_focus`.
- **Errores visibles para Claude.** El gateway solo le muestra el mensaje: el código va al principio. `INPUT_TOO_LARGE` suma `chars` y `max` al error (`ErrorDetails` y `apiErrorSchema`) y lista los archivos con el tamaño de su diff. Los 502 y 503 del servicio siguen llegando como fallo genérico (ATAL-29); queda como mejora.
- **Líneas del contenido completo.** Se numeran como `n | ` para no confundirlas con las marcas `Lnn` del diff, las únicas citables.
- **API de borradores.** Borrar vale también para una publicada; editar, solo en borrador (409 `REVIEW_NOT_DRAFT`). El lote con un id ajeno no cambia nada (404).
- **Sin dependencias nuevas.**

## ATAL-9

- **Posibles inconvenientes en un apartado propio (elegido por Lucas),** con archivo y líneas; nunca van en línea.
- **Sin hallazgos aceptados no se publica (elegido por Lucas):** 422 `NOTHING_TO_PUBLISH`.
- **Saneado más amplio que la historia (elegido por Lucas).** Además de `@`, se corta con un espacio de ancho cero el `<` que puede abrir HTML y se cierran los bloques de código abiertos; a los que tienen sangría de 1 a 3 espacios se les quita. El corte del `<` vale también dentro del código, donde no se ve: distinguirlo exigiría interpretar Markdown igual que GitHub. Como con `@`, quien copie ese código copia el carácter invisible. Los enlaces e imágenes en Markdown no se tocan.
- **Etiquetas con los valores internos (elegido por Lucas):** `[major · security · confianza high]`.
- **Rango en línea.** Todas sus líneas tienen que estar en el diff, no solo los extremos: así no cruza dos bloques, que GitHub rechaza.
- **`head.sha` antes que el hash, y también en la vista previa.** La tabla de la historia compara primero el hash, pero un commit nuevo puede cambiar el plan y daría `PREVIEW_MISMATCH` en lugar de `PR_UPDATED`.
- **Una publicación a la vez.** Mientras dura, publicar, editar o borrar esa revisión da 409 `PUBLISH_IN_PROGRESS`. Se guarda en memoria, sin migración.
- **Errores al escribir.** Un 403 o 404 pasa a `GITHUB_WRITE_DENIED`, porque el PR ya se pudo leer. `GITHUB_UNAVAILABLE` pide mirar el PR antes de reintentar: si se perdió la respuesta, reintentar duplicaría el review.
- **Tamaño.** Un texto de más de 65.536 caracteres se rechaza (`PUBLISH_TOO_LARGE`), sin recortarlo.
- **`GET /api/mcp/manifest` se comprueba en `npm run smoke`,** con los servicios compilados: el gateway y el revisor no se importan entre sí.
- **Sin dependencias nuevas.**
- **Fuera de alcance.** La interfaz (ATAL-10) y las sugerencias aplicables (ATAL-85).

## ATAL-10

- **Sin pestaña Contexto (elegido por Lucas).** El contexto es del repositorio y se edita en su configuración (ATAL-19). Las pestañas de la herramienta lo aclaran en una línea con un enlace.
- **El informe se ve dentro del repositorio (elegido por Lucas),** con la barra y la herramienta marcada. `/tools/pr_reviewer/reviews/:id` busca el repositorio y redirige; si ya no está, o la herramienta está deshabilitada o caída, lo muestra ahí mismo con un aviso.
- **Contador con el tamaño real (elegido por Lucas).** `POST …/pulls/:number/input-size` arma el mismo texto que recibe Claude y devuelve solo cantidades; se miden los archivos marcados que falten. El detalle del PR suma `deliverable` (el Markdown no se entrega ni se puede marcar).
- **El pedido es una sola pantalla:** el texto está a la vista y «Copiar» se deshabilita sin archivos, mientras mide o sobre el límite. Sin comando cuando hay foco o nombres con espacios o comas.
- **Informe desplegable (pedido por Lucas).** El resumen se ve siempre; cada nivel empieza cerrado y tiene **Aceptar** y **Descartar** para todo el nivel. **Aceptar todo** y **Descartar todo** reemplazan a «aceptar los de confianza alta» y «descartar los nit» de la historia.
- **Descartar en lugar de eliminar (pedido por Lucas; cambia la historia).** La revisión queda en el historial como «Descartada» y se puede restaurar. No se edita ni se publica, y sus hallazgos aceptados no entran al historial que recibe Claude. Una publicada no se descarta. La web ya no borra revisiones; `DELETE` sigue en el servicio.
- **Columna `discarded_at` en lugar de un estado nuevo en la tabla.** Cambiar el `CHECK` exigía rehacer la tabla, y borrarla arrastraría los hallazgos. El estado `discarded` se deriva al leer.
- **Colores de tokens,** no los rojo, ámbar, celeste y gris de la historia (ver «Colores de estado»).
- **Textos en el informe.** El código en línea y el commit van en cursiva con la fuente del texto (pedido por Lucas), y el código en línea toma el tamaño de lo que lo rodea, también en el README.
- **Markdown de Claude y de terceros** con las imágenes como enlaces, para que abrir un informe no cargue nada de fuera.
- **La vista previa muestra además los comentarios en línea,** y no repite el aviso de posibles inconvenientes (pedido por Lucas): ya figuran en el cuerpo.
- **Librerías en un archivo aparte (`vendor`).** La web ya compilaba con el aviso de Vite por superar 500 kB (505 en `main`) y el criterio pide compilar sin avisos; se separa en `vite.config.ts` sin subir el límite.
- **La demo de la vista previa no se versiona (pedido por Lucas).** El recorrido sin red ni Claude se hizo con un GitHub falso temporal; en el repo queda cubierto por los tests.
- **Sin dependencias nuevas.**

## ATAL-11

- **Sin historias nuevas para las mejoras futuras (elegido por Lucas; cambia la historia).** El backlog ya tiene las historias nuevas del revisor (ATAL-82, 83 y 85 a 90), que incluyen los PRs grandes por partes (ATAL-87). Los adaptadores por API y la revisión sin sesión abierta siguen como SE-005; los otros clientes MCP no quedan registrados aparte. El documento de alcances no cambia.
- **La revisión real del checklist es la de ATAL-9 (elegido por Lucas):** 04/12/2026, con `npm run dev` y GitHub real, sobre el PR #42.
- **`/status` y `/usage`.** Se documenta lo que consta en ATAL-29, sin datos de la cuenta.
- **Archivos sin diff.** La auditoría encontró que los que GitHub entrega sin diff por tamaño quedan ignorados por defecto y Claude no recibe aviso. No es un truncado y no se cambia código en esta historia; queda documentado en los límites de `pr-reviewer/README.md` y se corrige en ATAL-92, creada en el sprint actual (pedido por Lucas).
- **Documentación al estado real (pedido por Lucas).** Además de los dos README, se corrigieron la guía de instalación, ADR-001 a 003, la visión, los alcances y una nota en el estudio inicial.
- **ADR-003 prometía un test que no existe,** el que recorre las consultas SQL buscando prefijos ajenos. Se corrige el texto; sumar el test queda fuera de esta historia.
- **ATAL-84 se elimina (decidido por Lucas).** Proponía que Claude generara el contexto, contra lo elegido en ATAL-19: se edita solo desde la web. El conector de Jira no permite borrar historias, así que se borra a mano.
- **Resultado del checklist** en el PR y en la historia, sin un documento nuevo.
- **Sin dependencias nuevas.**

## ATAL-92

- **El Markdown es opcional (pedido por Lucas; cambia la decisión de ATAL-8).** Sigue fuera por defecto, pero se entrega si se pide en `files` o se marca en el modal. Así se puede revisar un PR de solo documentación. Sigue siendo dato no confiable.
- **El Markdown no vincula PRs, ni pedido (elegido por Lucas).** Archivos como `DECISIONES.md` cambian en casi todos los PRs y sumarían historial sin relación, que además el contador del modal no mide. Un PR de solo documentación hereda historial solo si cita `#N`.
- **Qué cuenta como «sin diff».** Los que quedan ignorados solo porque GitHub no envió el diff. Se avisa sobre todo el PR, también con `files`, para no perder los que no estaban marcados.
- **Renombrados y copias sin cambios, fuera del aviso (elegido por Lucas).** Se reconocen por el estado y 0 líneas cambiadas. Un binario renombrado y modificado se ve igual y tampoco se avisa.
- **El aviso va en el encabezado de la parte 1,** con los nombres dentro de `<files_without_diff>`, uno por línea y entre comillas: hasta 20, de hasta 200 caracteres. Su tamaño se descuenta de las partes y no cuenta para `MAX_INPUT_CHARS`.
- **Se quita `deliverable` del contrato.** Todo archivo se puede entregar.
- **Checkboxes.** «Negro» y «blanco» son `text-950` y `background-50`, que se invierten solos entre temas. La casilla es un componente propio (`Checkbox`) porque el tilde nativo no admite los tokens.
- **Sin dependencias nuevas.**

## ATAL-45

- **`TaskProvider` completo desde ahora (elegido por Lucas).** Solo `listBoards` funciona; el resto responde 501 `TASK_OPERATION_NOT_AVAILABLE` sin llamar a Jira. `SprintHistory` y los tipos de escritura se declaran ya y ATAL-47 y ATAL-49 pueden ajustarlos.
- **Jira queda detrás de dos interfaces.** Las herramientas usan `TaskProvider` (`createTaskProvider`); el gateway, además, `JiraSetup` para `jira/check` y las opciones. Un test falla si una herramienta importa algo de Jira, y el de ATAL-17 cubre también la API Agile.
- **Ids de texto en el modelo neutral,** también `config.jira.boardId`, pensando en otro proveedor (SE-001).
- **Tableros `simple` (elegido por Lucas).** Los de proyectos administrados por el equipo se clasifican pidiendo sus sprints: si Jira los admite es `scrum`; con un 400, `kanban`. Otro fallo es un error, no se adivina.
- **El campo de puntos no se elige (pedido por Lucas; cambia la historia y su cuarto criterio).** Es siempre el campo personalizado numérico llamado `Story point estimate`; las opciones lo devuelven en `pointsField`. Un proyecto que use `Story Points` u otro queda sin puntos, y la pantalla no lo avisa.
- **El vínculo de bloqueo tampoco (pedido por Lucas; cambia la historia y su cuarto criterio).** Es el que se lee «blocked by», con preferencia por `Blocks`; si ninguno, `Blocks`.
- **El patrón de ID no está en la pantalla (pedido por Lucas; cambia la historia).** Queda el valor por defecto; solo se cambia por la API.
- **Puntos y vínculo se guardan junto con lo demás.** No habilitan solos el botón: se completan al guardar la sección. Un repo en el que no se guardó nunca sigue con `storyPointsField: null`.
- **Cambiar de proyecto reinicia `config.jira`,** incluida la escritura. Lo hace la web; `PUT config` guarda lo que recibe.
- **Las opciones son del proyecto ya vinculado:** primero se guarda la clave. Un valor guardado que Jira ya no informa se muestra y se conserva.
- **Compatibilidad sin migración.** Los valores por defecto los pone zod al leer; `version` sigue en 1.
- **Guardar la sección conserva lo que cambió entretanto.** Sobre la configuración releída solo se aplican los campos que se cambiaron en la pantalla (tablero, estados terminados, escritura); lo demás, como la escritura apagada desde otra pestaña, se conserva. El campo de puntos y el vínculo de bloqueo siempre se reemplazan por los que informa Jira, también si se habían puesto por la API (pedido por Lucas); la review del PR 47 sugirió conservarlos y no se aceptó.
- **Sin dependencias nuevas.**

## ATAL-93

- **`MAX_INPUT_CHARS` pasa de tope a umbral de aviso (cambia ATAL-8, ATAL-10 y el criterio de ATAL-11 sobre `INPUT_TOO_LARGE`).** Conserva el nombre y el valor por defecto (300.000) para no tocar el `.env`. En la web (`PullInputSizeResponse`) el campo se llama `warnChars` en lugar de `maxChars`.
- **Se quita `INPUT_TOO_LARGE`** y sus textos. `get_pr_for_review` entrega todas las partes; los códigos de las partes siguen siendo obligatorios y completos. `chars` y `max` del error se conservan porque los usa `PUBLISH_TOO_LARGE`.
- **El modal no avisa ni bloquea (pedido por Lucas, 2026-12-07; antes mostraba una alerta y el umbral):** solo muestra el tamaño. `warnChars` y `MAX_INPUT_CHARS` se conservan en el contrato y la configuración, sin uso en la web. Se mantienen los demás bloqueos (sin archivos marcados o mientras se mide).
- **Otros límites revisados:** no hay tope de cantidad de partes ni de códigos, y la respuesta de cada parte sigue en 40.000 caracteres. Queda el tiempo máximo del gateway (30 s por llamada): cada llamada relee los archivos de a 5, así que un PR cerca de los 300 archivos puede acercarse a ese tiempo; no se cambió y no es un rechazo por tamaño. Si ocurriera, se revisa un subconjunto con `files`.
- **Las entradas de ATAL-8 y ATAL-10 sobre el rechazo por tamaño quedan reemplazadas por esta.** ATAL-87 y ATAL-55 dan por hecho ese rechazo y hay que revisarlas.
- **Sin dependencias nuevas.**

## ATAL-46

- **`opts` de `searchIssues` es `TaskSearchOptions` con `maxResults` (supuesto de la historia).** Sin él se lee hasta el tope de páginas.
- **Advertencias como códigos en `warnings?: string[]` de `TaskSearchResult` (elegido por Lucas).** Hoy: `STORY_POINTS_FIELD_NOT_CONFIGURED` y `JIRA_MAX_PAGES_REACHED`. `getIssue` devuelve un `TaskIssue` y no lleva advertencias.
- **El campo de sprint se detecta por nombre (elegido por Lucas):** un `GET /field` por proveedor, recordado en memoria, que busca `schema.custom = gh-sprint` o un campo personalizado llamado «Sprint». Sin él, `sprintIds` queda vacío y no se pide. No se suma nada a `JiraConfig`.
- **`total` no se informa:** `POST /search/jql` no lo devuelve y una segunda llamada solo para contar no lo justifica.
- **Tope de páginas:** `JIRA_MAX_PAGES` (por defecto 20, de 1 a 1000) se lee en el `config.ts` del gateway y llega al proveedor como `maxPages`. Páginas de 100 issues. Al llegar al tope se devuelve lo leído con `JIRA_MAX_PAGES_REACHED`, no un error.
- **Consulta neutral a JQL:** siempre acotada a `project = "KEY"` y ordenada por `Rank`. `backlog` es `statusCategory != Done` y sin sprint abierto (`sprint is EMPTY OR sprint not in openSprints()`); `sprint` y `keys` validan sus valores con regex y `text` se escapa entre comillas, así nada del llamador se interpreta como JQL.
- **Épica y padre:** un padre de nivel 1 (o llamado «Epic») va en `epicKey`; cualquier otro, en `parentKey`. Los tipos se reconocen por nombre en inglés o español; lo demás es `other`.
- **Vínculos:** `blockLinkType` da `blocks` (saliente) e `is_blocked_by` (entrante); `Relates` y `Duplicate` (nombres fijos) dan `relates`, `duplicates` e `is_duplicated_by`. El resto se descarta.
- **Fechas:** Jira da el huso como `-0300`; se normaliza a `-03:00` para ISO 8601.
- **Errores:** 401 `JIRA_AUTH`; 403 `JIRA_FORBIDDEN`; 404 de un issue `JIRA_ISSUE_NOT_FOUND`; 400 `JIRA_QUERY_INVALID` con el mensaje de Jira (máximo 300 caracteres, solo `errorMessages` y `errors`). El resto sigue como en ATAL-17 (`translateJiraStatus`), que conserva 403 y 404 como `JIRA_PROJECT_NOT_FOUND` para `jira/check`. Ningún mensaje propio lleva credenciales ni la URL.
- **429:** solo las lecturas de issues lo reintentan (hasta 3 veces); espera `Retry-After` (segundos o fecha, máximo 60 s) o, sin él, 1, 2 y 4 s. Tras el tercero responde `JIRA_UNAVAILABLE`. Los pedidos de ATAL-17 y ATAL-45 no cambian.
- **ADF:** el texto se escapa y solo se aceptan enlaces `http`, `https` y `mailto`; imágenes y archivos adjuntos se marcan `[contenido no soportado]`, igual que cualquier nodo desconocido. La anidación se corta a 30 niveles.
- **Las filas de ATAL-46 de `TASK_OPERATION_NOT_AVAILABLE` se quitan** de los tests de ATAL-45: las operaciones ya existen.
- **Fix de frontend en este mismo PR (pedido por Lucas, se aparta de la regla de un PR por historia y de `fix-NN`).** En el historial del revisor de PRs, Estado, Riesgo y Aceptados se centran bajo su cabecera, y el estado `draft` pasa a decir «No publicada» en lugar de «Borrador», también en el informe. No hay entrada en el registro de fixes.
- **Sin dependencias nuevas.**

## ATAL-47

- **`onCalls` para informar el costo (elegido por Lucas).** `getSprintHistory` conserva `SprintHistory[]`; `options.onCalls(n)` recibe al terminar cuántos pedidos se hicieron. Cuenta los pedidos de la operación (sprints, campos, estados, búsquedas y changelogs), no los reintentos de un 429. **No se agregó un log** como se había propuesto: el proveedor no tiene logger y el callback alcanza.
- **`removed` documentado como incompleto (elegido por Lucas).** `sprint = <id>` no trae los issues quitados que quedaron sin sprint; se documenta en el README de `core` y no se usa el reporte interno de Jira Software.
- **`JIRA_BOARD_NOT_CONFIGURED` (400)** lo lanzan `listSprints` y `getSprintHistory`. `listBoards` trabaja por proyecto y `getSprintIssues` recibe el `sprintId`, así que no lo necesitan.
- **`JIRA_BOARD_NO_SPRINTS` (400):** un tablero kanban hace que Jira responda 400 al pedir sprints; se traduce a este código en lugar de `JIRA_QUERY_INVALID`.
- **Qué sprints entran:** solo los cerrados con `completeDate`; los demás se descartan. Se ordenan por `completeDate` descendente y se toman `lastClosed` (por defecto 10, 0 no pide issues ni historial).
- **Reglas del cálculo:** entrada en `startDate` o antes = comprometido, estrictamente después = agregado, sin tolerancia. `completed` mira el estado en `completeDate`, no importa cuándo se terminó. `carriedOver` es todo issue que sigue en el sprint al cierre sin estar terminado, vaya a otro sprint o vuelva al backlog (así las cuentas cuadran; lo señaló la revisión del PR). Jira lo saca o lo mueve unos segundos después de `completeDate`, y eso no cuenta como `removed`. `removed` y `added` usan los puntos del cierre. El resto está en el README de `core`.
- **Estado terminado:** `doneStatuses` o categoría `done`, tomada de `/project/{key}/statuses` (la misma lectura de ATAL-45). Un estado que ya no existe en el proyecto no cuenta como terminado y deja el sprint con `historyComplete: false`.
- **Historial de un issue que falla:** solo 401 corta la operación; cualquier otro fallo (403, 404, 429 agotado, formato inesperado, más de 20 páginas) deja ese sprint con `historyComplete: false`. Sin caché hasta ATAL-48 se pide el historial de todos los issues, de a uno; dentro de una llamada, el de un issue que reaparece en varios sprints se pide una sola vez.
- **Aproximación sin historial:** el issue se cuenta como comprometido, completado si hoy está terminado (y se resolvió antes del cierre) y arrastrado si no.
- **`getSprintIssues`** devuelve solo `TaskIssue[]`: descarta las advertencias de `searchIssues`.
- **Estado histórico desconocido:** si el estado de un issue al cierre ya no existe en el proyecto y no es el actual ni está en `doneStatuses`, el sprint queda con `historyComplete: false` en lugar de asumir que no estaba terminado.
- **`JIRA_BOARD_NOT_FOUND` (404):** un 403 o 404 en los sprints del tablero configurado se informa como tablero inexistente o sin permiso, no como proyecto. El 400 sigue como `JIRA_BOARD_NO_SPRINTS` con el mensaje de Jira.
- **Revisión del PR (hallazgos que no se corrigieron):** el contador de `onCalls` es del proveedor y no por invocación; con una sola llamada a la vez es exacto y ATAL-48 lo replanteará con la caché. Tampoco se usó `changelog/bulkfetch` ni concurrencia: queda para ATAL-48.
- **Fix de frontend en este mismo PR (pedido por Lucas, fuera de la regla de un PR por historia y de `fix-NN`).** En el detalle de «Pedir revisión» se ocultan las dos barras de desplazamiento, la del diálogo y la de la lista de archivos, con la utilidad `scrollbar-none` y la prop `hideScrollbar` de `Modal`, que solo usa este diálogo; el contenido sigue desplazándose. No hay entrada en el registro de fixes.
- **Fix de frontend en este mismo PR (segundo, pedido por Lucas):** se quita «Descartar todo» del detalle de una revisión (queda «Aceptar todo», los «Descartar» de cada sección y «Descartar revisión»). `BulkActions` recibe `discard` opcional.
- **Sin dependencias nuevas.**

## ATAL-48

- **Decorador aparte, no un cambio de `TaskProvider` (elegido por Lucas).** `createCachedTaskReader` envuelve a un `TaskProvider` y devuelve `{ data, cachedAt, stale }` (`Cached<T>` en `packages/contracts`, con `TaskReadOptions { refresh }`). `TaskProvider` y sus consumidores no cambian.
- **Fixtures: los captura Lucas (elegido por Lucas).** Hasta que lo haga, los de `packages/core/test/fixtures/jira/` están armados a mano con la estructura de las respuestas reales y pasados por el anonimizador; `scripts/capture-jira-fixture.ts` graba (solo lecturas, fuera del repo) y `scripts/anonymize-jira-fixture.ts` anonimiza. Renovarlos es copiar la salida a esa carpeta.
- **Clave de caché con huella de la configuración.** `cache_key` es `<operación>:<parámetros>@<huella>`; la huella es un hash de la configuración de Jira del repositorio sin `writeEnabled`. Sin ella, cambiar el campo de puntos o los estados terminados serviría datos viejos para siempre en el historial sin vencimiento. `scope` es `<host del sitio>/<projectKey>`, como pide la historia.
- **Qué no vence.** Solo el historial de un sprint cerrado con `historyComplete: true`. Un historial incompleto (falló el changelog de algún issue) vence con el TTL y se reintenta. Issues, búsquedas, tableros y listas de sprints (también la de cerrados, que cambia al cerrar uno) vencen con el TTL.
- **`stale` solo con `JIRA_UNAVAILABLE`.** Credenciales inválidas, permisos y «no encontrado» se propagan: servir caché los taparía. El dato viejo se devuelve aunque haya vencido, y con `refresh: true` también.
- **`refresh: true` en el historial vuelve a pedir también los sprints cerrados completos.** Sin `refresh` nunca se repiten; con él, es un pedido explícito del usuario.
- **`sprintIds` en `getSprintHistory` del proveedor.** Opción nueva de `TaskProvider.getSprintHistory` para pedir solo los sprints que faltan en la caché; sin ella, nada cambia. La caché guarda cada sprint por separado.
- **`JIRA_CACHE_TTL_SECONDS`** (opcional, 1 a 86400, por defecto 300) la lee `gateway/src/config.ts` y viaja en `JiraCredentials.cacheTtlSeconds`. **El gateway todavía no usa el lector**: aún no hay ningún consumidor de `TaskProvider`, así que se lo cablea cuando llegue el primero (ATAL-49 o las herramientas MCP). `invalidate` queda listo para ATAL-49 y por ahora solo lo prueban los tests.
- **`onCalls` con caché.** Cuenta los pedidos del proveedor para los sprints que faltan (la lista de sprints que lee el lector no se cuenta); con todo en caché recibe 0. Es lo que ATAL-47 dejó para esta historia.
- **El escáner de fixtures** detecta correos (salvo `@ejemplo.test`), sitios `*.atlassian.net` (salvo `ejemplo.atlassian.net`), `accountId` (`123456:uuid` o 24 hexadecimales) y avatares de `atl-paas.net` o Gravatar. En los mensajes de error solo muestra los primeros 3 caracteres: los logs de CI son públicos.
- **Lista blanca en el anonimizador y en la captura (revisión del PR).** La captura pide solo los campos que lee el adaptador (`BASE_FIELDS` más los de sprint y puntos de la instancia), no `*all`; el anonimizador conserva de un issue solo esas claves y descarta el resto, y el escáner de fugas también detecta `*.atlassian.com` y `*.jira.com`. Sigue sin reescribir la clave del proyecto, y la revisión manual antes de commitear sigue siendo obligatoria.
- **Captura validada (revisión del PR, CodeQL).** `baseUrl` debe ser `https://<sitio>.atlassian.net` (la regla del gateway), la clave de cada issue de la respuesta debe tener forma de clave antes de usarse en la ruta y en el nombre del archivo, y la ruta va con `encodeURIComponent`.
- **`stale` también en el historial (revisión del PR).** Si Jira no responde (`JIRA_UNAVAILABLE`) al pedir los historiales que faltan, se devuelven los guardados aunque hayan vencido o se haya pedido `refresh`, con `stale: true`; si a algún sprint no le queda ninguno, falla. Antes solo la lista de sprints caía a `stale`.
- **Concurrencia (revisión del PR).** Lecturas iguales simultáneas comparten un pedido; un contador por scope, que sube con `invalidate`, impide guardar lo que se pidió antes del cambio, y `invalidate` también suelta las cargas en vuelo del scope para que una lectura nueva no se sume a ellas. Solo vale dentro de un proceso; la lectura del historial no comparte pedidos, solo respeta el contador.
- **Poda y contenido sin cifrar (revisión del PR).** Al crear el lector se borran las entradas pedidas hace más de 30 días, salvo las de `sprint-history:`, que no vencen por diseño (las de una huella vieja quedan). `core_jira_cache` guarda en claro lo que devuelve Jira, igual que `core_gh_cache` con GitHub; la base es local (`data/atalaya.db`).
- **Sin dependencias nuevas.**

## ATAL-49

- **Barras de desplazamiento invisibles como estándar (pedido por Lucas).** Todo `Modal` oculta su barra con `scrollbar-none` y se elimina la prop `hideScrollbar`, que solo existía para el diálogo de «Pedir revisión». Las listas con altura máxima usan la misma utilidad. Queda escrito en `CLAUDE.md`.

- **Texto a ADF con `marklassian` 1.3.0, versión exacta.** Se eligió una librería de Markdown a ADF en vez de armar el ADF a mano. Se fija sin `^` para que una actualización o el abandono del paquete no cambien el comportamiento sin que se note (trae `marked` 16.4.2). Como la librería no es una barrera de seguridad, el resultado pasa por una lista blanca propia de nodos y marcas (`sanitizeAdf`): bloquea el nodo de extensión `<adf>`, los enlaces que no son `http`, `https` o `mailto` y las imágenes externas, y un nodo desconocido pasa a ser un párrafo `[contenido no soportado]`.
- **Sentido de los vínculos, probado contra Jira real.** Para «X bloquea a Y», el cuerpo lleva `inwardIssue = X` y `outwardIssue = Y`; `is_blocked_by` lo invierte. `createLink` lee el vínculo creado para verificarlo.
- **Qué se puede deshacer.** Todo salvo `create_issue`. Deshacer va en orden inverso y, para ediciones y transiciones, compara antes con Jira: si alguien cambió el campo después, esa operación queda `undo_failed` (reintentable) y no se pisa. Si lo único aplicado son creaciones, responde `NOTHING_TO_UNDO`.
- **Conflictos campo a campo.** Se compara el `before` con Jira solo de lo que cada operación toca (título, descripción, puntos, responsable, etiquetas; que el vínculo ya exista o no; el estado; el sprint). Cualquier diferencia marca el campo y aplicar responde 409 `CONFLICT` con `conflicts: [{ opIndex, key, fields }]` (se sumó `conflicts` opcional al esquema de error).
- **`previewHash`.** Es el SHA-256 del JSON estable de `{ id, ops }` de la vista previa. Aplicar la recalcula con lo que Jira tiene en ese momento (lectura con `refresh`) y, si difiere, 409 `PREVIEW_MISMATCH`. El `summary` y el estado no entran en el hash.
- **Un solo aplicar o deshacer a la vez por cambio**, con un cerrojo en memoria del gateway (409 `APPLY_IN_PROGRESS`). Un cambio aplicado, deshecho o descartado no se puede aplicar de nuevo (`CHANGE_NOT_PENDING`).
- **Resultados y estados.** Cada operación guarda su resultado (`applied`, `failed`, `skipped`, `undone`, `undo_failed`, `not_undoable`). Aplicar se detiene en la primera que falla: `applied` si todas salieron, `partially_applied` si alguna salió y otra no, `failed` si ninguna. La caché de Jira se invalida siempre, aunque falle.
- **Los títulos de las operaciones los arma el gateway**, no la herramienta, para que no los falsee; el `summary` sí lo redacta quien propone (la IA o la herramienta), hasta 1000 caracteres, y se muestra como texto.
- **Solo la web aplica, deshace y descarta.** No existe ninguna herramienta MCP para eso (lo cubre un test sobre el manifiesto y la lista de herramientas). Los `POST` bajo `/api/backlog-changes` exigen un `Origin` permitido (el de la web local, el público solo con Access, o el mismo sitio); sin `Origin` se rechazan con 403 `ORIGIN_NOT_ALLOWED`. Aplicar y deshacer exigen `jira.writeEnabled`; descartar es solo local y no.
- **Descartar un cambio pendiente.** Un cambio con conflicto no tenía salida: se agregó descartarlo (`POST /api/backlog-changes/:id/discard`), solo local, sin tocar Jira. No se ofrece «aplicar igualmente» pisando lo que cambió en Jira.
- **Límites.** Hasta 50 operaciones por cambio y 200 cambios en el historial de un repositorio; los valores de la vista previa se recortan a 2000 caracteres.
- **`reviewUrl` es solo una ruta** (`/backlog-changes?change=ID`): la web la resuelve y redirige a la página del repositorio del cambio. Nada en la respuesta lleva el origen de la plataforma.
- **Migración `004` editada antes de fusionar.** La columna `summary` se agregó a `004_backlog_changes.sql` y no a una migración nueva, porque la rama no estaba instalada en ninguna base.
- **Acceso desde la web.** El historial vive en `/repos/:id/backlog-changes` (sin selector de repositorio), con un aviso en la página del repositorio solo si hay pendientes y un enlace desde la configuración de Jira. Aplicar y deshacer son botones de la web; la revisión se cierra con la ✕ (no hay «Cancelar»).
- **Criterio de aceptación 7 sin verificar.** No hay todavía ninguna herramienta que proponga cambios, así que la prueba manual contra un issue de prueba (editar el título y deshacer) queda pendiente hasta la primera historia que use el servicio (el linter, ATAL-56, u otra de las que escriben en Jira). El sentido de los vínculos se probó contra Jira real con los issues de prueba ATAL-97 y ATAL-98; el resto del cliente de escritura se cubre con tests sin red.
- **Sin dependencias nuevas** salvo `marklassian`, confirmada por Lucas.

## ATAL-94

- **Dependencia nueva: `@napi-rs/keyring` 2.1.2 (confirmada por Lucas en el plan).** Reemplazo mantenido de `keytar` (archivado). MIT, binarios precompilados por plataforma como dependencias opcionales y sin script de instalación, así que sirve con `npm ci --ignore-scripts`. Se declara en `packages/core` y se importa solo con `SECRETS_BACKEND=os` (importación dinámica): con `env`, el CI y los tests ni la cargan. Queda fuera del bundle de `esbuild` como cualquier paquete de npm.
- **`config.ts` sigue síncrono.** La historia pedía decidir entre un `config.ts` asíncrono o secretos ya resueltos. Se eligió lo segundo: `resolveSecretEnv(nombres, opciones)` (core) arma el entorno con solo los secretos de ese servicio y cada `index.ts` se lo pasa a `loadConfig(env)`. No cambia ningún `config.ts` ni sus tests, y cada servicio ve solo los suyos (ATAL-6): el gateway pide `INTERNAL_TOKEN`, `GITHUB_TOKEN` y `JIRA_API_TOKEN`; `pr-reviewer`, `INTERNAL_TOKEN` y `GITHUB_TOKEN`. Con `env`, `resolveSecretEnv` quita del entorno los secretos que el servicio no pidió.
- **Identificador de instalación.** Los primeros 12 caracteres del SHA-256 de la ruta del clon (sin distinguir mayúsculas ni barras). Las entradas son `atalaya/<id>` (servicio) y el nombre del secreto (usuario). Mover el clon de carpeta cuenta como otra instalación.
- **`list` y el almacén se reducen a la lista cerrada.** `list` pregunta por cada nombre conocido en vez de enumerar el almacén, para no leer entradas ajenas.
- **Los errores del módulo nativo no se reenvían.** El mensaje dice qué operación falló y con qué nombre, nunca el texto original, y un nombre inválido no se repite (un valor pegado por error donde va el nombre no llega a la consola ni a un log).
- **El almacén de Windows es por usuario, y los servicios corren como `atalaya-servicios` (elegido por Lucas).** Un `set` desde su consola quedaría en su almacén, ilegible para esa cuenta. `npm run secretos:servicio` (acción `secretos` de `tareas.ps1`, como administrador) corre `secretos.ts` con esa cuenta en una tarea temporal, como `comprobar`. El valor viaja en un archivo de un solo uso dentro de una carpeta nueva en `%ProgramData%` creada por el administrador (solo administradores, SYSTEM y esa cuenta), no en `data/`: esa cuenta controla `data/` y el administrador no debe tocarlo con procesos suyos vivos (revisión de seguridad de ATAL-31). La tarea devuelve un JSON sin valores. Cada carga rota la contraseña de la cuenta, como `comprobar`.
- **`migrar`, en dos pasos para la cuenta de servicio.** La cuenta del servicio no puede escribir el `.env` (el código es de solo lectura para ella). Copia los secretos con `migrar --sin-vaciar` bajo esa cuenta, y después el administrador corre `vaciar-env` con los nombres migrados. Antes de tocar el `.env` se comprueba que el almacén devuelve el mismo valor. `migrar` también deja `SECRETS_BACKEND=os` en el `.env`, o los servicios seguirían buscando en él. Con `npm run secretos -- migrar` (tu usuario) es un solo paso.
- **`npm run secretos` usa siempre el backend `os`,** sin importar `SECRETS_BACKEND`: es una orden explícita de escribir en el almacén. Se corre con `tsx` (ya era herramienta de desarrollo).
- **Queda sin probar en un equipo real:** el almacén de la cuenta `atalaya-servicios`, la tarea temporal y la carpeta en `%ProgramData%`. Los tests usan dobles; la sintaxis de `tareas.ps1` se comprobó con el analizador de PowerShell. Es la verificación manual de Lucas (criterio 5).
- **Fuera de alcance.** `JIRA_BASE_URL`, `JIRA_EMAIL` y `ACCESS_*` no son secretos y siguen en el `.env`; el respaldo (ATAL-32) no los copia ni se cambió. La historia de OAuth de Jira sumará sus nombres a `SECRET_NAMES`.

## FIX-03

Decisiones sobre los hallazgos de la revisión del PR #53 que no se corrigen con código (el resto está en `registro-de-fixes.md`).

- **`Origin` no autentica a un cliente local.** Los `POST` bajo `/api/backlog-changes` exigen un `Origin` permitido, pero cualquier proceso que no sea un navegador puede fijarlo, y detrás de un DNS rebinding el navegador envía `Origin` y `Host` iguales. Lo que garantiza «solo se aplica desde la web» es que no existe una herramienta MCP que aplique (lo comprueba un test con la lista exacta del manifiesto), no el servidor. Un proceso local con shell, por ejemplo una sesión de Claude con prompt injection, podría llamar a `apply` con ese encabezado. No se agrega un token de acción: Atalaya es de un solo usuario y otro proceso con el mismo acceso podría pedirlo igual. Si algún día hay varios usuarios, hace falta una barrera real (cookie `HttpOnly` y doble envío). La lista de hosts permitidos del gateway es el complemento contra el DNS rebinding.
- **`scrollbar-none` en todo `Modal` se mantiene.** Lo pidió Lucas como estándar de la interfaz y está escrito en `CLAUDE.md`. La revisión lo señaló como fuera del alcance de ATAL-49: queda registrado aquí que fue una decisión explícita y no un efecto colateral.
- **`ON DELETE CASCADE` en `gateway_backlog_changes` se mantiene.** Quitar un repositorio de Atalaya borra también su historial de cambios al backlog. El historial no es una auditoría: lo que se escribió en Jira queda en el historial de Jira. Si en el futuro se quiere una auditoría, será una tabla aparte sin cascada.
- **Estado `applying` y resultado por operación (pedido por Lucas).** `apply` pasa el cambio a `applying` antes de escribir en Jira y guarda el resultado de cada operación apenas termina; antes de cada una la deja marcada `unconfirmed` ("se estaba aplicando"). Un `applying` no se puede aplicar ni descartar. Al arrancar, el motor resuelve los `applying` que quedaron por un corte: lo guardado se conserva, lo no intentado pasa a `skipped` y lo en curso queda `unconfirmed`; el cambio queda `partially_applied` (o `failed` si no se alcanzó a escribir nada). Así reaplicar tras un corte ya no duplica un `create_issue`: el cambio deja de estar pendiente. La migración 005 reconstruye la tabla (SQLite no cambia un CHECK) y conserva las filas.
- **Resultado `unconfirmed` para fallos ambiguos.** Un timeout, un error de red o un 5xx tras enviar la escritura (`JIRA_WRITE_UNCONFIRMED`, código nuevo en core; las lecturas siguen con `JIRA_UNAVAILABLE`) deja la operación `unconfirmed`, no `failed`, y detiene el resto. Cuenta como posiblemente aplicada: el cambio queda `partially_applied` y se puede deshacer. Al deshacer una operación sin confirmar, si Jira no está como la habría dejado, se asume que no se aplicó y queda `unconfirmed` con el motivo, sin pisar nada. Un `create_issue` sin confirmar no tiene clave conocida y no se deshace: se revisa en Jira.
- **La descripción se compara y se deshace como Markdown.** Para evitar la pérdida de contenido, la edición de una descripción que lleva el marcador `[contenido no soportado]` no se puede aplicar (conflicto en la vista previa). Guardar el ADF crudo como `before` se descartó: cambia el contrato y el modelo neutral de tareas.

## ATAL-95

- **Todo valor propio de la instalación va al `.env` y se valida en `gateway/src/config.ts`.** Variables nuevas: `PUBLIC_HOSTNAME`, `ALLOWED_ORIGINS`, `UPDATE_REPO` y `UPDATE_TIME`. Ninguna es un secreto, así que no pasan por el almacén de ATAL-94.
- **`PUBLIC_HOSTNAME` es obligatoria con Access y no existe sin él.** Las tres (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` y `PUBLIC_HOSTNAME`) van juntas o ninguna; con una sola el gateway no arranca y dice cuál falta. Se normaliza a minúsculas y se valida como nombre de dominio, sin esquema ni puerto. No se agregó `ACCESS_ENABLED`: «Access activo» ya era «las variables de Access presentes», y una segunda variable permitiría combinaciones contradictorias.
- **`ALLOWED_ORIGINS` reemplaza a los orígenes de desarrollo cuando se define** (lista separada por comas, cada una `http(s)://host[:puerto]` sin ruta). Vacía usa `127.0.0.1:5173` y `localhost:5173`. Con Access se suma siempre el dominio publicado.
- **La web recibe lo propio de la instalación del gateway** en `GET /api/system/instance` (`accessEnabled`, `publicHostname`, `updateTime`), no se compila en el bundle: así `web/dist` no depende de quién lo construye y el guardia puede exigirlo limpio. No expone secretos ni el equipo de Access.
- **«Cerrar sesión» se muestra si Access está activo y la página se sirve desde `publicHostname`.** La segunda condición se mantiene: por `127.0.0.1` la ruta de cierre de Cloudflare no existe. Ya no se compara con ningún dominio fijo.
- **Los contratos dejan de tener el dominio.** `PUBLIC_HOSTNAME` y `PUBLIC_ORIGIN` pasan a `publicOrigin(hostname)`, y el comando de registro del MCP remoto lleva el marcador `<su-dominio>` (así lo documentan el README y la guía) con `mcpRemoteRegisterCommand(hostname)` para la web. En una instalación solo local la página `/claude` explica qué falta para publicar en lugar de mostrar un comando inútil.
- **`UPDATE_REPO` no tiene valor por defecto.** Un valor «genérico» sería el repositorio de otra persona. Sin ella la web de versión dice que falta y no consulta GitHub. La instalación de Lucas debe agregar `UPDATE_REPO=` con su repositorio.
- **`UPDATE_TIME` la leen el gateway (para mostrarla) y los scripts de actualización (`leerAjustes`).** `tareas.ps1` ya no fija la hora al instalar las tareas: sin `-Hora`, la tarea toma `UPDATE_TIME` del `.env` en cada revisión, así que cambiarla no exige reinstalar. `-Hora` sigue existiendo y gana si se pasa.
- **Las tareas ya instaladas conservan `--hora 04:00`.** Se registraron con esa hora fija, así que ignoran `UPDATE_TIME` hasta reinstalarlas con `npm run servicio:instalar` (una vez). Se documenta en la guía en vez de hacer que el actualizador ignore `--hora`, porque `-Hora` sigue siendo un override explícito. Con la hora por defecto no hay diferencia.
- **`UPDATE_TIME` no se valida en `leerAjustes`.** Lo usan servicio, control y restaurar sin necesitar la hora: un valor mal escrito no debe impedirles arrancar. Lo rechaza `ultimoHorario` (`Hora inválida`) al correr `actualizar.ts`; el gateway sí lo valida al arrancar (`config.ts`).
- **Actualizar con Access activo exige `PUBLIC_HOSTNAME` antes de instalar.** Si falta, el gateway nuevo no arranca y el actualizador vuelve a la versión anterior, pero deja ese commit como fallido hasta corregir el `.env`. Se avisa en el PR y en la historia en lugar de agregar una verificación previa al actualizador (alcance de otra historia).
- **Test de guardia `scripts/check-instance-values.ts` (`npm run check:instance`, y en `npm test`).** Busca el dominio y la cuenta de GitHub del proyecto, rutas `X:\Users\<nombre>`, sitios `*.atlassian.net` que no sean de ejemplo y correos que no sean de dominios ficticios. Estos dos últimos se buscan por formato con una lista de lo permitido, sin escribir valores reales. Revisa código, scripts, README, guía de instalación, `.env.example` y `web/dist` (en CI, tras compilar). Excepciones explícitas: `DECISIONES.md`, `CLAUDE.md`, los ADR, el registro de fixes, los documentos previos y los fixtures anonimizados; no mira el `.env` local ni el resto de las carpetas `dist`. El test que corre en `npm test` no revisa `web/dist` (depende de cómo se compiló en cada máquina); eso lo hace `npm run check:instance` en el job Bundle, tras compilar. Imprime solo una muestra tapada.
- **Fuera de alcance:** asistente de primera configuración; `CLAUDE.md` y los ADR siguen nombrando el dominio original (documentos históricos).

## FIX-04

- **«Verificar acceso a GitHub» sale de la página del repo (pedido por Lucas).** La verificación ya está en la configuración del repositorio y en el alta; en la página quedan fijos abajo a la derecha «Configuración del repositorio» y «Ver en GitHub». Reemplaza lo anotado en «Página del repo» de ATAL-16. `GitHubAccessCheck` pierde las opciones `floating` y `actions`, que solo usaba esa página.
- **La segunda revisión parte de la primera (pedido por Lucas).** Para un PR ya revisado, `get_pr_for_review` agrega `previous_review` (resumen, riesgo y cada hallazgo con lo que decidió el usuario: aceptado, descartado o sin decidir) y `changes_since_previous_review` (commits nuevos y diff anotado de lo que cambió desde el commit revisado, solo de los archivos que se entregan). Sigue entregando el PR completo: un commit nuevo puede romper lo que antes estaba bien.
- **Qué cuenta como «revisión anterior».** La más reciente del mismo PR que no se descartó, aunque siga en borrador. Se usa el `head_sha` que ya se guardaba: no hay migración. El PR actual sale de `review_history` para no repetirlo.
- **La comparación nunca hace fallar la revisión.** `RepoProvider.compareCommits` compara dos shas completos. Si el commit ya no es ancestro (rebase o force-push) o GitHub no puede compararlo, el texto lo dice y Claude revisa el PR completo. GitHub entrega hasta 300 commits y 300 archivos; si hay más se avisa.
- **Los cambios traídos de la rama base también aparecen.** La comparación es entre commits, así que un merge de `main` a la rama suma sus cambios. El texto lo advierte; no se intenta separarlos.
- **El contador de tamaño de la web no suma los diffs nuevos.** `input-size` mide con `buildReviewInput` sin archivos, así que cuenta el texto de la revisión anterior pero no los diffs desde esa revisión de cada archivo. Es un error por defecto, acotado por el tamaño de esos diffs.
- **El prompt fijo de ATAL-8 suma una regla** sobre `previous_review` y los dos bloques nuevos entran en la lista de datos no confiables y en las secciones que se neutralizan.

## FIX-05

Corrige un fallo de ATAL-94 descubierto al instalarlo en `C:\atalaya-prod` (detalle en `registro-de-fixes.md`).

- **El Administrador de credenciales no sirve para la cuenta del servicio.** Su cifrado (DPAPI de usuario) depende de la contraseña de la cuenta. `instalar` y `comprobar` de ATAL-31 la resetean como administrador a propósito, y `secretos:servicio` de ATAL-94 también lo hacía en cada llamada. Windows no permite descifrar lo guardado antes de un reseteo hecho por un administrador: el almacén de `atalaya-servicios` quedó vacío, el gateway cayó con `INTERNAL_TOKEN: es obligatorio` y `npm run actualizar` hizo rollback. Certeza: el síntoma, el log del gateway y que `PasswordLastSet` coincidió con el `list`. Que el reseteo sea la causa lo explica la documentación de DPAPI y no se reprodujo en una cuenta de prueba.
- **Opción A (elegida por Lucas): backend nuevo `machine`.** `SECRETS_BACKEND` pasa a `env | os | machine`. `machine` guarda un archivo JSON con un valor por secreto cifrado con DPAPI de ámbito de equipo, que no depende de ninguna contraseña. `os` queda para el usuario de Windows de quien corre la plataforma a mano. `@napi-rs/keyring` se mantiene solo para `os`.
- **El control de acceso es la carpeta.** DPAPI de equipo la descifra cualquier proceso del equipo, así que el archivo vive en `%ProgramData%\Atalaya\<id>` (fuera del clon) con permisos explícitos sin herencia: administradores y SYSTEM, control total; `atalaya-servicios`, solo lectura. Ningún valor está en claro en disco. En otro equipo el archivo no se descifra. Cada valor lleva como entropía `atalaya/<id>/<nombre>`, que lo ata a la instalación.
- **Sin tarea temporal y sin tocar contraseñas.** El administrador corre `secretos.ts --almacen equipo` desde su consola (el valor se pide sin eco en ella) y escribe el archivo directamente. Se elimina la tarea bajo `atalaya-servicios`, el archivo temporal del valor y el vaciado del `.env` en dos pasos de ATAL-94. `secretos:servicio` ya no cambia la contraseña de la cuenta ni las tareas.
- **La carpeta no se usa si no es de un administrador.** `ProgramData` deja a cualquier cuenta crear carpetas; una cuenta comprometida podría dejar `Atalaya` o `<id>` ya creada, o como enlace. `tareas.ps1 secretos` aborta si la carpeta (o la superior) existe con un enlace o un propietario que no sea administradores, SYSTEM o TrustedInstaller; si no existe, la crea y fija los permisos. Es la misma razón por la que no se usa `data/` (revisión de seguridad de ATAL-31).
- **DPAPI por PowerShell, sin módulo nativo.** `[Security.Cryptography.ProtectedData]` con `LocalMachine`, por la ruta completa de `System32`. Datos y entropía van en base64 por la entrada estándar, no por la línea de comandos. Los errores no se reenvían (podrían llevar el dato). Cuesta unos 0,4 s por operación, una vez por secreto al arrancar.
- **`SECRETS_BACKEND=os` no se recomienda para servicios.** La guía lo dice. Quien ya migró con ATAL-94 tiene el almacén vacío y debe volver a cargar los secretos.
- **Sin probar en un equipo real:** la carpeta con sus permisos y la lectura por la cuenta `atalaya-servicios`. Sí se probó el cifrado y descifrado reales en Windows (tests y una corrida de extremo a extremo) y la sintaxis de `tareas.ps1`.

## ATAL-96

- **Los tokens OAuth no van al almacén de secretos (se aparta de la historia, aprobado por Lucas).** El almacén de la instalación permanente (`machine`) es de solo lectura para la cuenta del servicio, y los tokens de Atlassian rotan en cada renovación. Van en `data/jira-oauth.json`, junto a la base, cifrados con AES-256-GCM y una clave derivada (HKDF) del client secret, que sí vive en el almacén. No hacen falta carpetas, permisos ni cuentas nuevas. La base, los logs y las respuestas HTTP no los contienen.
- **Lo que protege y lo que no.** Una copia de `data/` o un respaldo no alcanzan para usar los tokens. Quien tenga además el client secret puede descifrarlos.
- **Nada de esto impide arrancar.** Un archivo ausente, dañado o cifrado con otro secret se trata como «hay que reconectar».
- **Sin vuelta silenciosa al token de API.** Con una conexión OAuth guardada se usa esa, aunque haya `JIRA_API_TOKEN`. Si Atlassian rechaza la renovación queda en `needs_reconnect` y Jira falla hasta reconectar o desconectar; solo desconectando se vuelve al token.
- **Permisos de escritura solo si hacen falta (elegido por Lucas).** Se piden si algún repositorio tiene la escritura habilitada; si se habilita después, la web avisa y ofrece reconectar. Lectura: `offline_access`, `read:jira-work`, `read:board-scope:jira-software`, `read:sprint:jira-software`, `read:project:jira`. Escritura: `write:jira-work`, `write:sprint:jira-software`, `write:board-scope:jira-software`. La lista sale de la documentación; la confirma la verificación manual contra un sitio real.
- **Permiso faltante.** Antes de escribir se comprueba que esté concedido; en las lecturas, un 401 «scope does not match» de Atlassian se informa como `JIRA_SCOPE_MISSING`, sin renovar el token.
- **Ruta extra `POST /api/jira/connection/site`** para elegir sitio cuando la cuenta autoriza más de uno.
- **`GET /internal/jira/credentials` no tiene consumidores todavía:** queda para las herramientas que lean Jira.
- **La web no lista los permisos concedidos** (pedido de Lucas en la revisión); `GET /api/jira/connection` los sigue informando.
- **Distribución (sin resolver).** El client secret no puede viajar en un instalador: cualquiera podría extraerlo. Hoy cada instalación registra su propia app. Opciones para después: PKCE sin secret, si Atlassian lo admite para 3LO (no está confirmado), o un servicio propio mínimo que haga el canje del código y la renovación. Cualquiera de las dos obliga además a derivar de otra cosa la clave del archivo de tokens.

## ATAL-85

- **El reemplazo se publica exacto (elegido por Lucas).** El saneado que corta `@` y `<` rompería el código al aplicarlo; dentro de un bloque de código GitHub no notifica ni interpreta HTML. La cerca es más larga que cualquiera del reemplazo.
- **Se descarta un reemplazo con caracteres ocultos (elegido por Lucas):** controles (salvo tabulación y salto de línea), invisibles, de dirección de texto y separadores Unicode. Rechaza también los emojis compuestos con ZWJ.
- **Los bloques `suggestion` del texto libre se publican como texto (elegido por Lucas):** solo `suggested_change` genera sugerencias aplicables. Cambia el saneado de ATAL-9.
- **«Líneas nuevas del diff»** son las agregadas y las de contexto, como en los comentarios en línea. Se exigen `file`, `line_start` y `line_end` tal como llegan, sin completarlos.
- **Se guardan las líneas originales** junto al reemplazo, para mostrar el antes y el después sin volver a GitHub.
- **El antes y el después de la vista previa viajan en su respuesta** (`inlineChanges`, de la misma lectura que el plan), no salen de los hallazgos que la web tiene en memoria. No entran en lo que se envía a GitHub.
- **Un reemplazo vacío borra las líneas;** el texto del reemplazo no se edita desde la web.
- **El interruptor se guarda en la base,** porque el `previewHash` se calcula en el servidor.
- **Aspecto (pedido por Lucas):** etiquetas «Trae un arreglo» y «Arreglos sugeridos», el diff destacado, una línea que aclara que aceptar no cambia el código y, en la vista previa, el mismo antes y después en lugar del bloque crudo.

## ATAL-75

- **Jira por OAuth y por token de API (elegido por Lucas; se aparta de la historia, que decía solo `JIRA_*`).** `sprint-map` pide el token OAuth al gateway (`/internal/jira/credentials`) y usa el token de API solo si responde `JIRA_NOT_CONNECTED`. El gateway no informa los permisos: se asumen los de lectura y, si falta uno, responde Atlassian. Tampoco puede forzar una renovación: ante un 401 se vuelve a pedir y, si es el mismo token, se pide reconectar.
- **Fallos del token de API.** Jira a veces trata un token inválido como anónimo y responde «no existe»: esos errores avisan además que revise el token.
- **Ante ambigüedades vale el diseño enlazado (pedido de Lucas).**
- **Camino crítico (elegido por Lucas: como el diseño).** Se elige por trabajo pendiente y se le anteponen las historias terminadas que lo bloqueaban; el total las incluye. Una cadena de una sola historia no es un camino. En empate, las claves menores.
- **Cuello de botella:** más de N dependientes sin terminar, directos o indirectos; N = 2 por defecto (elegido por Lucas), en `bottleneckThreshold`. Para una persona no cuentan sus propias historias. Con 2 dependientes, el ejemplo del diseño no se avisa.
- **Estados con el nombre de Jira (pedido de Lucas).** `phase` agrega solo el color; «en revisión» se reconoce por el nombre, porque Jira no tiene esa categoría.
- **Nodos:** sin épicas ni subtareas. Un nodo externo de otro proyecto de Jira queda sin título.
- **Puntos:** se mide por cantidad si ninguna historia del sprint tiene puntos; si no, una sin estimar pesa 0.
- **Días hábiles:** lunes a viernes, contando hoy, hora local, sin feriados.
- **`refresh=true` va en la query.** `SPRINT_MAP_PORT` tiene valor por defecto para que una instalación anterior arranque al actualizarse.
- **El estado viaja en el vínculo (revisión del PR).** `TaskLink.status` (opcional) sale de `issuelinks`, así un bloqueo de otro proyecto ya terminado no frena. Si aun así no se conoce, cuenta como pendiente, se avisa con `BLOCKER_STATUS_UNKNOWN` y no se recomienda terminarlo.
- **Claves que no se pueden leer (revisión del PR).** La búsqueda rechazada se parte en mitades hasta aislarlas y el mapa avisa con `ISSUES_NOT_READABLE`.

## ATAL-76

- **Ante ambigüedades vale el diseño enlazado (pedido de Lucas).** Los colores salen de los tokens del proyecto, con la misma escala del diseño: terminada `accent-100`, en curso `secondary-100`, en revisión `primary-200`, pendiente `background-50`, bloqueada con borde de tinta. El estado va además en texto con el nombre de Jira; en un nodo bloqueado el texto dice «Bloqueada» (el estado de Jira está en el detalle y en el `title`).
- **El umbral de «lectura vieja» es `staleAfterMinutes` (elegido por Lucas).** Campo nuevo de `SprintMapSettings` (1 a 1440, por defecto 5). Lo usa solo la web: pide el mapa y, si `readAt` es más viejo, lo repite con `refresh=true`. Se muestra la primera lectura mientras tanto; si la relectura falla se avisa y se conserva. Sin campo, el servicio sigue funcionando.
- **Formulario de configuración (elegido por Lucas).** Sin `SettingsComponent` la pantalla de configuración mostraba los ajustes como JSON de solo lectura, así que ni `staleAfterMinutes` ni `bottleneckThreshold` se podían cambiar desde la web. La herramienta registra un formulario con los dos números; un valor inválido se entrega tal cual y el servicio lo rechaza junto al campo.
- **Una sola pantalla.** `repoTabs` tiene una entrada, así que `/repos/:id?tool=sprint_map` la abre sin pestañas. El selector Sprint actual / Listado llega con ATAL-99. El lugar de «Generar resumen con Claude» (ATAL-80) queda vacío.
- **Sprint.** Desplegable con «Sprint activo» y el resto de los sprints; con un único sprint activo no se repite. Cambiar de sprint cierra el detalle y lo resaltado.
- **Diagrama.** SVG para las flechas y un botón por nodo (180×80). Las flechas son en ángulo recto con esquinas redondeadas: salen y entran en horizontal y suben o bajan por carriles propios dentro del hueco entre columnas; las que comparten costado de un nodo se reparten en vertical. El camino crítico va en línea gruesa y «relacionada con» en punteada. Una arista que salte capas pasaría por detrás de los nodos intermedios: no hay caso así en los sprints de prueba y no se resolvió.
- **Carriles.** Agrupar por responsable, épica o estado pone una banda horizontal por valor, con tantas filas como necesite su capa más llena; sin valor van al final. Por estado, en el orden pendiente, en curso, en revisión, terminada.
- **Resaltado.** Un único foco: la cadena de la historia abierta (la historia, lo que la bloquea y lo que espera por ella, de forma transitiva) o la lista de una insignia. Elegir una insignia cierra el detalle, porque el panel desplaza la página y dos resaltados a la vez no se distinguirían. Una historia que el mapa no dibuja (por ejemplo, una externa abierta desde el detalle) no resalta nada.
- **Detalle.** Panel fijo a la derecha, bajo la barra de la plataforma: sigue su borde inferior mientras se ve y sube al borde de la ventana cuando sale por el scroll. Corre solo el contenido del mapa (margen que depende del ancho de la ventana), no el encabezado de la página. Se cierra con ✕, Escape o un click fuera; un click sobre otro nodo abre ese, y la barra del diagrama no lo cierra. Al cerrar con ✕ o Escape el foco vuelve al nodo. El Markdown de Jira no descarga imágenes y las casillas son de solo lectura (cambio en `MarkdownView`: las listas de tareas se dibujan con `Checkbox` y sin viñetas).
- **Botones fijos de la página del repositorio.** «Configuración del repositorio» y «Ver en GitHub» quedan tapados por el panel abierto; en el diseño se corren a su izquierda. No se tocó `RepoPage` porque la historia pide integrar solo por el registro de la web.
- **Desplegables.** Componente compartido `MenuSelect` con el estilo del desplegable de repositorios (pedido de Lucas), a la medida de sus opciones: listbox con flechas, Inicio, Fin, Enter y Escape (que cierra solo la lista). Reemplaza al `<select>` nativo en el mapa; el resto de la plataforma no cambia.
- **Barras de desplazamiento del mapa (pedido de Lucas).** Solo se ven mientras se mueve el mouse sobre el mapa (se ocultan a los 1,2 s o al salir). Se vuelven transparentes en lugar de quitarse (`scrollbar-faded`), para que no se corra el contenido al aparecer. La regla de barras invisibles de los diálogos no cambia.
- **«Qué hacer ahora» como lista de pasos (pedido de Lucas).** La recomendación se arma con `startKey`, `unblockKey` y `unblockCount` del servicio; su `text` queda de respaldo. El número va en cifras («destraba 2 historias»), no en letras.
- **Fluidez con 80 historias.** El diagrama no vuelve a dibujar los nodos al resaltar otra cadena (cada nodo recibe solo su énfasis) y las flechas se calculan una vez por mapa. La medición va en el PR.

## ATAL-99

- **El listado se resuelve en el servicio sobre una sola lectura del proyecto.** `GET /issues` pide a Jira todo el proyecto una vez (`scope: 'project'`, en la caché de core) y filtra, busca y pagina ahí. `text ~` de JQL no busca por clave y habría costado un pedido por cada filtro. Tope: `JIRA_MAX_PAGES` (2000 issues por defecto); al llegar se avisa.
- **Un parámetro por filtro,** en lugar del `filters=` que sugería la historia, con un valor cada uno. «Sin sprint» son los que no figuran en ninguno. Páginas de 25, en el orden de Jira.
- **Elegido por Lucas:** la vista Listado oculta el encabezado y las tarjetas del sprint; no incluye épicas ni subtareas; la búsqueda mira clave, título y descripción (sin mayúsculas ni tildes); la tabla muestra Key, Título, Estado, Responsable y Puntos.
- **Nodos externos (pedido por Lucas, cambia ATAL-75).** El mapa dibuja una historia de fuera del sprint solo si está sin terminar y bloquea a una sin terminar. Antes aparecía toda la que tuviera un bloqueo en cualquier sentido, y el backlog se mezclaba con el sprint. El camino crítico ya no incluye historias terminadas de fuera.
- **`minimatch` en el mismo PR (pedido por Lucas).** La actualización por GHSA-3924-r96c-gp9w la hizo otra sesión sobre esta rama.

## ATAL-80

- **Riesgos sin estados (elegido por Lucas).** `get_sprint_state` calcula camino crítico, ciclos y cuellos de botella como si ninguna historia hubiera empezado: el resumen trata del contenido del sprint, no de su avance. Se conservan los bloqueos externos que dibuja el mapa real; el texto no trae estados, avance ni acciones.
- **Claves desconocidas se rechazan (elegido por Lucas).** Si `risks` o `suggestions` citan una clave que no está en la última lectura de `get_sprint_state` (externas incluidas), `submit_sprint_summary` responde `UNKNOWN_ISSUE_KEYS` con cada caso y no guarda nada, para que Claude corrija y reenvíe.
- **El conjunto de historias sale de lo que leyó `get_sprint_state` (revisión del PR).** La herramienta lee Jira sin caché (`refresh: true`) y guarda su lectura en `sprintmap_state_reads`, que nadie más escribe: las historias del sprint (clave y título, sin externas) y las claves que nombra el texto. `submit_sprint_summary` toma de ahí el conjunto y las claves permitidas, así que recargar el mapa en la web entre las dos llamadas no cambia lo guardado, y abrir el mapa no reemplaza la llamada a `get_sprint_state`. Tabla en una migración nueva (003) por si alguien ya aplicó la 002.
- **Las claves de épica se aceptan (revisión del PR).** El texto las muestra y el prompt pide agrupar por épica, así que un riesgo o una sugerencia puede citarlas.
- **Avisos de lectura en el texto (revisión del PR).** `get_sprint_state` antepone, fuera de `<sprint_content>`, una frase por cada aviso de la lectura (Jira no respondió, claves ilegibles, sprint truncado, campo de puntos sin configurar). `BLOCKER_STATUS_UNKNOWN` se omite porque depende del estado.
- **Un resumen por envío.** Cada envío es una fila nueva en `sprintmap_summaries`; el último es el de mayor id. No se borran los anteriores.
- **Comparación con la instantánea.** Una fila guardada con otra forma (o JSON roto) se trata como si no hubiera resumen, en lugar de fallar (revisión del PR). `GET /summaries/latest` compara el conjunto guardado con la última instantánea (la que deja la web al leer el mapa); si no hay, lee el mapa y la guarda. Solo cuentan las claves que entran o salen; se agregó `changed` para que la web no tenga que deducirlo.
- **Neutralización local.** El texto de Jira se envuelve en `<sprint_content>` y se neutralizan las etiquetas con una función propia del servicio, porque las herramientas no pueden importar de `pr-reviewer`.
- **Acceso al repositorio compartido.** `openRepo` y el parámetro `repo` pasaron de `routes.ts` a `repo-access.ts` para usarlos también en las herramientas MCP y en `/summaries/latest`.
- **Sin dependencias nuevas.**

## ATAL-63

- **Archivos de prueba en caché por sha de blob (elegido por Lucas).** `getBlobContent` guarda el contenido por sha del blob, que no cambia: un archivo que no se tocó no se vuelve a pedir aunque la rama avance. Commits y árbol se guardan por sha del commit. Ramas, PRs y el repositorio se revalidan con ETag, así que un segundo escaneo sin cambios solo hace tres pedidos condicionales que responden 304.
- **Keys parecidas en una tabla aparte (elegido por Lucas).** `tracematrix_similar_refs` guarda la key encontrada y la que probablemente se quiso escribir, para los hallazgos de ATAL-64. Cuenta como parecida la key con la clave del proyecto y otro separador (`DEMO_4`), sin separador (`DEMO4`, solo si la clave es de letras) o con una letra de diferencia (`DMO-5`), siempre que la sugerida cumpla el patrón.
- **`_` como separador también en pruebas de Python (elegido por Lucas).** Vale en nombres de rama, en la rama origen de un PR y en los nombres `test_*` y `Test*` de Python. En mensajes, títulos y comentarios un `DEMO_4` no es una referencia: es una key parecida.
- **Las variables `JIRA_*` del servicio quedan para ATAL-64 (elegido por Lucas).** Este servicio todavía no lee Jira.
- **`GATEWAY_PORT` en el servicio.** Lo necesita para pedir al gateway el repositorio y su configuración, igual que el mapa del sprint.
- **Escaneo en segundo plano (elegido por Lucas).** `POST /scans` responde 202 con el escaneo en `running` y `GET /scans/:id` devuelve `running`, `done` con el resumen o `failed` con el error, así ningún escaneo choca con el corte de 30 s del gateway (`proxyTimeoutMs`). Las comprobaciones que no usan GitHub (repositorio, herramienta, Jira, token) siguen fallando en el mismo pedido; la rama base inexistente y los errores de GitHub terminan en `failed`. Los archivos de prueba se leen de a 5.
- **Un escaneo en curso por repositorio (elegido por Lucas).** Un segundo `POST` mientras corre devuelve el mismo `scanId` con 202. Un índice único parcial lo garantiza en la base.
- **Escaneos cortados por un reinicio.** Al arrancar, los que quedaron en `running` pasan a `failed` con `SCAN_INTERRUPTED`. Al cerrar, el servicio espera los escaneos en curso antes de cerrar la base (`preClose`).
- **Solo el último escaneo fallido por repositorio (elegido por Lucas).** Alcanza para ver qué pasó sin acumular filas; los terminados siguen siendo los últimos 3.
- **La migración `001_scans.sql` se modificó en el mismo PR (elegido por Lucas).** Todavía no estaba fusionada ni había bases que la tuvieran aplicada.
- **Un error inesperado se guarda con un mensaje genérico (`SCAN_FAILED`).** El detalle va al log, no a la respuesta.
- **Hasta 1000 archivos de prueba por escaneo.** Los demás salen como `TEST_FILES_TRUNCATED`. Los de más de 1 MB (según el árbol) y los de extensiones binarias no se piden y salen como `TEST_FILES_SKIPPED`.
- **La caché de commits, árbol y archivos no crece sin límite.** De commits y árbol se guarda solo el último sha pedido por repositorio; al guardar un árbol nuevo se borran los archivos que ya no están en él.
- **Rama base fuera de la lista.** Si la lista de ramas llegó recortada (más de 1000) y la base no está, se pide sola con `getBranch`.
- **Lectura de pruebas con strings y comentarios separados.** Se recorre el archivo una vez separando strings (también template literals con `${}`, regex y, en Python, prefijos y comillas triples) y comentarios, y se buscan las declaraciones sobre el texto completo, así valen las que ocupan varias líneas y la segunda llamada de `.each`. `.test(` después de un punto es un método, no una prueba. En Python, un string triple es docstring solo si abre una sentencia.
- **Decoradores de etiqueta por nombre.** Solo cuentan los decoradores cuyo último nombre es de etiqueta (`issue`, `tag`, `link`, `story`, `testcase`, `jira`, etc.); `@pytest.mark.parametrize` y otros llevan datos de la prueba y no se leen.
- **Topes con aviso.** Hasta 1000 ramas, commits y PRs (10 páginas de 100) y archivos de hasta 1 MB; si GitHub recorta el árbol o algo queda afuera, el resumen lo dice en `warnings` en lugar de fallar.
- **Commits y pruebas solo de la rama base.** `baseBranch`, o la rama principal configurada en el repositorio, o la de GitHub. Las ramas sin fusionar aportan su nombre y su PR, no sus commits.
- **Últimos 3 escaneos por repositorio.** Al guardar uno se borran los anteriores y sus referencias de forma explícita, sin depender de que la conexión active las claves foráneas.
- **En las pruebas solo nombres, comentarios y etiquetas.** Un ID que la prueba usa como dato (`{ clave: 'DEMO-99' }`) no cuenta.
- **`ignoreBranches` y `testGlobs` con globs de `node:path` (`matchesGlob`).** Sin dependencias nuevas.
- **Patrón de ID adaptado al texto.** Se le quitan las anclas `^` y `$` (respetando clases y escapes), se busca sin distinguir mayúsculas y el ID no puede estar pegado a otra letra o número (`HTTP-200` no es un ID).
- **La configuración de la herramienta vive en `@atalaya/contracts`** (`TraceMatrixSettings`), como la del mapa del sprint, para que la web la use después.
- **Puerto 3104.**
- **Cobertura del servicio.** Medida en 97 % de líneas y 83 % de ramas en la primera versión; los umbrales quedan en 95 y 80.

## ATAL-100

- **Sin insignia «El sprint cambió» junto al botón (pedido de Lucas).** La historia y el diseño la muestran; el aviso queda solo dentro del diálogo y el botón dice «Ver resumen» haya cambios o no.
- **Texto del botón sin resumen (pedido de Lucas).** «Generar resumen del sprint con Claude», en lugar de «Generar resumen con Claude».
- **Línea explicativa literal del diseño (pedido de Lucas).** Menciona «avance, panel de acciones», aunque el resumen de ATAL-80 no trata el avance.
- **Keys clicables (elegido por Lucas).** Las conocidas (historias del resumen, las que entraron o salieron y las citadas en riesgos y sugerencias) son botones dentro del texto del resumen y de cada detalle; las que un riesgo o sugerencia cita y su detalle no nombra van debajo. El código y los enlaces no se tocan. Lo hace un complemento propio de remark en `MarkdownView`, sin dependencias nuevas ni HTML.
- **Una key cierra el diálogo (elegido por Lucas)** y abre el panel de la historia.
- **Lista de cambios.** Key y título; los puntos solo de las que entraron, que salen del mapa. De las que salieron el servicio no guarda puntos ni su destino.
- **Si la consulta del resumen falla,** hay un aviso con «Reintentar» y el mapa sigue igual. Sin datos previos no se muestra el botón; si ya los había, se conserva (revisión del PR). Se consulta al leer el mapa y al cerrar el diálogo.
- **Abrir el resumen cierra el panel de la historia (revisión del PR).** Se cierra en el click del botón, no en el `mousedown`, porque al correrse la página el click se perdía.
- **`CopyText` pasó a `web/src/components/`,** porque una herramienta de la web no puede importar de otra.
- **Sin dependencias nuevas.**

## ATAL-78

- **El servicio arma el cambio, no la web.** `POST /changes` recibe la acción, lee Jira sin caché, arma el `ChangeSet` con su `before` y lo registra en el gateway (`originTool: sprint_map`). La web solo abre la vista previa de ATAL-49. Sin herramientas MCP nuevas.
- **Puntos por posición en la escala (elegido por Lucas).** `pointsScale` en la configuración del mapa (por defecto 1, 2, 3, 5, 8, 13, 21; hasta 9 valores): la tecla 4 pone el cuarto, la 0 quita la estimación y una tecla sin valor no hace nada.
- **Un ciclo avisa y deja seguir (elegido por Lucas).** Lo detecta el servicio sobre los bloqueos de todo el proyecto más los pendientes (`BLOCK_CYCLE`), así vale también en el Listado. Con «Continuar a la vista previa» se reenvía con `acceptCycle`.
- **Edición en el mapa y en el Listado (elegido por Lucas).** El panel edita en las dos vistas; atajos, arrastre, menú del nodo y «Nueva historia» son solo del mapa.
- **Crear en un sprint.** `create_issue` admite `sprintId`: el gateway crea y después mueve. Si mover falla, el cambio queda `partially_applied` con `CREATED_NOT_MOVED`. «Sprint siguiente» es el primer sprint futuro por fecha.
- **Nombres en la vista previa.** El responsable se muestra como `Nombre (id)`; si no se puede listar a las personas, solo el id.
- **Permiso `read:jira-user`.** Hace falta para listar responsables y se pide junto con los de escritura: quien conectó antes debe sumarlo en la app de Atlassian y reconectar.
- **Solo se editan historias del proyecto.** Las de otro proyecto admiten bloqueos, escritos desde la historia propia.
- **Pendientes sobre el mapa.** Se dibujan los de cualquier herramienta que toquen el sprint: flecha punteada para un vínculo, borde punteado para una historia y un nodo «Pendiente» para las que todavía no están. Quitar un bloqueo pendiente también se ve punteado.
- **Desplegable propio en los formularios de edición (pedido de Lucas).** Con buscador para elegir la otra historia; acepta una clave escrita entera. La configuración del repositorio sigue con el `<select>` del navegador.
- **Las flechas que saltan columnas rodean las historias (pedido de Lucas).** Antes pasaban por detrás y parecían duplicadas.
- **Atajos apagados** en campos, listas, menús, formularios, diálogos y con modificadores.
- **Sin dependencias nuevas.** El arrastre usa los eventos de puntero del navegador.
- **Una revisión sin hallazgos se puede publicar (pedido de Lucas, en el mismo PR aunque es del revisor).** Sale solo el resumen, como comentario y con la misma vista previa. Si hay hallazgos y ninguno está aceptado sigue sin publicarse (`NOTHING_TO_PUBLISH`).
- **Descripciones con formato que no se puede reescribir, solo en Jira (revisión del PR).** La descripción se convierte a Markdown y de vuelta; si el documento cambia (tablas con listas o colores, menciones, paneles, casillas…), el issue llega con `descriptionLocked`, el formulario no deja editarla y la vista previa lo marca como conflicto. Ante la duda se bloquea.
- **Las casillas de una descripción van a Jira como viñetas con `[ ]` (pedido de Lucas).** Antes se guardaban como «[contenido no soportado]». No se crean listas de tareas de Jira.

## ATAL-81

- **Librería del diagrama: ninguna** (rige desde ATAL-76). Las capas y el orden se calculan en `sprint-map` y la web dibuja con SVG y HTML propios.
- **Las mejoras fuera de alcance del mapa** quedan en `sprint-map/README.md`, junto a la herramienta.

## ATAL-64

- **Descartado es un PR cerrado sin fusionar o un issue eliminado de Jira (elegido por Lucas).** El PR no aparece en ninguna fila ni hallazgo, y tampoco su rama si no tiene otro PR abierto o fusionado. El issue que Jira no tiene no genera fila; si una prueba lo nombra, sale `test_unknown_issue`. Un issue que sigue existiendo cuenta como requerimiento aunque su estado sea «Cancelado» o «Won't Do».
- **Código sin requerimiento: PRs fusionados y abiertos (elegido por Lucas).** Un PR cuyos commits nombran un issue no es huérfano. De los PRs que quedarían como huérfanos, la matriz lee los commits (`RepoProvider.listPullCommits`, con caché por la punta del PR; hasta 100 PRs, los más nuevos, y 250 commits cada uno, con el aviso `PULL_COMMITS_TRUNCATED`): cubre los abiertos, los fusionados en otra rama, los de _rebase and merge_ y los que solo nombran una key inexistente. El issue que nombren cuenta el PR como referencia.
- **Se reescanea si el último escaneo tiene más de 15 minutos (elegido por Lucas)**, si cambió la configuración que afecta al escaneo (patrón de ID, clave del proyecto, `testGlobs`, rama base, `ignoreBranches`) o si se pide `refresh`, que además relee Jira.
- **La matriz se arma en segundo plano**, como el escaneo: `POST /matrices` responde 202 y `GET /matrices/:id` devuelve `running`, `done` o `failed`. Se comparte una en curso solo si el pedido es igual (alcance y configuración); un `refresh` no se suma a una sin él, y un escaneo en curso que no sirve se espera antes de lanzar otro.
- **Alcance por pedido.** Por defecto historias, tareas y bugs; `scope` admite `types` y `sprintId`. No es una preferencia guardada. Lo que nombra una subtarea cuenta también para su historia (revisión del PR). El código sin requerimiento se muestra con cualquier alcance y no entra en la cobertura.
- **Implementado es un commit en la rama base o un PR fusionado en ella.** Un PR fusionado en otra rama deja el issue «En curso». Una prueba sin ramas, commits ni PR no saca al issue de «Sin implementar».
- **Qué commits son de cada PR** sale del grafo de padres y del commit de fusión. Con _rebase and merge_ solo se reconoce el último: los anteriores sin ID figuran como sueltos.
- **Los PRs de ramas ignoradas no son código sin requerimiento (revisión del PR).** `ignoreBranches` los saca de esas filas y no se leen sus commits; si nombran un issue, cuentan.
- **Las keys inexistentes no se piden una por una.** El proyecto entero se lee una vez (también con un sprint como alcance) y lo que no está no existe; solo si la lectura llegó a `JIRA_MAX_PAGES` se piden por key. Un issue creado hace menos que el vencimiento de la caché puede figurar como inexistente hasta pedir `refresh`.
- **El escaneo guarda todos los PRs y commits de la base** (`tracematrix_pulls`, `tracematrix_commits`), no solo los que nombran un issue. Los escaneos anteriores se rehacen en la primera matriz.
- **Cobertura de cada corrida; detalle de las últimas 5.** `tracematrix_matrices` conserva la cobertura de todas para ver la evolución; filas y hallazgos, solo de las 5 más nuevas de cada repositorio (las anteriores responden 404 `MATRIX_NOT_FOUND`). Fallidas, la última de cada pedido igual (repositorio, alcance, configuración y `refresh`).
- **La conexión con Jira pasó a `core` (`createTaskAccess`, `readIssuesByKeys`).** Era del mapa del sprint y ahora la usan dos servicios; los nombres no llevan «Jira» porque las herramientas solo conocen `TaskProvider`.

## ATAL-65 — Pantalla de la matriz de trazabilidad

- **El contrato suma los datos del detalle con valor por defecto.** `TraceRowIssue` agrega `epic` (`{ key, summary } | null`), `points` y `assignee` (el nombre) y la matriz terminada, `previousPercent`; todos con `default(null)`, para que una matriz guardada antes de este cambio siga leyéndose. Si el título de la épica no se conoce, se muestra su key.
- **`previousPercent` es la cobertura de la matriz terminada anterior del mismo repositorio, alcance y configuración.** Sale de `tracematrix_matrices` (que conserva la cobertura de todas las corridas), así que no hay migración. Sin anterior, `null`.
- **La pantalla pide la matriz guardada al abrir** (`POST /matrices` sin `refresh`); **Escanear de nuevo** manda `refresh: true`. Los nombres de los sprints se resuelven en la web a partir de `sprintIds`.
- **La matriz se construye pero no se muestra en la web de producción (decidido por Lucas).** Dudó del valor de la herramienta («cubierto» solo significa que un nombre de prueba nombra la clave). La pantalla se termina y se fusiona, pero `web/src/tools/registry.ts` la oculta cuando no es desarrollo (`import.meta.env.DEV`): no se registra su pantalla ni su configuración, y la barra de herramientas, la configuración del repositorio y el aviso de herramientas caídas la omiten (`isHidden`). `npm run dev` la sigue mostrando. El servicio y el gateway no cambian. Para publicarla, se vacía `HIDDEN_IN_PRODUCTION`.
- **`GET /matrices/latest` lee lo guardado sin escanear.** Abrir la pantalla no dispara un escaneo: nace de un pedido explícito (**Escanear de nuevo** o **Escanear el repositorio**). Devuelve `null` si el repositorio nunca se escaneó.
- **Lo que el diseño trae y es de ATAL-66 no está en la pantalla** («Descartadas», «Resolver el hueco», «Vincular esa prueba» y sus pantallas); quedó comentado en ATAL-66. Tampoco están los fixes (`FIX-NN`): los cubre ATAL-101.
- **Nombres de tipo sin «tarea» ni «issue».** `task` se muestra «Trabajo técnico» y `subtask`, «Subelemento».
- **El encabezado muestra rama y archivos de prueba del escaneo** (de `GET /scans/:id`), no el proyecto ni los conteos de commits y PR del diseño: el servicio no los entrega. «N casos» cuenta las líneas donde aparece la clave en la prueba.
- **Ramas ignoradas en la configuración**, que el diseño no trae, porque la historia pide editar `ignoreBranches`.
- **`GET /matrices/latest` no compara la configuración (limitación conocida, ATAL-65).** Abre con la última matriz terminada del repositorio y alcance, aunque se haya cambiado después `baseBranch`, `ignoreBranches`, `testGlobs` o el proyecto de Jira; la pantalla no avisa de eso. Se deja así porque la matriz queda oculta en producción y la historia no lo pide. Si se publica, hay que devolver si el `request_key` guardado difiere del actual y mostrar «La configuración cambió desde este escaneo: escanea de nuevo».
- **Al cambiar de repositorio la pantalla empieza de cero.** `TraceMatrixTab` se monta con `key` por `owner/name` y `useTraceMatrix` reinicia su estado al empezar a cargar; un escaneo en curso del repositorio anterior no deja `scanning` ni datos.

## FIX-08 — Ajustes de la interfaz

- **«Claude conectado» se mide con un aviso periódico, no con un registro.** Claude Code arranca el proceso MCP de stdio al abrir la sesión, así que ese proceso avisa al gateway cada 30 s; el MCP por HTTP lo hace en cada pedido. La presencia vive en memoria del gateway y vence a los 90 s: tras reiniciar el gateway, los procesos abiertos vuelven a avisar enseguida. Con el MCP remoto, la pregunta puede aparecer entre pedidos. Si la consulta falla, la pregunta se muestra (mejor de más que dejar a alguien sin la salida).
- **La rama por defecto guardada manda sobre la de GitHub.** El chequeo de acceso solo la completa si está vacía; cambiarla es una elección de la web. La matriz de trazabilidad la usa como rama base si no tiene una propia.
- **El selector del mapa es una barra de pestañas propia, no `Tabs`.** Conserva la semántica de botones con `aria-pressed` y la vista que decide el estado de `SprintMapTab`; comparte solo los estilos (`tabStyles.ts`) con `Tabs`.
- **Sin botones «Actualizar» en el revisor ni en el listado del mapa (pedido de Lucas).** Refrescar la página vuelve a pedir los datos; el listado sigue releyendo Jira solo si la lectura está vencida o tras aplicar un cambio.
- **Los SVG del logo traen el bloque de metadatos C2PA** tal como llegaron.

## FIX-09: la actualización pasa a ser solo manual

- **Se quita la tarea «Actualizacion» y la cuenta `atalaya-update` (pedido de Lucas, elegido en el plan).** Atalaya no tendrá actualizaciones por ahora y la cuenta solo existía para la tarea: dejarla sería un privilegio sin uso (escribía el código). `npm run servicio:instalar` la quita de una instalación anterior, con sus permisos en el clon, la negación sobre el perfil y el derecho de tarea; si otra instalación todavía usa la cuenta, la deja y lo avisa. La tarea «Servicio» no cambia.
- **`npm run actualizar` actualiza en el mismo proceso, con el usuario.** Es lo que hacía `--local`; `actualizar:local`, `--local`, `agenda.ts`, el pedido por archivo (`operacion/control/pedido.json`) y la corrida diaria desaparecen. Se niega a correr como administrador y si ya hay una actualización en marcha.
- **La restauración de la base sigue a cargo del servicio cuando hay uno (ADR-004).** Sin servicio (primera instalación) se restaura en el mismo proceso. Se descartó restaurar siempre desde el usuario: dejaría a un servicio comprometido plantar un enlace en `data/` para que la restaure el usuario con todos sus permisos. Por la misma razón el ancla de `data/` se exige cuando hay servicio.
- **La recuperación de una actualización cortada también es manual.** Si se corta a medias, el servicio no arranca hasta que corras `npm run actualizar`, que primero deshace lo que quedó. Mensajes del servicio y del estado lo dicen. Un corte solo puede ocurrir en una actualización que lanzaste tú.
- **`--tarea` y `--hora` se aceptan y se ignoran.** La tarea vieja sigue registrada hasta reinstalar y llama a `actualizar.ts --tarea --hora …`; sin esto fallaría cada minuto. Se puede quitar cuando ninguna instalación tenga la tarea vieja.
- **Se quitan `UPDATE_TIME`, `updateTime` de `/api/system/instance`, el estado `overdue`, `lastCheck`, `stale` y `lastScheduledRun`** del contrato de `/api/system/version` y de la pantalla de versión. «Hay cambios por instalar» ahora dice que se instalan con `npm run actualizar`. Un `UPDATE_TIME` que quede en el `.env` se ignora. `UPDATE_REPO` se mantiene: la web sigue comparando con `main`. La web no pide actualizar (nunca lo hizo).
- **`agenda.json` queda huérfano** en las instalaciones existentes: nadie lo lee ni lo borra; se puede borrar a mano.
- **El rol `actualizacion` de `permisos.ts` se quita**: `servicio:comprobar` solo prueba la cuenta del servicio. `--rol` ya no existe.
