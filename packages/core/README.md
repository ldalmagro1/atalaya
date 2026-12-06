# @atalaya/core

Librería compartida por el gateway y los servicios (no es un servicio). Contiene el acceso a GitHub (`src/github/`), el acceso a Jira (`src/jira/`), la base de datos y los errores comunes. Ninguna herramienta importa código de Jira: usan `TaskProvider` (`createTaskProvider`).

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

**Costo.** Se pide el historial de cada issue de cada sprint cerrado, sin caché entre llamadas hasta ATAL-48 (dentro de una llamada, el historial de un issue que reaparece en varios sprints se pide una sola vez): con 10 sprints de unos 30 issues son unos 300 pedidos.
