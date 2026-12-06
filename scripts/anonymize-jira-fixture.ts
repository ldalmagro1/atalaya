// Anonimiza respuestas grabadas de Jira para usarlas como fixtures de los tests.
// Uso: node scripts/anonymize-jira-fixture.ts <carpeta-con-las-respuestas> <carpeta-de-salida>
// Lee cada `*.json` de la primera carpeta (en orden alfabético, con una sola numeración de
// valores ficticios para todas, así una misma persona es la misma en cada archivo) y escribe
// el resultado en la segunda. Falla, sin escribir nada, si algo identificable sobrevive.
// Reemplaza nombres, correos, `accountId`, la URL del sitio, avatares y los textos de resumen y
// descripción por valores ficticios estables, conservando la estructura. De cada issue conserva solo
// los campos que lee el adaptador (los demás, como comentarios, componentes, versiones o campos
// personalizados de texto, se descartan). Revise igualmente el resultado antes de commitearlo.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** Único sitio y dominio de correo que pueden figurar en un fixture. */
export const FIXTURE_SITE = 'ejemplo.atlassian.net';
export const FIXTURE_EMAIL_DOMAIN = 'ejemplo.test';
const FIXTURE_IMAGE = 'https://ejemplo.test/imagen.png';

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const SITE = /\b([a-z0-9-]+)\.atlassian\.net\b/gi;
/** `712020:` y un uuid, o los 24 hexadecimales del formato anterior. */
const ACCOUNT_ID =
  /\b(?:\d{5,8}:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24})\b/gi;
/** Imágenes de avatares e íconos: alojadas por Atlassian o por Gravatar. */
const AVATAR_URL =
  /https?:\/\/[^\s"']*(?:atl-paas\.net|gravatar\.com|atlassian\.com\/[^\s"']*avatar)[^\s"']*/gi;

/** Otros hosts de Atlassian o de Jira Cloud: tampoco pueden figurar en un fixture. */
const OTHER_DOMAIN = /\b(?:[a-z0-9-]+\.)*(?:atlassian\.com|jira\.com)\b/gi;

export type LeakKind = 'correo' | 'dominio-atlassian' | 'accountId' | 'avatar';

export interface Leak {
  kind: LeakKind;
  /** Lo hallado, tapado: nunca se imprime el valor completo (los logs de CI son públicos). */
  sample: string;
}

const mask = (value: string) => `${value.slice(0, 3)}…(${value.length} caracteres)`;

/** Lo identificable que hay en un texto: correos, sitios de Atlassian, `accountId` y avatares. */
export function findIdentifyingData(text: string): Leak[] {
  const leaks: Leak[] = [];
  for (const email of text.matchAll(EMAIL)) {
    if (!email[0].toLowerCase().endsWith(`@${FIXTURE_EMAIL_DOMAIN}`)) {
      leaks.push({ kind: 'correo', sample: mask(email[0]) });
    }
  }
  for (const site of text.matchAll(SITE)) {
    if (site[0].toLowerCase() !== FIXTURE_SITE) {
      leaks.push({ kind: 'dominio-atlassian', sample: mask(site[0]) });
    }
  }
  for (const domain of text.matchAll(OTHER_DOMAIN)) {
    leaks.push({ kind: 'dominio-atlassian', sample: mask(domain[0]) });
  }
  for (const id of text.matchAll(ACCOUNT_ID))
    leaks.push({ kind: 'accountId', sample: mask(id[0]) });
  for (const url of text.matchAll(AVATAR_URL)) leaks.push({ kind: 'avatar', sample: mask(url[0]) });
  return leaks;
}

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };

const isObject = (value: Json | undefined): value is JsonObject =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Campos de un cambio del historial cuyo valor es un dato interno sin texto libre. */
const KEEP_CHANGE_VALUES = new Set(['status', 'resolution', 'priority', 'issuetype', 'rank']);
/** De un issue solo se conserva lo que lee el adaptador: el resto puede traer texto libre. */
const ISSUE_ENVELOPE = new Set(['expand', 'id', 'self', 'key', 'fields']);
const ISSUE_FIELDS = new Set([
  'summary',
  'description',
  'issuetype',
  'status',
  'assignee',
  'labels',
  'parent',
  'issuelinks',
  'created',
  'updated',
  'resolutiondate',
]);
const POINTS_FIELDS = /^(story point estimate|story points)$/i;

export interface Anonymizer {
  anonymize(value: unknown): unknown;
}

/** Cada valor distinto recibe el mismo número ficticio mientras viva el anonimizador. */
export function createAnonymizer(): Anonymizer {
  const seen = new Map<string, Map<string, number>>();
  function number(kind: string, value: string): number {
    let numbers = seen.get(kind);
    if (!numbers) seen.set(kind, (numbers = new Map()));
    let found = numbers.get(value);
    if (found === undefined) numbers.set(value, (found = numbers.size + 1));
    return found;
  }

  function scrubString(text: string): string {
    return text
      .replace(AVATAR_URL, FIXTURE_IMAGE)
      .replace(ACCOUNT_ID, (id) => `ficticio-${number('persona', id)}`)
      .replace(
        EMAIL,
        (email) => `persona${number('correo', email.toLowerCase())}@${FIXTURE_EMAIL_DOMAIN}`,
      )
      .replace(SITE, FIXTURE_SITE)
      .replace(OTHER_DOMAIN, FIXTURE_SITE);
  }

  const adf = (text: string): Json => ({
    type: 'doc',
    version: 1,
    content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
  });

  /** Un campo personalizado se conserva si es un número (puntos) o una lista de sprints. */
  const isKnownCustomField = (value: Json | undefined) =>
    typeof value === 'number' ||
    (Array.isArray(value) &&
      value.length > 0 &&
      value.every((item) => isObject(item) && 'id' in item && 'state' in item));

  /** Descarta de un issue lo que el adaptador no lee, sin importar qué contenga. */
  function keepOnlyKnown(object: JsonObject): JsonObject {
    const isIssue = typeof object.key === 'string' && isObject(object.fields);
    const isFields = typeof object.summary === 'string' && 'issuetype' in object;
    if (!isIssue && !isFields) return object;
    return Object.fromEntries(
      Object.entries(object).filter(([key, value]) =>
        isIssue
          ? ISSUE_ENVELOPE.has(key)
          : ISSUE_FIELDS.has(key) || (key.startsWith('customfield_') && isKnownCustomField(value)),
      ),
    );
  }

  /** Reemplaza lo propio de cada tipo de objeto que se reconoce por sus claves. */
  function replaceKnown(input: JsonObject): JsonObject {
    const result: JsonObject = { ...keepOnlyKnown(input) };
    if (typeof result.accountId === 'string') {
      const person = number('persona', result.accountId);
      result.accountId = `ficticio-${person}`;
      if ('displayName' in result) result.displayName = `Persona ficticia ${person}`;
      if ('emailAddress' in result)
        result.emailAddress = `persona${person}@${FIXTURE_EMAIL_DOMAIN}`;
      for (const legacy of ['name', 'key'])
        if (legacy in result) result[legacy] = `persona${person}`;
    }
    if (isObject(result.avatarUrls)) {
      result.avatarUrls = Object.fromEntries(
        Object.keys(result.avatarUrls).map((k) => [k, FIXTURE_IMAGE]),
      );
    }
    for (const key of ['iconUrl', 'avatarUrl', 'avatarURI']) {
      if (typeof result[key] === 'string') result[key] = FIXTURE_IMAGE;
    }
    // Sprint: tiene `state` y `name`; su nombre y su objetivo son texto del equipo.
    if (typeof result.name === 'string' && typeof result.state === 'string') {
      result.name = `Sprint ficticio ${String(result.id)}`;
      if (typeof result.goal === 'string' && result.goal !== '') result.goal = 'Objetivo ficticio';
    }
    // Tablero.
    if (
      typeof result.name === 'string' &&
      typeof result.type === 'string' &&
      ['scrum', 'kanban', 'simple'].includes(result.type)
    ) {
      result.name = `Tablero ficticio ${String(result.id)}`;
    }
    // Proyecto, y el bloque `location` de un tablero.
    if (typeof result.projectTypeKey === 'string' && typeof result.name === 'string') {
      result.name = 'Proyecto ficticio';
    }
    for (const key of ['projectName', 'displayName', 'name']) {
      if ('projectId' in result && typeof result[key] === 'string')
        result[key] = 'Proyecto ficticio';
    }
    // Campos de un issue.
    if (typeof result.summary === 'string') {
      result.summary = `Resumen ficticio ${number('resumen', result.summary)}`;
      if (typeof result.description === 'string') {
        result.description = `Descripción ficticia ${number('descripcion', result.description)}`;
      } else if (result.description !== null && result.description !== undefined) {
        result.description = adf(
          `Descripción ficticia ${number('descripcion', JSON.stringify(result.description))}`,
        );
      }
      if (Array.isArray(result.labels)) {
        result.labels = result.labels.map(
          (label) => `etiqueta-${number('etiqueta', String(label))}`,
        );
      }
    }
    // Un cambio del historial.
    if (
      typeof result.field === 'string' &&
      ('fromString' in result || 'toString' in result || 'from' in result)
    ) {
      const field = result.field;
      const keep = KEEP_CHANGE_VALUES.has(field.toLowerCase()) || POINTS_FIELDS.test(field);
      if (field.toLowerCase() === 'sprint') {
        for (const [ids, text] of [
          ['from', 'fromString'],
          ['to', 'toString'],
        ] as const) {
          if (typeof result[text] === 'string') {
            const list =
              typeof result[ids] === 'string' ? result[ids].split(/[\s,]+/).filter(Boolean) : [];
            result[text] = list.map((id) => `Sprint ficticio ${id}`).join(', ');
          }
        }
      } else if (!keep) {
        for (const key of ['from', 'to', 'fromString', 'toString']) {
          if (typeof result[key] === 'string' && result[key] !== '') result[key] = 'texto ficticio';
        }
      }
    }
    return result;
  }

  function walk(value: Json): Json {
    if (typeof value === 'string') return scrubString(value);
    if (Array.isArray(value)) return value.map(walk);
    if (isObject(value)) {
      const replaced = replaceKnown(value);
      return Object.fromEntries(
        Object.entries(replaced).map(([key, item]) => [scrubString(key), walk(item)]),
      );
    }
    return value;
  }

  return { anonymize: (value) => walk(value as Json) };
}

/** Anonimiza todos los `*.json` de `entrada` y los escribe en `salida`; devuelve los nombres. */
export function anonymizeFolder(entrada: string, salida: string): string[] {
  const names = readdirSync(entrada)
    .filter((name) => name.endsWith('.json'))
    .sort();
  const anonymizer = createAnonymizer();
  const outputs = names.map((name) => {
    const parsed: unknown = JSON.parse(readFileSync(join(entrada, name), 'utf8'));
    return { name, text: `${JSON.stringify(anonymizer.anonymize(parsed), null, 2)}\n` };
  });
  const problems = outputs.flatMap(({ name, text }) =>
    findIdentifyingData(text).map((leak) => `${name}: ${leak.kind} ${leak.sample}`),
  );
  if (problems.length > 0) {
    throw new Error(`Quedó algo identificable, no se escribió nada:\n${problems.join('\n')}`);
  }
  mkdirSync(salida, { recursive: true });
  for (const { name, text } of outputs) writeFileSync(join(salida, name), text);
  return names;
}

if (import.meta.main) {
  const [entrada, salida] = process.argv.slice(2);
  if (!entrada || !salida) {
    console.error(
      'Uso: node scripts/anonymize-jira-fixture.ts <carpeta-de-entrada> <carpeta-de-salida>',
    );
    process.exit(2);
  }
  try {
    const names = anonymizeFolder(resolve(entrada), resolve(salida));
    console.log(`Anonimizados ${names.length} archivos en ${resolve(salida)}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
