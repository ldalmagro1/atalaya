# Registro de fixes

Cambios que se hacen fuera de una historia de Jira. Cada uno tiene su rama `fix-NN-descripcion`, commits `FIX-NN: mensaje` y su PR a `main`.

## FIX-01: estado de producción y orden de la configuración

**Fecha:** 2026-12-02 · **Rama:** `fix-01-configuracion-y-status-checks`

### Síntoma

Tras fusionar los PR #33 y #32, la instalación permanente seguía en la versión anterior y no había forma de verlo desde la web.

### Causa

- El equipo estaba suspendido a las 4:00. La tarea no lo despierta: se pone al día cuando vuelve.
- Al volver, con el ahorro de energía activo, Windows demora las tareas que no corren con el usuario con sesión iniciada ([documentación de `ITaskSettings`](https://learn.microsoft.com/en-us/windows/win32/api/taskschd/nn-taskschd-itasksettings)), como las de Atalaya.

### Qué se decidió sobre el ahorro de energía

No se cambia nada. Al encender el equipo se lo deja unos minutos sin ahorro de energía para que la actualización corra.

### Cambios

- **Configuración dividida en secciones:** «Conexiones» (Claude Code) y «Status Checks» (estado de la plataforma y versión instalada), con opciones más chicas y el mismo estilo de botón.
- **Una pantalla por opción,** con flecha para volver a Configuración. Los dos chequeos tienen además un botón para repetirlos.
- **Estado de la plataforma detallado:** gateway, cada herramienta, base y repositorios, GitHub, Jira y Claude (MCP).
- **Versión instalada (nuevo):** compara lo instalado con `main` y muestra los commits pendientes, la última revisión del actualizador, la última corrida diaria y el último resultado. Usa `GET /api/system/version`, de solo lectura.
- **Guía de Claude:** el código dentro del texto toma el tamaño del texto, y los títulos son más chicos. El comando se ve completo, sin barra de desplazamiento, con **Copiar** a su derecha.
- **Convenciones del CI:** acepta ramas, títulos y commits de fixes.

### Verificación

Pantallas revisadas en local por Lucas. Tests nuevos para los dos chequeos, la configuración y `GET /api/system/version`; formato, typecheck, lint, tests y build en verde.

## FIX-02: recuperar una actualización cortada cuando git quedó dañado

**Fecha:** 2026-12-06 · **Rama:** `fix-02-recuperar-actualizacion-con-git-corrupto`

### Síntoma

El gateway y el revisor de PRs no estaban levantados en la instalación permanente. El servicio decía «Hay una actualización sin terminar: se espera a que la recupere la actualización», y el actualizador fallaba en cada reintento (cada 10 minutos) con `error: bad signature 0x00000000 / fatal: index file corrupt`. Sin intervención, quedaba así para siempre.

### Causa

Una actualización cortada a las 02:30 (el equipo se apagó o suspendió a mitad de escritura) dejó llenos de ceros dos archivos de git del clon de producción: el índice (`.git/index`) y la referencia de la rama (`.git/refs/heads/main`). La recuperación vuelve atrás con `git reset --keep`, que necesita las dos cosas sanas, así que no podía terminar nunca. Además, el árbol de trabajo había quedado con archivos de la versión nueva a medio escribir.

### Cambios

- **`scripts/produccion/reparar-git.ts` (nuevo):** `volverAtras` intenta `reset --keep` como antes. Si falla, comprueba si el índice o la referencia de la rama están dañados. Si lo están, aparta los archivos dañados en la raíz de `.git` (`index.danado`, `refs-heads-<rama>.danado`), reescribe la rama en el commit anterior y deja el clon en ese commit con `reset --hard` y `clean -fd` (sin `-x`: `.env` y `data/` no se tocan). Si el fallo no es de daño (por ejemplo, cambios locales que se pisarían), lo relanza sin tocar nada.
- **`scripts/produccion/sistema.ts`:** `volver` usa `volverAtras` y registra lo que repara en el log de la actualización.
- El nombre de la rama se lee del archivo `HEAD`, porque `git symbolic-ref` también falla cuando la referencia está rota.
- **Aviso cuando la recuperación no avanza:** el actualizador cuenta en `estado.json` los fallos seguidos de la recuperación (`recuperacionFallida`) y los borra al lograrla. Con 3 seguidos (unos 30 minutos), el servicio publica `bloqueo` en su informe y deja una línea `ATENCIÓN: la plataforma sigue detenida…` en su log, una sola vez. `npm run servicio:estado` muestra `BLOQUEADO: …` con el motivo y la ruta del log de la actualización. No se usa la web: en ese caso el gateway está caído.

### Decisión

El aviso de bloqueo no va al Registro de eventos de Windows: el servicio corre con una cuenta sin privilegios (ATAL-31) que no puede escribir en él sin registrar antes una fuente con permisos de administrador. Tampoco se arranca la plataforma con el árbol a medias: un gateway con archivos de dos versiones mezcladas es peor que uno caído.


Reparar usa `reset --hard` y `clean` porque, con el índice ilegible, no se puede distinguir lo que escribió la actualización de otra cosa. Es seguro porque la actualización no arranca si el clon tiene cambios locales (`hayCambiosLocales`). Si el commit anterior no está en el clon, no se inventa nada: se informa y la recuperación sigue fallando a la vista.

### Verificación

Tests con un repositorio git real en una carpeta temporal: índice dañado, referencia dañada, las dos a la vez, fallo que no es daño y commit ausente. Tests del conteo de fallos de recuperación (se acumulan y se borran al lograrla), del umbral de bloqueo y de que el servicio lo informa y lo avisa una sola vez. La instalación permanente se reparó a mano con el mismo procedimiento antes de este fix, y la recuperación terminó sola.

## FIX-03: hallazgos de la revisión del PR de ATAL-49

**Fecha:** 2026-12-06 · **Rama:** `fix-03-hallazgos-de-la-revision-de-atal-49`

### Síntoma

El PR #53 (servicio común de escritura en el backlog) se fusionó antes de la revisión. La revisión, hecha después, dejó 12 hallazgos sobre el código ya en `main`.

### Cambios

- **Deshacer vínculos y movimientos ya no pisa lo posterior.** Antes de quitar o volver a crear un vínculo, el motor lee el issue sin caché y comprueba que siga como lo dejó la operación. Antes de devolver issues a su sprint comprueba que sigan en el destino y que el sprint de origen siga abierto. Si no, la operación queda `undo_failed` con `CONFLICT` y se puede reintentar. El diálogo de deshacer ya no promete más de lo que hace y lista también las operaciones `undo_failed` (las que se reintentan), no los issues creados.
- **Un issue creado que no se pudo leer ya no se pierde.** `createIssue` lanza `IssueCreatedError` con la clave. El motor guarda la operación como `applied` con `createdKey` y el motivo en `message`, y sigue con las demás: reintentar no crea un duplicado.
- **Un vínculo creado al revés se borra.** `createLink` anota los vínculos previos y, si el nuevo quedó en sentido contrario, borra lo recién creado antes de informar el error.
- **Descripciones con contenido que Atalaya no soporta.** Si la descripción actual lleva el marcador `[contenido no soportado]` (menciones, paneles, medios…), la vista previa marca un conflicto y no se puede aplicar la edición: reescribirla dejaría el marcador como texto y se perdería el contenido real.
- **Tras un 409 `PREVIEW_MISMATCH` o `CONFLICT`,** el diálogo relee la vista previa y no deja confirmar hasta tener el hash nuevo.
- **El mensaje de «se modificó mientras se aplicaba»** avisa de que puede haber operaciones aplicadas en Jira y de que hay que revisarlo allí.
- **Estado `applying`, resultado por operación y `unconfirmed`.** La aplicación guarda cada resultado al terminar la operación; un corte del gateway se resuelve al arrancar y los fallos ambiguos (red, 5xx) quedan sin confirmar en vez de `failed`. Migración 005 con prueba de que conserva las filas. La web muestra "Aplicando" y "Sin confirmar".
- **Web:** el campo del responsable se muestra como «responsable» (la clave era `assigneeId`).
- **Tests:** el del criterio 4 compara la lista exacta de herramientas y prompts del manifiesto y del servidor MCP, en vez de un patrón de nombres.

### Decisión

Lo que no se corrige aquí queda escrito en `DECISIONES.md` (sección FIX-03): el chequeo de `Origin`, el barrido de `scrollbar-none` en `Modal`, y `ON DELETE CASCADE`.

### Verificación

Tests nuevos del cliente de escritura (clave creada, vínculo al revés con y sin borrado, vínculo previo), del motor (deshacer vínculos y movimientos, sprint cerrado, issue creado ilegible, descripción no soportada), del gateway (lista exacta de herramientas MCP) y de la web (etiqueta del responsable, diálogo de deshacer, reintento tras `PREVIEW_MISMATCH`).

## FIX-04: segunda revisión que parte de la anterior y sin botón de verificar en la página del repo

**Fecha:** 2026-12-06 · **Rama:** `fix-04-segunda-revision-incremental-y-quitar-verificar-acceso`

### Síntoma

- Al revisar de nuevo un PR, cada revisión arrancaba de cero: Claude no sabía qué se había revisado ni qué decidió el usuario, ni qué commits se sumaron después.
- La página del repo tenía abajo a la derecha el botón «Verificar acceso a GitHub», que ya existe en la configuración del repositorio.

### Cambios

- **Revisión incremental.** `get_pr_for_review` incluye, si el PR ya se revisó, `previous_review` (resumen, riesgo y hallazgos con su estado) y `changes_since_previous_review` (commits y diff anotado desde el commit revisado). Se entrega además el PR completo. Casos sin lista de cambios: sin commits nuevos, rebase o force-push, y comparación que falla (GitHub o permisos).
- **`RepoProvider.compareCommits`** (core): compara dos shas, pagina de a 100 y avisa si GitHub no entrega todo. Es de solo lectura.
- **`ReviewStore.latestForPull`:** la revisión más reciente no descartada del PR. El `head_sha` ya se guardaba: sin migración.
- **Prompt:** una regla nueva para usar la revisión anterior (no repetir lo descartado, comprobar lo pendiente contra los commits nuevos).
- **Web:** se quita «Verificar acceso a GitHub» de la página del repo; «Configuración del repositorio» y «Ver en GitHub» siguen fijos abajo a la derecha.

### Decisión

Ver `DECISIONES.md` (FIX-04).

### Verificación

Tests de `compareCommits` (paginado, truncado, sin archivos, sha inválido, 404) y de la segunda revisión en el flujo MCP (primera vez sin bloques, commits nuevos, sin commits nuevos, force-push, error de comparación, truncado, revisión descartada, título de hallazgo que intenta cerrar el bloque). Test de la página del repo sin el botón. Vista previa en local revisada por Lucas.

## FIX-05: los secretos de la cuenta del servicio se perdían al resetear su contraseña

**Fecha:** 2026-12-06 · **Rama:** `fix-05-secretos-del-servicio-con-dpapi-de-equipo`

### Síntoma

Tras migrar con `npm run secretos:servicio -- -Operacion migrar` (ATAL-94), el servicio siguió funcionando con los secretos que ya tenía en memoria. En el primer reinicio, el gateway y `pr-reviewer` caían con `INTERNAL_TOKEN: es obligatorio` y `npm run actualizar` hacía rollback («La versión nueva no responde bien: el gateway no responde»). `npm run secretos:servicio -- -Operacion list` devolvía «el almacén no tiene secretos».

### Causa

Los secretos de `atalaya-servicios` estaban en el Administrador de credenciales, que es de cada usuario y se cifra con una clave derivada de su contraseña. `instalar`, `comprobar` y la propia acción `secretos` reseteaban esa contraseña como administrador, y Windows no permite descifrar lo guardado antes de un reseteo hecho así: el almacén quedó vacío. Evidencia: `PasswordLastSet` de la cuenta coincidió con la última llamada y el log del gateway no tiene otro error.

### Cambios

- **Backend `machine`** (`packages/core/src/secrets/`): `secretos.json` con un valor por secreto cifrado con DPAPI de ámbito de equipo (`dpapi.ts`, `machine-store.ts`), en `%ProgramData%\Atalaya\<id>`. `SECRETS_BACKEND` acepta `env`, `os` y `machine`.
- **`tareas.ps1 secretos`:** ya no registra una tarea ni cambia la contraseña de la cuenta. Prepara la carpeta con permisos (administradores y SYSTEM escriben; `atalaya-servicios` solo lee), rechaza una carpeta preexistente con enlaces o de otro propietario y corre `secretos.ts --almacen equipo` como administrador.
- **`secretos.ts`:** `--almacen usuario|equipo`; `migrar` deja `SECRETS_BACKEND=os` o `machine` según el almacén. Se quitan `--valor-desde`, `--resultado`, `--sin-vaciar` y `vaciar-env`.
- **Guía, README, `.env.example`:** `machine` para la instalación permanente; `os` solo para tu usuario.

### Decisión

Ver `DECISIONES.md` (FIX-05).

### Para recuperar una instalación afectada

Poner `SECRETS_BACKEND=env` y los tres valores en el `.env` (los del almacén vaciado no se recuperan), y después `npm run secretos:servicio -- -Operacion migrar` con la versión corregida.

### Verificación

Tests del almacén de equipo (archivo cifrado, entropía, archivo dañado, respaldo del entorno con aviso sin valor, errores sin filtrar), de DPAPI con un ejecutor falso y con el real en Windows, de la selección del backend y de los comandos `secretos`. Corrida real de extremo a extremo (guardar, leer, listar, borrar, nada en claro en el archivo) y análisis de sintaxis de `tareas.ps1`. Sin probar en un equipo real: la carpeta con sus permisos y la lectura por la cuenta del servicio.

## FIX-06: `secretos:servicio` fallaba al calcular la carpeta de secretos

**Fecha:** 2026-12-06 · **Rama:** `fix-06-carpeta-de-secretos-sin-cortar-el-pipeline`

### Síntoma

Con FIX-05 instalado, `npm run secretos:servicio -- -Operacion migrar` (y `list`, `set`, `delete`) terminaba en PowerShell con «No se pudo calcular la carpeta de secretos.» antes de tocar nada.

### Causa

`tareas.ps1` leía la ruta con `& $node ... ruta-equipo | Select-Object -First 1`. `Select-Object -First 1` corta la tubería apenas llega la primera línea, y PowerShell 5.1 deja entonces `$LASTEXITCODE` en `-1` aunque `node` haya impreso la ruta bien. La condición `$LASTEXITCODE -ne 0` hacía fallar siempre.

### Cambios

- **`scripts/windows/tareas.ps1`:** se junta toda la salida del comando (`@(& $node ...)`), se comprueba el código de salida real y se toma la última línea como ruta.

### Verificación

Se cargó `Invoke-SecretosDelServicio` desde `tareas.ps1` en una sesión de PowerShell con un `ProgramData` temporal: `list` termina con código 0 y crea la carpeta con administradores y SYSTEM en control total y `atalaya-servicios` solo `(RX)`. Un `migrar` real con DPAPI de equipo guarda los tres valores, `list` los muestra y no queda ningún valor en claro en el disco. Sin probar con la cuenta `atalaya-servicios` en un equipo real.

## FIX-07: una agenda dañada trababa las actualizaciones

**Fecha:** 2026-12-07 · **Rama:** `ATAL-88-sumar-a-la-revision-el-issue-de-jira-vinculado` (a pedido de Lucas, junto con la historia)

### Síntoma

`npm run actualizar` terminaba con `SyntaxError: … is not valid JSON` y la actualización diaria dejaba de correr.

### Causa

`operacion/actualizador/agenda.json` quedó con sus 164 bytes en cero, escrito 79 segundos antes de un arranque del equipo: lo más probable es un apagado antes de que el contenido llegara al disco. `leerAgenda` solo toleraba que el archivo no existiera.

### Cambios

- **`agenda.ts`:** una agenda dañada cuenta como vacía y la tarea lo anota en el log de la actualización.
- **`coordinacion.ts` y `estado.ts`:** se fuerza la escritura a disco (`flush`) antes de renombrar.

### Verificación

Tests de la agenda llena de ceros, vacía, que no es un objeto y de un error de lectura que se propaga.

### Para recuperar una instalación afectada

La versión instalada no puede actualizarse sola: hay que borrar antes `agenda.json` como administrador.

## FIX-08: ajustes de la interfaz (barra, rama por defecto, pestañas y logo)

**Fecha:** 2026-12-15 · **Rama:** `fix-08-ajustes-frontend`

### Síntoma

Varios detalles de la interfaz, pedidos por Lucas mientras revisaba la web en local:

- Para volver al repositorio desde una herramienta había una flecha aparte, y el desplegable de repositorios de la barra no se distinguía de ir al repo.
- «¿Todavía no registraste el servidor? Conectar con Claude» aparecía aunque Claude ya estuviera conectado.
- La rama por defecto del repositorio solo se podía leer.
- El selector de contenido del mapa del sprint («Sprint actual / Listado») no se parecía al del revisor («Pull requests / Historial»).
- Los botones «Actualizar» del revisor y del listado del mapa sobraban: se refresca la página.
- Los logos eran los anteriores.

### Cambios

- **Barra:** el repositorio abierto es un botón dividido. El nombre lleva a la página del repo y la flecha abre la lista para alternar. Se quita la flecha «Volver al repositorio» de la página del repo.
- **Claude conectado:** el proceso MCP de stdio avisa al gateway cada 30 s (`POST /api/mcp/ping`) y el MCP por HTTP, en cada pedido. `GET /api/claude/status` dice si hubo un aviso en los últimos 90 s, y la pregunta solo aparece si no. Aplica al revisor y al resumen del mapa.
- **Rama por defecto:** desplegable con las ramas de origin (`GET /api/repos/:id/branches`). El chequeo de acceso a GitHub ya no pisa la rama elegida: solo la completa si está vacía.
- **Pestañas:** el selector del mapa usa el estilo de `Tabs`, en su propia fila, con «Mapa» y «Listado».
- **Botones «Actualizar»** quitados del revisor (Pull requests e Historial) y del Listado del mapa.
- **Logos:** `atalaya-icono.svg` y `atalaya-logo.svg` nuevos (barra, favicon y `docs/logo`); se borra el PNG del logo anterior. El favicon lleva `?v=2` para saltear la caché del navegador.

### Verificación

Revisado en local con un build de producción. Tests nuevos y ajustados de la barra, los modales, el selector de vista, la presencia de Claude, la lista de ramas y el chequeo de GitHub.

## FIX-09: actualizar solo a mano

**Fecha:** 2026-12-15 · **Rama:** `fix-09-actualizar-manual`

### Síntoma

Pedido de Lucas: Atalaya no va a tener actualizaciones por ahora y la instalación no debía actualizarse sola, ni al iniciar el equipo ni a la hora diaria. `npm run actualizar` tenía que pasar a ser un comando manual, y Atalaya tenía que seguir levantándose sola al encender.

### Causa

La tarea programada «Actualizacion» corría cada minuto con la cuenta `atalaya-update`: atendía los pedidos de `npm run actualizar` y, a la hora de `UPDATE_TIME` (o apenas el equipo volvía a estar disponible), actualizaba sola. `npm run actualizar` solo dejaba un pedido para esa tarea.

### Cambios

- **`npm run actualizar` actualiza en el mismo proceso,** con el usuario, sin tarea. `actualizar:local`, `--local`, la agenda y el pedido por archivo desaparecen.
- **`servicio:instalar` quita la tarea «Actualizacion» y la cuenta `atalaya-update`** de una instalación anterior. La tarea «Servicio» y la cuenta `atalaya-servicios` quedan igual: Atalaya sigue arrancando sola al encender el equipo. `servicio:tareas` avisa si queda una tarea vieja.
- **Sin cuenta de actualización:** el instalador ya no da permisos a `atalaya-update` ni la comprueba (`permisos.ts` solo prueba al servicio).
- **Web y gateway:** se quitan `UPDATE_TIME`, la hora en `/api/system/instance`, el estado `overdue` y los datos de la tarea (`lastCheck`, `stale`, `lastScheduledRun`). La pantalla de versión dice que los cambios se instalan con `npm run actualizar`.
- **Documentación:** README, guía de instalación (con el orden para quitar la tarea en una instalación existente), `.env.example`, `DECISIONES.md` y una nota en ADR-004.

### Verificación

Tests de actualizador, ajustes, coordinación, gateway (`system`, `config`) y pantalla de versión ajustados. El PowerShell se comprobó por sintaxis; no se corrió `servicio:instalar` ni se tocaron las tareas del equipo (necesita administrador y afecta producción): queda para Lucas, ver la guía.

## FIX-10: `servicio:instalar` fallaba al comprobar permisos

**Fecha:** 2026-12-15 · **Rama:** `fix-10-instalar-un-solo-rol`

### Síntoma

Al correr `npm run servicio:instalar` en la instalación existente tras el FIX-09, el instalador quitó las tareas y la cuenta `atalaya-update`, y después falló con «FALLA atalaya-servicios: sin resultado (la tarea no llegó a arrancar)» y «No se puede validar el argumento del parámetro 'Password'». Quedó sin registrar la tarea «Servicio» y Atalaya caída.

### Causa

En el FIX-09, `Test-Permisos` pasó a iterar un único par (cuenta, rol) escrito como `@(@($cuentaServicios, 'servicios'))`. Con un solo par, PowerShell aplana el arreglo y el bucle recibía dos cadenas sueltas: la cuenta con el rol vacío y después `servicios` como si fuera una cuenta, sin contraseña. Solo se había comprobado la sintaxis del script, que es válida, y no se había corrido `servicio:instalar` (necesita administrador).

### Cambios

- `tareas.ps1`: el par se escribe `@(,@($cuentaServicios, 'servicios'))`, que sí conserva el par.

### Verificación

Se comprobó en PowerShell que con la coma el bucle recibe `cuenta=atalaya-servicios` y `rol=servicios`, y que `permisos.ts` corre sin `--rol`. Queda que Lucas vuelva a correr `npm run servicio:instalar` como administrador: es la única forma de probar el instalador completo.
