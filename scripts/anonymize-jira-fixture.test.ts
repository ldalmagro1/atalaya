import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAnonymizer, findIdentifyingData } from './anonymize-jira-fixture.ts';

const FIXTURES = resolve(import.meta.dirname, '..', 'packages', 'core', 'test', 'fixtures', 'jira');

const ACCOUNT = '712020:3f1c2d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f';
const OLD_ACCOUNT = '5b10ac8d82e05b22cc7d4ef5';

describe('findIdentifyingData', () => {
  it.each([
    ['un correo real', '{"emailAddress":"lucas.perez@acme-equipo.com"}', 'correo'],
    ['un correo de otro dominio ficticio', 'ana@ejemplo.com', 'correo'],
    [
      'un sitio real de atlassian.net',
      'https://acme-equipo.atlassian.net/browse/X-1',
      'dominio-atlassian',
    ],
    ['un accountId con formato real', `{"accountId":"${ACCOUNT}"}`, 'accountId'],
    ['un accountId del formato anterior', `{"accountId":"${OLD_ACCOUNT}"}`, 'accountId'],
    ['un host de api.atlassian.com', 'https://api.atlassian.com/ex/jira/abc', 'dominio-atlassian'],
    ['un sitio de jira.com', 'https://acme.jira.com/browse/X-1', 'dominio-atlassian'],
    ['un avatar de Gravatar', 'https://secure.gravatar.com/avatar/abc', 'avatar'],
    ['un ícono de atl-paas.net', 'https://jira-prod.prod.atl-paas.net/images/x.png', 'avatar'],
  ])('detecta %s', (_name, text, kind) => {
    expect(findIdentifyingData(text).map((leak) => leak.kind)).toContain(kind);
  });

  it('acepta los valores ficticios y no imprime lo hallado completo', () => {
    expect(
      findIdentifyingData(
        '{"self":"https://ejemplo.atlassian.net/browse/DEMO-1","accountId":"ficticio-1","emailAddress":"persona1@ejemplo.test"}',
      ),
    ).toEqual([]);
    const [leak] = findIdentifyingData('lucas.perez@acme-equipo.com');
    expect(leak!.sample).not.toContain('acme-equipo');
  });
});

describe('createAnonymizer', () => {
  const raw = {
    key: 'DEMO-1',
    fields: {
      summary: 'Pantalla de login de Acme',
      description: {
        type: 'doc',
        content: [{ type: 'text', text: 'Escribir a soporte@acme-equipo.com' }],
      },
      labels: ['pagos'],
      assignee: {
        accountId: ACCOUNT,
        displayName: 'Lucas Perez',
        emailAddress: 'lucas.perez@acme-equipo.com',
        avatarUrls: { '48x48': 'https://secure.gravatar.com/avatar/abc' },
        self: `https://acme-equipo.atlassian.net/user?accountId=${ACCOUNT}`,
      },
      customfield_10020: [
        { id: 7, name: 'Equipo Sprint 7', state: 'closed', goal: 'Lanzar el login' },
      ],
    },
  };

  it('reemplaza lo identificable y conserva la estructura', () => {
    const result = createAnonymizer().anonymize(raw) as typeof raw;
    expect(findIdentifyingData(JSON.stringify(result))).toEqual([]);
    expect(JSON.stringify(result)).not.toMatch(/acme|Lucas|Perez|login|pagos/i);
    expect(result.key).toBe('DEMO-1');
    expect(result.fields.assignee).toMatchObject({
      accountId: 'ficticio-1',
      displayName: 'Persona ficticia 1',
      emailAddress: 'persona1@ejemplo.test',
    });
    expect(result.fields.description.type).toBe('doc');
    expect(result.fields.customfield_10020[0]).toMatchObject({
      id: 7,
      name: 'Sprint ficticio 7',
      goal: 'Objetivo ficticio',
    });
  });

  it('es estable: la misma entrada da la misma salida y la misma persona, el mismo valor', () => {
    expect(createAnonymizer().anonymize(raw)).toEqual(createAnonymizer().anonymize(raw));
    const anonymizer = createAnonymizer();
    const a = anonymizer.anonymize({ accountId: ACCOUNT, displayName: 'Lucas' });
    const b = anonymizer.anonymize({ accountId: ACCOUNT, displayName: 'Lucas' });
    const c = anonymizer.anonymize({ accountId: OLD_ACCOUNT, displayName: 'Ana' });
    expect(a).toEqual(b);
    expect(c).toMatchObject({ accountId: 'ficticio-2' });
  });

  it('de un issue conserva solo lo que lee el adaptador y descarta el resto', () => {
    const issue = {
      id: '1',
      key: 'DEMO-1',
      renderedFields: { description: '<p>Acme</p>' },
      names: { customfield_10099: 'Cliente' },
      fields: {
        summary: 'Algo',
        issuetype: { name: 'Story' },
        status: { name: 'Done' },
        labels: [],
        components: [{ name: 'Pagos Acme' }],
        fixVersions: [{ name: 'Release Acme' }],
        comment: { comments: [{ body: 'Hablar con Ana' }] },
        attachment: [{ filename: 'contrato-acme.pdf' }],
        reporter: { accountId: ACCOUNT },
        customfield_10016: 5,
        customfield_10020: [{ id: 1, state: 'closed', name: 'Equipo' }],
        customfield_10099: 'Cliente Acme SA',
        customfield_10100: null,
      },
    };
    const result = createAnonymizer().anonymize(issue) as typeof issue;
    expect(Object.keys(result).sort()).toEqual(['fields', 'id', 'key']);
    expect(Object.keys(result.fields).sort()).toEqual([
      'customfield_10016',
      'customfield_10020',
      'issuetype',
      'labels',
      'status',
      'summary',
    ]);
    expect(JSON.stringify(result)).not.toMatch(/acme|Ana|Pagos|contrato/i);
  });

  it('en el historial borra el texto libre y conserva estados y puntos', () => {
    const items = [
      { field: 'summary', fromString: 'Titulo viejo', toString: 'Titulo nuevo' },
      { field: 'status', fromString: 'To Do', toString: 'Done' },
      { field: 'Story point estimate', fromString: '3.0', toString: '5.0' },
      {
        field: 'Sprint',
        from: '1',
        fromString: 'Equipo Sprint 1',
        to: '1, 2',
        toString: 'Equipo Sprint 1, Equipo Sprint 2',
      },
    ];
    expect(createAnonymizer().anonymize(items)).toEqual([
      { field: 'summary', fromString: 'texto ficticio', toString: 'texto ficticio' },
      { field: 'status', fromString: 'To Do', toString: 'Done' },
      { field: 'Story point estimate', fromString: '3.0', toString: '5.0' },
      {
        field: 'Sprint',
        from: '1',
        fromString: 'Sprint ficticio 1',
        to: '1, 2',
        toString: 'Sprint ficticio 1, Sprint ficticio 2',
      },
    ]);
  });
});

describe('fixtures de Jira', () => {
  const files = readdirSync(FIXTURES).filter((name) => name.endsWith('.json'));

  it('hay respuestas de búsqueda, tableros, sprints y changelog', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'search.json',
        'boards.json',
        'sprints.json',
        'fields.json',
        'statuses.json',
      ]),
    );
    expect(files.some((name) => name.startsWith('changelog-'))).toBe(true);
  });

  it.each(files)('%s no tiene correos, sitios de atlassian.net ni accountId reales', (name) => {
    const leaks = findIdentifyingData(readFileSync(join(FIXTURES, name), 'utf8'));
    expect(leaks).toEqual([]);
  });
});
