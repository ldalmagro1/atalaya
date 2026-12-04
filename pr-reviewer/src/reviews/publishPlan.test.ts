import { describe, expect, it } from 'vitest';
import type { Finding } from '@atalaya/contracts';
import { annotatePatch } from '../diff/annotate.js';
import { neutralizeText, safeBlock } from './publishMarkdown.js';
import { buildPublishPlan, type PublishedReview } from './publishPlan.js';

const ZWSP = '​';

const REVIEW: PublishedReview = {
  summary: 'Resumen de la revisión de ejemplo.',
  reportedModel: 'modelo-de-ejemplo',
  headSha: 'abcdef0123456789abcdef0123456789abcdef01',
};

/** Dos bloques: líneas nuevas 1 a 3 y 20 a 21. */
const PATCH = '@@ -1,2 +1,3 @@\n uno\n+dos\n tres\n@@ -18,1 +20,2 @@\n veinte\n+veintiuno';
const VALID = new Map([['src/a.ts', annotatePatch(PATCH).validNewLines]]);

let nextId = 1;
const finding = (rest: Partial<Finding> = {}): Finding => ({
  id: nextId++,
  idx: 0,
  severity: 'major',
  category: 'security',
  file: 'src/a.ts',
  lineStart: 2,
  lineEnd: 2,
  title: 'Título del hallazgo',
  explanation: 'Explicación del hallazgo.',
  suggestion: null,
  confidence: 'high',
  evidence: 'Evidencia que no se publica.',
  status: 'accepted',
  outsideChanges: false,
  ...rest,
});

const plan = (findings: Finding[], review: Partial<PublishedReview> = {}) =>
  buildPublishPlan({ ...REVIEW, ...review }, findings, VALID);

describe('buildPublishPlan', () => {
  it('solo entran los hallazgos aceptados', () => {
    const result = plan([
      finding({ status: 'pending', title: 'Pendiente' }),
      finding({ status: 'discarded', title: 'Descartado', file: null }),
      finding(),
    ]);
    expect(result.counts.accepted).toBe(1);
    expect(JSON.stringify(result)).not.toMatch(/Pendiente|Descartado/);
  });

  it('con línea en el diff va en línea, con el formato pedido', () => {
    const result = plan([finding({ suggestion: 'Usar otra cosa.' })]);
    expect(result.inline).toEqual([
      {
        path: 'src/a.ts',
        line: 2,
        side: 'RIGHT',
        body: '**[major · security · confianza high]** Título del hallazgo\n\nExplicación del hallazgo.\n\nUsar otra cosa.',
      },
    ]);
    expect(result.general).toEqual([]);
    expect(result.body).not.toContain('Hallazgos generales');
    expect(result.body).not.toContain('Evidencia que no se publica');
  });

  it('un rango dentro de un bloque lleva start_line', () => {
    const [comment] = plan([finding({ lineStart: 1, lineEnd: 3 })]).inline;
    expect(comment).toMatchObject({ start_line: 1, start_side: 'RIGHT', line: 3, side: 'RIGHT' });
  });

  it('con una sola línea informada no hay rango', () => {
    for (const lines of [
      { lineStart: 20, lineEnd: null },
      { lineStart: null, lineEnd: 20 },
    ]) {
      const [comment] = plan([finding(lines)]).inline;
      expect(comment).toMatchObject({ line: 20 });
      expect(comment).not.toHaveProperty('start_line');
    }
  });

  it.each([
    ['línea fuera del diff', { lineStart: 10, lineEnd: 10 }, '`src/a.ts:10`'],
    ['rango que empieza fuera', { lineStart: 19, lineEnd: 20 }, '`src/a.ts:19-20`'],
    ['rango que cruza dos bloques', { lineStart: 3, lineEnd: 20 }, '`src/a.ts:3-20`'],
    ['rango enorme', { lineStart: 1, lineEnd: 2_000_000_000 }, '`src/a.ts:1-2000000000`'],
    ['archivo sin diff', { file: 'src/otro.ts' }, '`src/otro.ts:2`'],
  ])('%s: va al cuerpo con su ubicación', (_name, rest, where) => {
    const result = plan([finding(rest)]);
    expect(result.inline).toEqual([]);
    expect(result.counts).toMatchObject({ general: 1, invalidLines: 1, outsideChanges: 0 });
    expect(result.body).toContain(`### Hallazgos generales`);
    expect(result.body).toContain(where);
  });

  it('sin archivo o sin líneas va al cuerpo', () => {
    const result = plan([
      finding({ file: null, lineStart: null, lineEnd: null, title: 'Sin archivo' }),
      finding({ lineStart: null, lineEnd: null, title: 'Sin líneas' }),
    ]);
    expect(result.inline).toEqual([]);
    expect(result.counts).toMatchObject({ general: 2, invalidLines: 0 });
    expect(result.body).toContain('Sin archivo\n\nExplicación');
    expect(result.body).toContain('Sin líneas\n\n`src/a.ts`\n\nExplicación');
  });

  it('un posible inconveniente nunca va en línea y tiene su apartado', () => {
    const result = plan([
      finding({ outsideChanges: true, title: 'De otro archivo' }),
      finding({ file: null, title: 'General' }),
    ]);
    expect(result.inline).toEqual([]);
    expect(result.counts).toMatchObject({ general: 2, outsideChanges: 1, invalidLines: 0 });
    const positions = [
      '### Hallazgos generales',
      'General',
      '### Posibles inconvenientes',
      'De otro archivo',
    ].map((piece) => result.body.indexOf(piece));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it('el cuerpo lleva encabezado, resumen y pie', () => {
    const { body } = plan([finding()]);
    expect(body).toBe(
      [
        '## Revisión asistida por IA',
        'Resumen de la revisión de ejemplo.',
        '---',
        'Modelo informado: modelo-de-ejemplo · Commit revisado: `abcdef0`',
        'Borrador revisado y aprobado manualmente antes de publicarse.',
      ].join('\n\n'),
    );
    expect(plan([finding()], { reportedModel: null }).body).toContain(
      'Modelo informado: no informado',
    );
  });

  it('neutraliza las menciones en todo el texto que no es fijo', () => {
    const text = 'Avisar a @persona y @org/equipo.';
    const result = plan(
      [
        finding({ title: text, explanation: text, suggestion: text }),
        finding({ file: 'src/@alguien/x.ts', title: text, explanation: text, suggestion: text }),
      ],
      { summary: text, reportedModel: '@modelo' },
    );
    const published = [result.body, ...result.inline.map((comment) => comment.body)].join('\n');
    expect(published).not.toMatch(/@[A-Za-z0-9_-]/);
    expect(published).toContain(`@${ZWSP}persona`);
    expect(published).toContain(`@${ZWSP}org/equipo`);
  });

  it('el HTML se ve como texto y un bloque abierto no se traga el pie', () => {
    const result = plan([finding({ file: null, explanation: 'Mirar:\n```ts\nconst a = 1;' })], {
      summary: 'Antes <!-- oculto y <img src="https://ejemplo.test/x">',
    });
    expect(result.body).not.toMatch(/<[A-Za-z/!?]/);
    expect(result.body).toContain('const a = 1;\n```\n\n---\n\nModelo informado');
  });
});

describe('saneado', () => {
  it('no toca una arroba suelta ni un menor que no abre HTML', () => {
    expect(neutralizeText('a @ b, 1 < 2 y x <= y')).toBe('a @ b, 1 < 2 y x <= y');
  });

  it.each([
    ['```\ncódigo', '```\ncódigo\n```'],
    ['~~~~\ncódigo\n~~~', '~~~~\ncódigo\n~~~\n~~~~'],
    ['```\na\n```', '```\na\n```'],
    ['- paso\n  ```\n  a', '- paso\n```\n  a\n```'],
    [' ```\na\n```\ntexto', '```\na\n```\ntexto'],
    ['``` no `es` bloque', '``` no `es` bloque'],
  ])('cierra los bloques de código abiertos: %j', (input, expected) => {
    expect(safeBlock(input)).toBe(expected);
  });
});
