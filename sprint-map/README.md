# Mapa del sprint (`@atalaya/sprint-map`)

Muestra las historias de un sprint de Jira como un diagrama de bloqueos, con lo necesario para
decidir qué destrabar, qué empezar y dónde hay riesgo. El servicio calcula el grafo por capas, el
camino crítico, los riesgos, el panel de acciones, el avance y el detalle de cada historia, y guarda
el resumen del contenido del sprint que escribe Claude vía MCP. No escribe en Jira: propone cambios
al gateway, que los aplica desde su vista previa. Escucha en `127.0.0.1:3106` (`SPRINT_MAP_PORT`) y
su id de herramienta es `sprint_map`.

Funciona completo sin IA: el resumen es opcional.

## Requisitos

En la configuración del repositorio:

- **Proyecto de Jira** vinculado, con conexión OAuth o token de API (ver [Conexión con Jira](#conexión-con-jira)).
- **Tablero** elegido: de él salen los sprints.
- **Vínculo de bloqueo**: el tipo que se lee «is blocked by» (por defecto `Blocks`). Sin esos
  vínculos el diagrama no tiene flechas.
- **Campo de puntos** (opcional): sin puntos, el avance y el camino crítico se miden en historias.
- **Escritura en Jira** (opcional): sin ella el mapa es de solo lectura.

La herramienta viene habilitada y se apaga en la misma pantalla. Sus ajustes propios:

| Ajuste                | Por defecto            | Qué es                                                             |
| --------------------- | ---------------------- | ------------------------------------------------------------------ |
| `bottleneckThreshold` | 2                      | Con más dependientes sin terminar que este número, hay un cuello   |
| `staleAfterMinutes`   | 5                      | Minutos tras los cuales la web vuelve a leer Jira al abrir el mapa |
| `pointsScale`         | 1, 2, 3, 5, 8, 13 y 21 | Puntos que ponen las teclas `1` a `9` (hasta 9 valores)            |

Los tres se editan en la configuración del repositorio.

## Vistas

Un selector alterna entre las dos.

### Sprint actual

El sprint activo del tablero, o el que se elija en el desplegable.

- **Encabezado:** historias y puntos terminados, fechas, días hábiles que quedan, barra de avance y
  el botón del resumen con Claude.
- **Diagrama:** una columna por capa, de izquierda a derecha. El fondo de cada nodo es el estado, el
  borde marca las bloqueadas, la línea gruesa es el camino crítico y la punteada «relacionada con».
  Se puede agrupar en carriles (responsable, épica o estado), acercar, alejar y ajustar al ancho. Al
  abrir una historia se resalta su cadena: lo que la bloquea y lo que espera por ella.
- **Qué hacer ahora:** las listas del panel de acciones (al elegir una, se resaltan) y la
  recomendación.
- **Riesgos:** camino crítico, cuellos de botella, bloqueadas por historias sin iniciar y ciclos.

### Listado

Las historias, tareas y bugs de todo el proyecto (sin épicas ni subtareas), en el orden de Jira y de
a 25, con clave, título, estado, responsable y puntos. Se filtra por estado, responsable, épica,
sprint, sin estimar, sin responsable y bloqueadas, y se busca en la clave, el título y la
descripción. No depende del sprint elegido.

## Detalle de la historia

Al elegir una historia, en cualquiera de las dos vistas, se abre un panel con su tipo, estado,
puntos, responsable, épica, sprint, etiquetas, fechas, lo que la bloquea y lo que bloquea, y la
descripción (Markdown, sin HTML; las imágenes quedan como enlaces). Dice de cuándo es la lectura y
enlaza a Jira. Se cierra con ✕, `Escape` o un click fuera.

## Editar desde el mapa

Con la escritura habilitada, toda edición registra un **cambio pendiente**: se abre la vista previa y
nada llega a Jira hasta confirmarlo. Cerrarla sin aplicar lo deja pendiente, y el mapa lo dibuja
punteado.

| Acción                                                   | Dónde                                                                                  |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Editar título, puntos, responsable, estado y descripción | Panel de la historia (**Editar**)                                                      |
| Agregar o quitar un bloqueo                              | Panel; en el mapa, menú `⋯`, arrastrando desde el punto del nodo o eligiendo la flecha |
| Mover al sprint siguiente o al backlog                   | Panel o menú `⋯`                                                                       |
| Crear una historia                                       | **Nueva historia**, en el mapa                                                         |

Si un bloqueo formaría un ciclo, avisa y deja seguir. Las historias de otro proyecto de Jira solo
admiten bloqueos. Una descripción cuyo formato no se puede reescribir sin perderlo se edita solo en
Jira.

### Atajos de teclado

Con una historia seleccionada en el mapa (no en el Listado):

| Tecla     | Qué hace                                                      |
| --------- | ------------------------------------------------------------- |
| `1` a `9` | Propone el valor de esa posición de la escala (`pointsScale`) |
| `0`       | Propone quitar la estimación                                  |
| `A`       | Abre el formulario para asignar                               |
| Flechas   | Pasan a la historia vecina                                    |

No actúan en campos, listas, menús o diálogos, ni con `Ctrl`, `Alt` o `Meta`.

## Cómo se calcula

- **Nodos:** historias, tareas y bugs del sprint (sin épicas ni subtareas). De fuera del sprint
  solo se dibuja lo que frena: algo sin terminar que bloquea a una historia sin terminar. Aparece
  como nodo externo; si es de otro proyecto de Jira, sin título. Su estado sale
  del vínculo; si no se conoce, cuenta como pendiente (`warnings`: `BLOCKER_STATUS_UNKNOWN`).
- **Capas:** la primera tiene las historias sin bloqueos; cada una de las demás queda una capa
  después de la más profunda que la bloquea. Las de un ciclo comparten capa. Dentro de la capa se
  ordenan para cruzar menos flechas.
- **Bloqueada:** sin terminar y con un bloqueo directo sin terminar.
- **Camino crítico:** la cadena con más trabajo pendiente, precedida por las historias terminadas
  que la bloqueaban; el total las incluye. Sin puntos, se mide por cantidad. Una historia sola no es
  un camino; en empate ganan las claves menores.
- **Cuello de botella:** una historia o persona de la que dependen más de N historias sin terminar,
  directa o indirectamente. N es `bottleneckThreshold`. Para una persona no cuentan sus propias
  historias.
- **Otros riesgos:** historias bloqueadas por una que no se empezó y ciclos de bloqueo con alguna
  historia sin terminar.
- **Panel de acciones:** historias sin terminar del sprint que están **bloqueadas**, **listas para
  empezar** (pendientes y sin bloqueos), **sin estimar** (solo si el sprint usa puntos) y **sin
  responsable**.
- **Recomendación:** _empezar_ la historia lista que esté en el camino crítico y, en empate, la que
  más historias destraba, la de más puntos y la de clave menor. _Terminar_ la historia del camino
  crítico, no bloqueada y de estado conocido, por la que esperan más historias de ese camino.
- **Lectura vieja:** `staleAfterMinutes` lo usa la web, no el servicio: al abrir el mapa, si la
  instantánea que entrega tiene más de esos minutos, vuelve a pedirlo con `refresh=true`.
- **En revisión:** estado sin terminar cuyo nombre contiene «review» o «revisión».
- **Días hábiles:** de lunes a viernes, contando hoy, en la hora local; sin feriados.

## API

A través del gateway, en `/api/tools/sprint_map/…`. Los schemas están en
`@atalaya/contracts` (`sprintMap.ts`).

| Ruta                                  | Respuesta                  |
| ------------------------------------- | -------------------------- |
| `GET /sprints?repo=owner/nombre`      | `SprintMapSprintsResponse` |
| `GET /maps?repo=owner/nombre&sprint=` | `SprintMap`                |
| `GET /issues/:key?repo=owner/nombre`  | `SprintMapIssueDetail`     |
| `GET /issues?repo=owner/nombre`       | `SprintMapIssueList`       |
| `GET /summaries/latest?repo=&sprint=` | `SprintSummaryLatest`      |
| `GET /edit-options?repo=`             | `SprintMapEditOptions`     |
| `GET /issues/:key/transitions?repo=`  | `SprintMapTransitions`     |
| `POST /changes?repo=`                 | `BacklogChangeCreated`     |

`sprint` es `active` (por defecto) o el id de un sprint. Con `refresh=true` se ignora la caché.
`readAt` dice cuándo se leyó de Jira y `stale` que Jira no respondió y se entregó lo guardado.

El listado (`GET /issues`) se filtra con `status` (nombre del estado), `assignee` (id), `epic`
(clave), `sprint` (id o `none`), `unestimated`, `unassigned`, `blocked` (`true`) y `q`, que busca
sin distinguir mayúsculas ni tildes. Todos se combinan y `page` pagina de a 25. El proyecto se lee
una vez y queda en la caché: filtrar y paginar no vuelve a pedirlo a Jira. `options` trae los
valores posibles de cada filtro.

Las tres últimas rutas exigen la escritura habilitada en el repositorio (`WRITE_DISABLED`).
`POST /changes` recibe una `SprintMapChangeRequest` (crear, editar, agregar o quitar un bloqueo,
mover) y registra el cambio pendiente. Si el bloqueo formaría un ciclo responde `BLOCK_CYCLE`, y con
`acceptCycle` lo registra igual.

## Resumen del sprint con Claude (MCP)

El resumen describe el contenido del sprint (objetivos, épicas, dependencias y riesgos de
alcance), no su avance. Lo escribe Claude desde su sesión; el servicio no llama a ninguna IA.

| Nombre (en el gateway, con `sprint_map_`) | Tipo                      | Qué hace                                                                |
| ----------------------------------------- | ------------------------- | ----------------------------------------------------------------------- |
| `get_sprint_state`                        | herramienta, `read`       | Lee el sprint de Jira (sin caché) y lo entrega como texto               |
| `submit_sprint_summary`                   | herramienta, `draft`      | Valida y guarda el resumen (`SubmitSprintSummaryInput`)                 |
| `summarize_sprint`                        | prompt (`repo`, `sprint`) | Pide llamar a las dos herramientas en orden y fija qué va en el resumen |

Ninguna herramienta MCP edita Jira.

- `get_sprint_state` no incluye estados, avance ni acciones. Los riesgos por dependencias se
  calculan como si ninguna historia hubiera empezado. Lo que viene de Jira va dentro de
  `<sprint_content>` y se declara dato no confiable; antes van los avisos de lectura (Jira no
  respondió, historias que no se pudieron leer, sprint truncado, campo de puntos sin configurar).
  Guarda en `sprintmap_state_reads` lo que leyó: las historias y las claves que nombra (historias,
  bloqueos de fuera y épicas). Solo esta herramienta escribe esa tabla.
- `submit_sprint_summary` exige haber llamado antes a `get_sprint_state` para ese sprint
  (`SPRINT_STATE_NOT_READ`; abrir el mapa en la web no cuenta) y rechaza claves de `risks` o
  `suggestions` que esa lectura no nombra (`UNKNOWN_ISSUE_KEYS`), sin guardar nada. Cada envío es
  un resumen nuevo en `sprintmap_summaries`, con las historias (clave y título) de esa lectura.
  Nada se publica en Jira.
- `GET /summaries/latest` devuelve el último resumen del sprint (`summary: null` si no hay) y
  compara su conjunto con la última instantánea: `added` y `removed` traen las historias que
  entraron o salieron, y `changed` es `true` si hay alguna. Cambios de estado, puntos o
  responsable no cuentan.
- En la web, el botón del encabezado del sprint abre el diálogo del resumen: cómo pedirlo si no
  hay, el último guardado y, si el sprint cambió, qué entró y qué salió. La web solo da el texto
  para pegar en Claude Code.

## Tablas

En la base compartida, con el prefijo `sprintmap_` y sin claves foráneas hacia tablas de otro
servicio. Las migraciones están en `db/migrations/`.

| Tabla                   | Qué guarda                                                                      |
| ----------------------- | ------------------------------------------------------------------------------- |
| `sprintmap_snapshots`   | La última instantánea del mapa de cada sprint                                   |
| `sprintmap_summaries`   | Los resúmenes escritos por Claude; el último de cada sprint es el de mayor `id` |
| `sprintmap_state_reads` | Lo último que `get_sprint_state` leyó de cada sprint                            |

Además usa la caché de Jira de `@atalaya/core` (tablas `core_`).

## Conexión con Jira

El repositorio necesita proyecto y tablero de Jira en su configuración. Si hay una conexión OAuth,
se usa esa (el token se pide al gateway); solo si no hay ninguna se usa el token de API
(`JIRA_BASE_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN`). Una conexión OAuth caída no pasa al token.

| Código                      | Qué hacer                                                |
| --------------------------- | -------------------------------------------------------- |
| `JIRA_NOT_CONFIGURED`       | Conectar Jira por OAuth o definir el token de API        |
| `JIRA_AUTH`                 | Reconectar OAuth, o generar otro token de API            |
| `JIRA_SCOPE_MISSING`        | Volver a conectar la cuenta                              |
| `JIRA_NOT_LINKED`           | Vincular el proyecto en la configuración del repositorio |
| `JIRA_BOARD_NOT_CONFIGURED` | Elegir el tablero                                        |
| `JIRA_BOARD_NOT_FOUND`      | Elegir otro tablero; con token de API, revisar el token  |
| `SPRINT_NOT_FOUND`          | Elegir otro sprint                                       |
| `GATEWAY_UNAVAILABLE`       | Comprobar que Atalaya esté corriendo completo            |

## Fuera de alcance

Mejoras posibles que no están hechas: varios tableros en un mapa, vista por épicas entre sprints,
notificaciones, métricas (burndown, distribución de puntos), vista de planificación y exportación
del diagrama.
