# Button

Botón de acción con cinco variantes. Esquinas `rounded-xl`, padding `px-4 py-2`, texto `base`.

- **primary** (por defecto): `bg-primary-500`, texto oscuro fijo, bold. Una sola por vista.
- **secondary**: `bg-background-200`, texto `text-900`.
- **danger**: tinta sólida (`text-900` con texto `background-50`: negro en claro, blanco en oscuro); solo para acciones destructivas, tras confirmación.
- **ghost**: sin fondo, hover `background-200`.
- **github**: para acciones que se refieren a GitHub; sin borde ni relleno, `font-github`, `px-3 py-1`.

Deshabilitado: `opacity-50` y cursor `not-allowed`. Foco visible: anillo `accent-500` de 2px. `buttonClass(variant)` da las mismas clases a enlaces que se ven como botón.
