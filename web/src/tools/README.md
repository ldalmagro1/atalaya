# Herramientas de la web

Hay una sola app web para todas las herramientas de Atalaya. El código de cada herramienta vive
en su propia carpeta: `web/src/tools/<carpeta>/`, con el nombre de la carpeta de su servicio (por
ejemplo `web/src/tools/pr-reviewer/`, cuyo `toolId` es `pr_reviewer`).

## Sumar una herramienta

1. Exportar su módulo (`WebToolModule`, en `types.ts`) desde `web/src/tools/<carpeta>/index.ts`.
2. Agregarlo con una línea en `registry.ts`. El orden del registro es el de las pestañas.
3. Sumar la carpeta a la lista `webTools` de `eslint.config.js`.

No hace falta tocar `App.tsx` ni `Layout`:

| Campo               | Efecto                                                                                                                |
| ------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `toolId`            | El id del registro del gateway. No se repite.                                                                         |
| `routes`            | Se montan bajo `/tools/:toolId/`; lo que no coincida muestra la página 404.                                           |
| `repoTabs`          | Pantallas en `/repos/:id` al elegir la herramienta; con más de una, pestañas (`?tab=`, así que su `id` no se repite). |
| `navPath`           | Sin uso: la barra solo abre herramientas dentro de un repositorio.                                                    |
| `SettingsComponent` | Formulario de sus settings en `/repos/:id/settings` (ver abajo).                                                      |

## Configuración de una herramienta

`SettingsComponent` recibe `SettingsProps` (`types.ts`): el repo, sus `settings`, `onChange` y los
`errors` que devolvió el servicio al guardar (`path` con puntos), para mostrarlos junto a cada campo.
La pantalla pone el interruptor y el botón **Guardar**. Con el servicio caído deshabilita el
formulario (usa controles nativos para que eso valga) y los `settings` pueden llegar vacíos. Sin
componente, los muestra como JSON de solo lectura.

El contexto del repositorio no es un setting de ninguna herramienta: está en `repo.config.context`.

## Regla de aislamiento

- Fuera de estas carpetas, solo `registry.ts` puede importar de ellas (lo hace cumplir ESLint).

- Una herramienta **no importa** de la carpeta de otra (`tools/a/` no importa de `tools/b/`).
  ESLint lo hace cumplir con `no-restricted-imports`.
- Lo que comparten varias herramientas va en `web/src/components/` (componentes), `web/src/hooks/`,
  `web/src/api/` o `web/src/theme/`, no en la carpeta de una de ellas.
- Una herramienta habla solo con el gateway, por rutas relativas `/api/tools/<toolId>/...`, usando
  los tipos de `@atalaya/contracts`. Nunca llama a un puerto de servicio directamente.
- La carpeta de una herramienta se crea cuando empieza su épico, no antes.
