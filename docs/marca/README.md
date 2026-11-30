# Manual de marca

`manual-de-marca.pdf` resume la identidad visual de la interfaz web (color, tipografía, componentes y tono). Sale de `docs/design-system/tokens.json`, que a su vez refleja `web/tailwind.config.js` y `web/src/styles/main.css`.

## Regenerarlo

Después de cambiar los tokens:

```powershell
node docs/marca/generar.mjs
```

Luego imprime el HTML a PDF con Edge (necesita red para cargar las fuentes de Google Fonts):

```powershell
& "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --headless --no-pdf-header-footer --virtual-time-budget=10000 --print-to-pdf="$PWD\docs\marca\manual-de-marca.pdf" "file:///$PWD/docs/marca/manual-de-marca.html"
```

El sistema de diseño completo (README, tokens y guías de componentes) está en `docs/design-system/`.
