# Matriz de trazabilidad (`@atalaya/trace-matrix`)

Recorre el repositorio de GitHub y encuentra qué issues de Jira se mencionan en ramas, commits,
pull requests y pruebas. Por ahora guarda las referencias; el cruce con Jira, los huecos y la web
llegan en ATAL-64 y siguientes. Solo lee GitHub; nunca escribe en él ni en Jira. Escucha en
`127.0.0.1:3104` (`TRACE_MATRIX_PORT`) y su id de herramienta es `trace_matrix`.

## API

A través del gateway, en `/api/tools/trace_matrix/…`. Los schemas están en `@atalaya/contracts`
(`traceMatrix.ts`).

| Ruta          | Cuerpo                     | Respuesta                |
| ------------- | -------------------------- | ------------------------ |
| `POST /scans` | `{ repo: 'owner/nombre' }` | `TraceScanSummary` (201) |

El escaneo es síncrono. Exige que el repositorio esté dado de alta, con la herramienta habilitada
(`TOOL_DISABLED`), vinculado a un proyecto de Jira (`JIRA_NOT_LINKED`) y que haya `GITHUB_TOKEN`
(`GITHUB_NOT_CONFIGURED`). Si la rama base no existe, responde `BASE_BRANCH_NOT_FOUND`.

## Qué se recorre

- **Ramas:** el nombre de cada una, salvo las que cumplen `ignoreBranches`.
- **Commits:** el mensaje completo de los commits de la rama base (`baseBranch`, o la rama
  principal configurada en el repositorio, o la de GitHub).
- **Pull requests:** abiertas, cerradas y fusionadas; título, cuerpo y rama origen.
- **Pruebas:** los archivos de la rama base que cumplen `testGlobs`, leídos como texto (nunca se
  ejecutan). Solo cuentan los nombres de suites y casos (`describe`, `it`, `test`, `def test_*`,
  `class Test*`), los comentarios, los docstrings y las etiquetas (`@issue`, `tags:`). Lo demás
  (datos, fixtures) queda afuera.

Un ID es lo que cumple el `idPattern` del proyecto vinculado, sin distinguir mayúsculas y sin estar
pegado a otra letra o número (`HTTP-200` no es un ID de `DEMO`). En ramas y nombres de pruebas de
Python, `_` vale como separador (`demo_27-login`, `test_demo_27_paga`).

Las keys que no cumplen el patrón pero se parecen a la clave del proyecto (otro separador, sin
separador o una letra de diferencia: `DEMO_4`, `DEMO4`, `DMO-5`) se guardan aparte, con la key que
probablemente se quiso escribir.

## Configuración por repositorio

| Campo            | Por defecto                                                                   | Qué es                                   |
| ---------------- | ----------------------------------------------------------------------------- | ---------------------------------------- |
| `testGlobs`      | `**/*.{test,spec}.{ts,tsx,js}`, `**/test_*.py`, `**/*_test.py`, `**/tests/**` | Archivos que se leen como pruebas        |
| `baseBranch`     | `null`                                                                        | Rama cuyos commits y pruebas se recorren |
| `ignoreBranches` | `[]`                                                                          | Ramas que no se recorren (admite globs)  |

## Límites y caché

Todo pasa por `RepoProvider` y su caché (`core_gh_cache`). Ramas y PRs se revalidan con ETag (un
304 no consume el límite de uso); commits, árbol y archivos se guardan por sha y no se vuelven a
pedir si no cambiaron. Se leen hasta 1000 ramas, commits y PRs, y archivos de hasta 1 MB; si algo
queda afuera, el resumen lo dice en `warnings`.

## Datos

Se guardan los últimos 3 escaneos de cada repositorio en `tracematrix_scans`, con sus referencias
en `tracematrix_refs` y las keys parecidas en `tracematrix_similar_refs`.
