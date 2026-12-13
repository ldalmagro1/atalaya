# Mapa del sprint (`@atalaya/sprint-map`)

Calcula el estado de un sprint de Jira: grafo de bloqueos por capas, camino crítico, cadenas,
riesgos, panel de acciones, avance y detalle de cada historia. Guarda además el resumen del
contenido del sprint que escribe Claude vía MCP. No escribe en Jira: propone cambios al gateway,
que los aplica desde su vista previa. Escucha en `127.0.0.1:3106` (`SPRINT_MAP_PORT`) y su id de herramienta es `sprint_map`.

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

El listado (`GET /issues`) trae las historias, tareas y bugs de todo el proyecto, en el orden de
Jira y de a 25 (`page`). Se filtra con `status` (nombre del estado), `assignee` (id), `epic`
(clave), `sprint` (id o `none`), `unestimated`, `unassigned`, `blocked` (`true`) y `q`, que busca
en la clave, el título y la descripción sin distinguir mayúsculas ni tildes. Todos se combinan.
El proyecto se lee una vez y queda en la caché: filtrar y paginar no vuelve a pedirlo a Jira.
`options` trae los valores posibles de cada filtro.

## Editar desde el mapa

Las tres últimas rutas exigen la escritura habilitada en el repositorio (`WRITE_DISABLED`); sin
ella el mapa es de solo lectura. `POST /changes` recibe una `SprintMapChangeRequest` (crear, editar,
agregar o quitar un bloqueo, mover) y registra un cambio pendiente: nada llega a Jira hasta
confirmarlo en la vista previa. Si el bloqueo formaría un ciclo responde `BLOCK_CYCLE`, y con
`acceptCycle` lo registra igual. No hay herramientas MCP que editen.

En la web, con una historia seleccionada en el mapa: `1` a `9` ponen el valor de esa posición de la
escala (`pointsScale`), `0` quita la estimación, `A` asigna y las flechas cambian de historia.

## Cómo se calcula

- **Nodos:** historias, tareas y bugs del sprint (sin épicas ni subtareas). De fuera del sprint
  solo se dibuja lo que frena: algo sin terminar que bloquea a una historia sin terminar. Aparece
  como nodo externo; si es de otro proyecto de Jira, sin título. Su estado sale
  del vínculo; si no se conoce, cuenta como pendiente (`warnings`: `BLOCKER_STATUS_UNKNOWN`).
- **Bloqueada:** sin terminar y con un bloqueo directo sin terminar.
- **Camino crítico:** la cadena con más trabajo pendiente, precedida por las historias terminadas
  que la bloqueaban; el total las incluye. Sin puntos, se mide por cantidad.
- **Cuello de botella:** una historia o persona de la que dependen más de N historias sin terminar,
  directa o indirectamente. N es `bottleneckThreshold` en la configuración de la herramienta del
  repositorio (por defecto 2).
- **Lectura vieja:** `staleAfterMinutes` (por defecto 5) lo usa la web, no el servicio: al abrir el
  mapa, si la instantánea que entrega tiene más de esos minutos, vuelve a pedirlo con `refresh=true`.
- **En revisión:** estado sin terminar cuyo nombre contiene «review» o «revisión».
- **Días hábiles:** de lunes a viernes, contando hoy, en la hora local; sin feriados.

La última instantánea de cada sprint queda en `sprintmap_snapshots`.

## Resumen del sprint con Claude (MCP)

El resumen describe el contenido del sprint (objetivos, épicas, dependencias y riesgos de
alcance), no su avance. Lo escribe Claude desde su sesión; el servicio no llama a ninguna IA.

| Nombre (en el gateway, con `sprint_map_`) | Tipo                      | Qué hace                                                                |
| ----------------------------------------- | ------------------------- | ----------------------------------------------------------------------- |
| `get_sprint_state`                        | herramienta, `read`       | Lee el sprint de Jira (sin caché) y lo entrega como texto               |
| `submit_sprint_summary`                   | herramienta, `draft`      | Valida y guarda el resumen (`SubmitSprintSummaryInput`)                 |
| `summarize_sprint`                        | prompt (`repo`, `sprint`) | Pide llamar a las dos herramientas en orden y fija qué va en el resumen |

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
