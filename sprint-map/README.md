# Mapa del sprint (`@atalaya/sprint-map`)

Calcula el estado de un sprint de Jira: grafo de bloqueos por capas, camino crítico, cadenas,
riesgos, panel de acciones, avance y detalle de cada historia. Solo lee; no usa IA ni escribe en
Jira. Escucha en `127.0.0.1:3106` (`SPRINT_MAP_PORT`) y su id de herramienta es `sprint_map`.

## API

A través del gateway, en `/api/tools/sprint_map/…`. Los schemas están en
`@atalaya/contracts` (`sprintMap.ts`).

| Ruta                                  | Respuesta                  |
| ------------------------------------- | -------------------------- |
| `GET /sprints?repo=owner/nombre`      | `SprintMapSprintsResponse` |
| `GET /maps?repo=owner/nombre&sprint=` | `SprintMap`                |
| `GET /issues/:key?repo=owner/nombre`  | `SprintMapIssueDetail`     |
| `GET /issues?repo=owner/nombre`       | `SprintMapIssueList`       |

`sprint` es `active` (por defecto) o el id de un sprint. Con `refresh=true` se ignora la caché.
`readAt` dice cuándo se leyó de Jira y `stale` que Jira no respondió y se entregó lo guardado.

El listado (`GET /issues`) trae las historias, tareas y bugs de todo el proyecto, en el orden de
Jira y de a 25 (`page`). Se filtra con `status` (nombre del estado), `assignee` (id), `epic`
(clave), `sprint` (id o `none`), `unestimated`, `unassigned`, `blocked` (`true`) y `q`, que busca
en la clave, el título y la descripción sin distinguir mayúsculas ni tildes. Todos se combinan.
El proyecto se lee una vez y queda en la caché: filtrar y paginar no vuelve a pedirlo a Jira.
`options` trae los valores posibles de cada filtro.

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
