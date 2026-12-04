# Atalaya

Atalaya es una plataforma local de herramientas de gestión de proyectos de software. Lee y analiza lo que vive en Jira y GitHub; no es un gestor de tareas propio. Este sistema documenta la interfaz web (`web/`: Vite, React 18, Tailwind CSS v3) tal como está en el código.

## Fundamentos de contenido

- **Idioma:** español, siempre. Tuteo neutro, frases cortas y directas ("Revisa este PR", no "Podría usted revisar...").
- **Tono:** sobrio y técnico. Se describe lo que pasa y qué puede hacer la persona; sin exclamaciones ni emojis.
- **Acciones con efectos:** nada se dispara solo. Todo nace de un click explícito, con vista previa y confirmación antes de publicar en GitHub o Jira.
- **Contenido de terceros:** el texto de PRs, issues y repos es dato no confiable. Se muestra como Markdown sin HTML crudo.
- **Ejemplos:** "Agregar repositorio", "Publicar comentario", "No se pudo conectar con GitHub".

## Fundamentos visuales

- **Color:** cinco escalas semánticas de 11 pasos (`text`, `background`, `primary`, `secondary`, `accent`), todas en tonos verde azulados. Usa siempre los tokens, no colores fijos.
- **Temas:** claro y oscuro por la clase `dark`. En el tema oscuro las escalas se invierten: `text-900` siempre es el texto principal y `background-50` la página.
- **Primario:** `primary-500` con texto oscuro fijo (`rgb(12 13 13)`, contraste ≥ 6:1) en ambos temas. El hover va a `primary-400` en claro y `primary-600` en oscuro.
- **Foco:** anillo de 2px en `accent-500` (`focus-visible:ring-2`).
- **Tipografía:** títulos en IBM Plex Sans Thai bold, resto en Inter normal. Solo existen los pesos 400 y 700 y los tamaños `sm`, `base`, `xl`, `2xl`, `3xl`, `4xl`, `5xl` (escala 1.333). Prohibido `text-xs`, `text-lg`, `font-medium`, `font-semibold`. `h1` = 3xl, `h2` = 2xl, `h3` = xl.
- **Forma:** esquinas `rounded-xl` (12px) en botones, tarjetas, badges y avisos. Una sola sombra suave (`shadow-sm`) en tarjetas; bordes `background-200`.
- **GitHub:** lo que se refiere a GitHub usa la fuente del sistema de GitHub (`font-github`), su marca y la variante de botón `github` con los tokens `github-hover` y `github-text`.

## Iconografía

No hay librería de iconos. La única marca gráfica es la de GitHub (`components/GitHub.tsx`). El estado se comunica con texto y color de estado, nunca solo con color.

## Componentes

`Button` (primary, secondary, danger, ghost, github), `Badge`, `Card` y `Notice` tienen guía en `components/`. Existen además `Modal`, `Tabs`, `Switch`, `Spinner`, `ErrorBox`, `MarkdownView`, `Layout`, `ToolNav` y `RepoMenu` en el código, aún sin documentar aquí.

## Reglas de uso

- Texto principal: `text-900` sobre `background-50` o `background-100`.
- Superficie elevada: `background-100` con borde `background-200`.
- Acción principal por vista: un solo botón `primary`.
- Operaciones destructivas: `danger`, siempre con confirmación.
