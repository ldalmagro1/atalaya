// Genera docs/marca/manual-de-marca.html desde docs/design-system/tokens.json.
// El PDF se obtiene imprimiendo ese HTML con Edge o Chrome headless (ver docs/marca/README.md).
import fs from 'node:fs';

const t = JSON.parse(
  fs.readFileSync(new URL('../design-system/tokens.json', import.meta.url), 'utf8'),
);
const L = (n) => t.color.tokens.find((x) => x.name === n).value.light;
const get = (n, th) => t.color.tokens.find((x) => x.name === n).value[th];
const scales = [
  ['text', 'Texto'],
  ['background', 'Fondo'],
  ['primary', 'Primario'],
  ['secondary', 'Secundario'],
  ['accent', 'Acento'],
];
const steps = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const lum = (h) => {
  const c = [1, 3, 5]
    .map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ink = (h) => (lum(h) > 0.4 ? '#0e1110' : '#f7f8f8');
const scaleRow = (s, th) =>
  `<div class="row">${steps
    .map((n) => {
      const h = get(`${s}-${n}`, th);
      return `<div class="sw" style="background:${h};color:${ink(h)}"><b>${n}</b><span>${h}</span></div>`;
    })
    .join('')}</div>`;
const themeBlock = (th) =>
  scales.map(([s, l]) => `<p class="lab">${l} · <code>${s}</code></p>${scaleRow(s, th)}`).join('');
// [nombre, fondo, texto, borde o anillo]
const estados = [
  ['Error · crítico', 'text-900', 'background-50', null],
  ['Advertencia · mayor', 'background-200', 'text-900', 'text-900'],
  ['Info · menor', 'secondary-100', 'secondary-900', 'secondary-300'],
  ['Éxito', 'accent-100', 'accent-900', 'accent-300'],
  ['Nit', 'background-100', 'text-800', 'background-300'],
  ['Neutral', 'background-200', 'text-800', null],
];
const types = t.type.groups.flatMap((g) => g.styles.map((s) => ({ ...s, fam: g.family })));
const foot = (n, dark = false) =>
  `<div class="foot"${dark ? ' style="color:#9aaca7"' : ''}><span>Atalaya · Manual de marca</span><span>${n}</span></div>`;

const css = `
@page{size:A4;margin:0}
*{box-sizing:border-box}
:root{--bg:${L('background-50')};--card:${L('background-100')};--line:${L('background-200')};--tx:${L('text-900')};--mute:${L('text-600')}}
body{margin:0;font:400 11pt/1.5 Inter,"Segoe UI",sans-serif;color:var(--tx);background:var(--bg);-webkit-print-color-adjust:exact;print-color-adjust:exact}
h1,h2,h3{font-family:"IBM Plex Sans Thai","Segoe UI",sans-serif;font-weight:700;margin:0}
.page{width:210mm;height:297mm;padding:18mm 16mm;page-break-after:always;position:relative;overflow:hidden}
.page:last-child{page-break-after:auto}
h2{font-size:26pt;margin-bottom:4mm}h3{font-size:15pt;margin:6mm 0 2mm}
p{margin:0 0 3mm}.lab{font-size:9pt;color:var(--mute);margin:3mm 0 1mm}code{font:9pt ui-monospace,Consolas,monospace}
.row{display:flex;gap:1mm}.sw{flex:1;height:14mm;border-radius:2mm;padding:1.5mm;font-size:6.5pt;line-height:1.2;display:flex;flex-direction:column;justify-content:space-between;border:.2mm solid #0001}
.foot{position:absolute;bottom:9mm;left:16mm;right:16mm;font-size:8pt;color:var(--mute);display:flex;justify-content:space-between}
.blk{position:absolute;border-radius:12px}
.cover h1{position:absolute;left:16mm;bottom:40mm;font-size:84pt;line-height:.95}
.cover .tag{position:absolute;left:16mm;bottom:28mm;width:110mm;color:var(--mute);font-size:12pt;margin:0}
.darkpage{background:#000;color:#ebefee;--mute:#9aaca7}
.card{background:var(--card);border:.3mm solid var(--line);border-radius:12px;padding:5mm;box-shadow:0 1px 2px #0000000d}
.btn{display:inline-block;border-radius:12px;padding:2mm 5mm;margin:0 2mm 2mm 0;font-size:10pt}
.badge{display:inline-block;border-radius:12px;padding:.5mm 2.5mm;margin:0 2mm 2mm 0;font-size:9pt;font-weight:700}
.chip{display:block;border-radius:12px;padding:2.5mm 4mm;margin-bottom:1.5mm;font-weight:700;font-size:10pt}
td{vertical-align:top}
.notice{border:.3mm solid;border-radius:12px;padding:3mm;margin-bottom:2mm;font-size:10pt}
ul{margin:0 0 3mm;padding-left:5mm}li{margin-bottom:1.5mm}
.ty{display:flex;align-items:baseline;gap:4mm;border-bottom:.2mm solid var(--line);padding:1.5mm 0}.ty small{width:32mm;color:var(--mute);font-size:8pt;flex:none}
table{border-collapse:collapse;width:100%;font-size:9pt}td{padding:1.5mm 2mm;border-bottom:.2mm solid var(--line)}
`;
const btn = (bg, fg, txt, extra = '') =>
  `<span class="btn" style="background:${bg};color:${fg};${extra}">${txt}</span>`;
const blk = (c, x, y, w, h) =>
  `<div class="blk" style="background:${L(c)};left:${x}mm;top:${y}mm;width:${w}mm;height:${h}mm"></div>`;
const fam = (f) => (f === 'heading' ? "'IBM Plex Sans Thai',sans-serif" : 'Inter,sans-serif');

const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Atalaya — Manual de marca</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Thai:wght@700&family=Inter:wght@400;700&display=swap"><style>${css}</style></head><body>
<section class="page cover">
${blk('primary-500', 105, -6, 62, 84)}${blk('accent-500', 170, -6, 46, 48)}${blk('text-900', 170, 46, 46, 38)}${blk('secondary-500', 105, 82, 40, 50)}${blk('background-200', 149, 82, 18, 50)}${blk('primary-200', 170, 88, 46, 44)}
<h1>Atalaya</h1><p class="tag">Herramientas locales para gestionar proyectos de software.</p>
<div class="foot"><span>Manual de marca</span><span>Interfaz web · v1</span></div></section>

<section class="page"><h2>Qué es Atalaya</h2>
<p>Atalaya es una plataforma local de herramientas de gestión de proyectos de software. Lee y analiza lo que vive en Jira y GitHub; no es un gestor de tareas propio.</p>
<h3>Fundamentos de contenido</h3><ul>
<li><b>Idioma:</b> español, siempre. Tuteo neutro, frases cortas y directas.</li>
<li><b>Tono:</b> sobrio y técnico. Se describe lo que pasa y qué puede hacer la persona; sin exclamaciones ni emojis.</li>
<li><b>Acciones con efectos:</b> nada se dispara solo. Todo nace de un click explícito, con vista previa y confirmación antes de publicar en GitHub o Jira.</li>
<li><b>Contenido de terceros:</b> el texto de PRs, issues y repos es dato no confiable; se muestra como Markdown sin HTML crudo.</li></ul>
<div class="card"><p class="lab">Ejemplos de voz</p><p style="margin:0">«Agregar repositorio» · «Publicar comentario» · «No se pudo conectar con GitHub»</p></div>
<h3>Fundamentos visuales</h3><ul>
<li>Cinco escalas semánticas de 11 pasos en tonos verde azulados: <code>text</code>, <code>background</code>, <code>primary</code>, <code>secondary</code>, <code>accent</code>.</li>
<li>Tema claro y oscuro por clase <code>dark</code>; en el oscuro las escalas se invierten, así <code>text-900</code> siempre es el texto principal.</li>
<li>Esquinas de 12 px en botones, tarjetas, badges y avisos; una sola sombra suave en tarjetas.</li>
<li>Foco visible: anillo de 2 px en <code>accent-500</code>.</li>
<li>Iconografía: sin librería de iconos; el estado se dice con texto y color, nunca solo con color.</li></ul>
${foot(2)}</section>

<section class="page"><h2>Color · tema claro</h2>
<p>Usa siempre los tokens semánticos.</p>${themeBlock('light')}
${foot(3)}</section>

<section class="page darkpage"><h2>Color · tema oscuro</h2>
<p>La escala se invierte: el paso 900 sigue siendo el texto principal sobre el fondo 50.</p>${themeBlock('dark')}
${foot(4, true)}</section>

<section class="page"><h2>Tipografía</h2>
<p>Títulos en IBM Plex Sans Thai bold; el resto en Inter normal. Solo existen los pesos 400 y 700.</p>
${types
  .map(
    (s) =>
      `<div class="ty"><small>${s.name}<br>${s.fontSize} / ${s.lineHeight}</small><span style="font:${s.fontWeight} ${s.fontSize}/1.1 ${fam(s.fam)}">${s.fontWeight === 700 ? 'Revisor de PRs' : 'Atalaya lee Jira y GitHub'}</span></div>`,
  )
  .join('')}
<p style="margin-top:5mm" class="lab">Familias</p><table>${Object.entries(t.type.families)
  .map(([k, v]) => `<tr><td><b>${k}</b></td><td><code>${v.replace(/"/g, '')}</code></td></tr>`)
  .join('')}</table>
<p class="lab">Prohibido: text-xs, text-lg, font-medium, font-semibold, font-sans. Lo que se refiere a GitHub usa font-github.</p>
${foot(5)}</section>

<section class="page"><h2>Componentes</h2>
<h3>Botones</h3>${btn(L('primary-500'), '#0c0d0d', 'Primario', 'font-weight:700')}${btn(L('background-200'), L('text-900'), 'Secundario')}${btn('transparent', L('text-800'), 'Fantasma', `border:.2mm dashed ${L('background-300')}`)}
<p>Un solo botón primario por vista. El texto del primario es oscuro y fijo en ambos temas (contraste ≥ 6:1).</p>
<h3>Badges</h3><span class="badge" style="background:${L('accent-100')};color:${L('accent-900')}">Éxito</span><span class="badge" style="background:${L('background-200')};color:${L('text-800')}">Neutral</span>
<h3>Avisos</h3><div class="notice" style="background:${L('accent-100')};border-color:${L('accent-300')};color:${L('accent-900')}">Revisión guardada como borrador.</div><h3>Tarjeta</h3><div class="card"><b>Repositorio</b><p style="margin:0">Superficie <code>background-100</code>, borde <code>background-200</code>, radio 12 px, padding 16 px.</p></div>
${foot(6)}</section>

<section class="page"><h2>Estados</h2>
<p>Sin colores de estado: la gravedad se lee por intensidad entre negro, blanco y turquesa. Las escalas se invierten en el tema oscuro, así que el mismo token sirve en ambos.</p>
<table>
<tr><td></td><td><b>Tema claro</b></td><td><b>Tema oscuro</b></td></tr>
${estados
  .map(
    ([nombre, bg, fg, borde]) =>
      `<tr><td><b>${nombre}</b><br><code>${bg}</code>${borde ? `<br><code>borde ${borde}</code>` : ''}</td>${[
        'light',
        'dark',
      ]
        .map(
          (th) =>
            `<td style="background:${th === 'dark' ? '#000' : 'transparent'}"><div class="chip" style="background:${get(bg, th)};color:${get(fg, th)};${borde ? `border:.4mm solid ${get(borde, th)}` : ''}">${nombre}</div><code style="color:${th === 'dark' ? '#9aaca7' : 'inherit'}">${get(bg, th)} / ${get(fg, th)}${borde ? ` · ${get(borde, th)}` : ''}</code></td>`,
        )
        .join('')}</tr>`,
  )
  .join('')}
</table>
${foot(7)}</section>
</body></html>`;
fs.writeFileSync(new URL('manual-de-marca.html', import.meta.url), html);
