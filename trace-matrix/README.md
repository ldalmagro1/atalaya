# Matriz de trazabilidad (`@atalaya/trace-matrix`)

Recorre el repositorio de GitHub y encuentra qué issues de Jira se mencionan en ramas, commits,
pull requests y pruebas. Por ahora guarda las referencias; el cruce con Jira, los huecos y la web
llegan en ATAL-64 y siguientes. Solo lee GitHub; nunca escribe en él ni en Jira. Escucha en
`127.0.0.1:3104` (`TRACE_MATRIX_PORT`) y su id de herramienta es `trace_matrix`.

## API

A través del gateway, en `/api/tools/trace_matrix/…`. Los schemas están en `@atalaya/contracts`
(`traceMatrix.ts`).

| Ruta             | Cuerpo                     | Respuesta         |
| ---------------- | -------------------------- | ----------------- |
| `POST /scans`    | `{ repo: 'owner/nombre' }` | `TraceScan` (202) |
| `GET /scans/:id` | —                          | `TraceScan`       |

El escaneo corre en segundo plano: `POST /scans` responde enseguida con el escaneo en `running` y
`GET /scans/:id` devuelve `running`, `done` (con el resumen) o `failed` (con el código y el
mensaje del error). Si el repositorio ya tiene un escaneo en curso, `POST` devuelve ese en lugar de
empezar otro.

En el mismo pedido se comprueba que el repositorio esté dado de alta, con la herramienta
habilitada (`TOOL_DISABLED`), vinculado a un proyecto de Jira (`JIRA_NOT_LINKED`) y que haya
`GITHUB_TOKEN` (`GITHUB_NOT_CONFIGURED`). Lo demás termina en un escaneo `failed`: la rama base no
existe (`BASE_BRANCH_NOT_FOUND`), un error de GitHub, o un reinicio del servicio a mitad del
escaneo (`SCAN_INTERRUPTED`).

## Qué se recorre

- **Ramas:** el nombre de cada una, salvo las que cumplen `ignoreBranches`.
- **Commits:** el mensaje completo de los commits de la rama base (`baseBranch`, o la rama
  principal configurada en el repositorio, o la de GitHub).
- **Pull requests:** abiertas, cerradas y fusionadas; título, cuerpo y rama origen.
- **Pruebas:** los archivos de la rama base que cumplen `testGlobs`, leídos como texto (nunca se
  ejecutan). Solo cuentan los nombres de suites y casos (`describe`, `it`, `test`, también con
  `.each(…)(nombre)` y en varias líneas, `def test_*`, `class Test*`), los comentarios, los
  docstrings y las etiquetas (`tag:`/`tags:` y decoradores como `@pytest.mark.issue`,
  `@allure.link` o `@Tag`). Strings y comentarios se separan antes de buscar: un `//` o un `#`
  dentro de un string no es un comentario. Lo demás (datos, fixtures, `@pytest.mark.parametrize`)
  queda afuera.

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
pedir si no cambiaron. De commits y árbol se guarda solo el último sha, y de los archivos, los que
siguen en el último árbol, así la caché no crece con cada commit. Se leen hasta 1000 ramas, commits
y PRs, y hasta 1000 archivos de prueba de hasta 1 MB (los binarios no se piden); si algo queda
afuera, el resumen lo dice en `warnings`. Con más de 1000 ramas, la base se pide aparte si no está
en la lista.

## Datos

Se guardan los últimos 3 escaneos terminados de cada repositorio y el último fallido en
`tracematrix_scans`, con sus referencias en `tracematrix_refs` y las keys parecidas en
`tracematrix_similar_refs`.
