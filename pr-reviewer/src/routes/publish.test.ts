import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PublishPreviewResponse,
  PublishResponse,
  ReviewDetail,
  apiErrorSchema,
  defaultRepoConfig,
  serviceMcpSchema,
  type Repo,
} from '@atalaya/contracts';
import { GitHubRepoProvider, type Db, type GitHubApi } from '@atalaya/core';
import { buildApp } from '../app.js';
import type { PreparedFinding } from '../reviews/postprocess.js';
import { ReviewStore } from '../reviews/store.js';
import { testDb } from '../test-db.js';

const TOKEN = 'token-de-prueba-super-secreto-1234567890';
const HEADER = { 'x-atalaya-internal-token': TOKEN };
const SHA = 'a'.repeat(40);
const URL_REVIEW = 'https://github.com/acme/api/pull/7#pullrequestreview-1';

const REPO: Repo = {
  id: 1,
  owner: 'acme',
  name: 'api',
  config: defaultRepoConfig(),
  createdAt: '2026-01-01 00:00:00',
  updatedAt: '2026-01-01 00:00:00',
};

const finding = (rest: Partial<PreparedFinding> = {}): PreparedFinding => ({
  severity: 'minor',
  category: 'bug',
  file: 'src/a.ts',
  line_start: 1,
  line_end: 1,
  title: 'Hallazgo de ejemplo',
  explanation: 'Explicación suficientemente larga.',
  suggestion: null,
  confidence: 'medium',
  evidence: null,
  outsideChanges: false,
  ...rest,
});

const httpError = (status: number) => Object.assign(new Error('fallo'), { status });

/** Cliente de GitHub falso: las respuestas, con la forma de la API. Datos inventados. */
function fakeGitHub() {
  const world = { headSha: SHA, patch: '@@ -1 +1 @@\n-viejo\n+nuevo' };
  const createReview = vi.fn<GitHubApi['pulls']['createReview']>(async () => ({
    data: { html_url: URL_REVIEW },
  }));
  const unused = () => Promise.reject(new Error('no se usa'));
  const api: GitHubApi = {
    users: { getAuthenticated: unused },
    repos: {
      get: unused,
      getContent: unused,
      compareCommitsWithBasehead: unused,
      listBranches: unused,
      getBranch: unused,
      listCommits: unused,
    },
    git: { getTree: unused, getBlob: unused },
    pulls: {
      list: async () => ({ data: [] }),
      get: async () => ({
        data: {
          number: 7,
          title: 'Cambio de ejemplo',
          user: { login: 'persona-de-ejemplo' },
          updated_at: '2026-01-02T03:04:05Z',
          html_url: 'https://github.com/acme/api/pull/7',
          body: null,
          head: { sha: world.headSha, ref: 'cambio' },
          base: { sha: 'b'.repeat(40), ref: 'main' },
        },
      }),
      listCommits: async () => ({ data: [] }),
      listFiles: async () => ({
        data: [
          {
            filename: 'src/a.ts',
            status: 'modified',
            additions: 1,
            deletions: 1,
            patch: world.patch,
          },
        ],
      }),
      createReview,
    },
  };
  return { api, world, createReview };
}

describe('publicación', () => {
  let app: FastifyInstance;
  let db: Db;
  let github: ReturnType<typeof fakeGitHub>;
  let repo: Repo;

  const start = ({ configured = true } = {}) => {
    app = buildApp({
      internalToken: TOKEN,
      logger: { level: 'silent' },
      gateway: { getRepo: async () => repo },
      repoProvider: configured ? new GitHubRepoProvider(github.api, db) : null,
      db,
      maxFileChars: 30_000,
      warnInputChars: 300_000,
      webBaseUrl: 'https://atalaya.ejemplo.test',
    });
  };

  beforeEach(() => {
    db = testDb();
    github = fakeGitHub();
    repo = REPO;
  });
  afterEach(async () => {
    await app.close();
    db.close();
  });

  const request = (method: 'GET' | 'PATCH' | 'POST' | 'DELETE', url: string, payload?: object) =>
    app.inject({ method, url, headers: HEADER, ...(payload ? { payload } : {}) });

  /** Un borrador con sus hallazgos ya aceptados. */
  const draft = (findings: PreparedFinding[] = [finding()], accept = true) => {
    const store = new ReviewStore(db);
    const id = store.create({
      repo: { owner: 'acme', name: 'api' },
      prNumber: 7,
      prTitle: 'Cambio de ejemplo',
      prUrl: 'https://github.com/acme/api/pull/7',
      headSha: SHA,
      baseSha: 'b'.repeat(40),
      reportedModel: null,
      focusNote: null,
      files: ['src/a.ts'],
      summary: 'Resumen de la revisión de ejemplo.',
      risk: 'low',
      findings,
    });
    if (accept) {
      store.setStatus(
        id,
        store.get(id)!.findings.map((f) => f.id),
        'accepted',
      );
    }
    return id;
  };

  const preview = (id: number) => request('POST', `/reviews/${id}/publish/preview`);
  const publish = (id: number, previewHash: string) =>
    request('POST', `/reviews/${id}/publish`, { previewHash });
  const hashFor = async (id: number) => {
    const res = await preview(id);
    expect(res.statusCode, res.body).toBe(200);
    return PublishPreviewResponse.parse(res.json()).previewHash;
  };
  const detail = async (id: number) =>
    ReviewDetail.parse((await request('GET', `/reviews/${id}`)).json());
  const expectError = (
    res: { statusCode: number; json: () => unknown },
    status: number,
    code: string,
  ) => {
    expect([res.statusCode, apiErrorSchema.parse(res.json()).code]).toEqual([status, code]);
  };
  const events = () => github.createReview.mock.calls.map(([params]) => params.event);

  it('una revisión descartada sigue en la lista, pero no se edita ni se publica', async () => {
    start();
    const id = draft();
    const previewHash = await hashFor(id);
    const res = await request('POST', `/reviews/${id}/discard`);
    expect(ReviewDetail.parse(res.json())).toMatchObject({ status: 'discarded', acceptedCount: 1 });
    const list = await request('GET', '/reviews?repo=acme/api');
    expect(list.json()).toMatchObject({ reviews: [{ id, status: 'discarded' }] });
    // Sus hallazgos aceptados no llegan al historial de las revisiones siguientes.
    expect(new ReviewStore(db).acceptedHistory({ owner: 'acme', name: 'api' })).toEqual([]);
    const [one] = (await detail(id)).findings;
    const change = { status: 'pending' };
    expectError(
      await request('PATCH', `/reviews/${id}/findings/${one!.id}`, change),
      409,
      'REVIEW_NOT_DRAFT',
    );
    expectError(await preview(id), 409, 'REVIEW_NOT_DRAFT');
    expectError(await publish(id, previewHash), 409, 'REVIEW_NOT_DRAFT');
    expect(github.createReview).not.toHaveBeenCalled();
  });

  it('restaurar una descartada la deja como borrador, con sus hallazgos', async () => {
    start();
    const id = draft();
    await request('POST', `/reviews/${id}/discard`);
    const res = await request('POST', `/reviews/${id}/restore`);
    expect(ReviewDetail.parse(res.json())).toMatchObject({ status: 'draft', acceptedCount: 1 });
    expect(new ReviewStore(db).acceptedHistory({ owner: 'acme', name: 'api' })).toHaveLength(1);
    expect((await publish(id, await hashFor(id))).statusCode).toBe(200);
  });

  it('una publicada no se descarta ni se restaura; una inexistente da 404', async () => {
    start();
    const id = draft();
    await publish(id, await hashFor(id));
    expectError(await request('POST', `/reviews/${id}/discard`), 409, 'REVIEW_NOT_DRAFT');
    expectError(await request('POST', `/reviews/${id}/restore`), 409, 'REVIEW_NOT_DRAFT');
    expect((await detail(id)).status).toBe('published');
    expectError(await request('POST', '/reviews/999/discard'), 404, 'REVIEW_NOT_FOUND');
  });

  it('la vista previa muestra el plan con su hash y no escribe nada', async () => {
    start();
    const id = draft([finding(), finding({ file: null, line_start: null, line_end: null })]);
    const first = PublishPreviewResponse.parse((await preview(id)).json());
    expect(first.counts).toMatchObject({ accepted: 2, inline: 1, general: 1 });
    expect(first.previewHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await hashFor(id)).toBe(first.previewHash);
    expect(github.createReview).not.toHaveBeenCalled();
    expect((await detail(id)).status).toBe('draft');
  });

  it('publica un comentario y guarda cuándo y dónde; la segunda vez, 409', async () => {
    start();
    const id = draft();
    const previewHash = await hashFor(id);
    const res = await publish(id, previewHash);
    expect(PublishResponse.parse(res.json())).toEqual({
      htmlUrl: URL_REVIEW,
      downgradedToGeneral: false,
    });
    expect(github.createReview).toHaveBeenCalledTimes(1);
    expect(github.createReview.mock.calls[0]![0]).toMatchObject({
      owner: 'acme',
      repo: 'api',
      pull_number: 7,
      commit_id: SHA,
      event: 'COMMENT',
      comments: [{ path: 'src/a.ts', line: 1, side: 'RIGHT' }],
    });
    const saved = await detail(id);
    expect(saved).toMatchObject({ status: 'published', publishedUrl: URL_REVIEW });
    expect(saved.publishedAt).toMatch(/^\d{4}-\d\d-\d\d /);

    expectError(await publish(id, previewHash), 409, 'REVIEW_NOT_DRAFT');
    expectError(await preview(id), 409, 'REVIEW_NOT_DRAFT');
    expect(github.createReview).toHaveBeenCalledTimes(1);
  });

  it('409 PREVIEW_MISMATCH si lo que se publicaría cambió', async () => {
    start();
    const id = draft();
    const previewHash = await hashFor(id);
    const [one] = (await detail(id)).findings;
    await request('PATCH', `/reviews/${id}/findings/${one!.id}`, { title: 'Otro título' });
    expectError(await publish(id, previewHash), 409, 'PREVIEW_MISMATCH');
    expectError(await publish(id, '0'.repeat(64)), 409, 'PREVIEW_MISMATCH');
    expect(github.createReview).not.toHaveBeenCalled();
    expect((await detail(id)).status).toBe('draft');
  });

  it('409 PR_UPDATED si el PR tiene commits nuevos, aunque también cambie el plan', async () => {
    start();
    const id = draft();
    const previewHash = await hashFor(id);
    github.world.headSha = 'c'.repeat(40);
    github.world.patch = '@@ -9 +9 @@\n-viejo\n+nuevo';
    expectError(await publish(id, previewHash), 409, 'PR_UPDATED');
    expectError(await preview(id), 409, 'PR_UPDATED');
    expect(github.createReview).not.toHaveBeenCalled();
  });

  it('si GitHub rechaza los comentarios en línea, reintenta una vez con todo en el cuerpo', async () => {
    start();
    const id = draft();
    const previewHash = await hashFor(id);
    github.createReview.mockRejectedValueOnce(httpError(422));
    const res = await publish(id, previewHash);
    expect(res.json()).toEqual({ htmlUrl: URL_REVIEW, downgradedToGeneral: true });
    expect(github.createReview).toHaveBeenCalledTimes(2);
    const retry = github.createReview.mock.calls[1]![0];
    expect(retry.comments).toEqual([]);
    expect(retry.body).toContain('`src/a.ts:1`');
    expect(events()).toEqual(['COMMENT', 'COMMENT']);
    expect((await detail(id)).status).toBe('published');
  });

  it('si el reintento falla, no insiste y sigue en borrador', async () => {
    start();
    const id = draft();
    const previewHash = await hashFor(id);
    github.createReview.mockRejectedValue(httpError(422));
    expectError(await publish(id, previewHash), 502, 'GITHUB_UNAVAILABLE');
    expect(github.createReview).toHaveBeenCalledTimes(2);
    expect(events()).toEqual(['COMMENT', 'COMMENT']);
    expect((await detail(id)).status).toBe('draft');
  });

  it.each([
    [403, 403, 'GITHUB_WRITE_DENIED', 'Read and write'],
    [500, 502, 'GITHUB_UNAVAILABLE', 'Antes de reintentar'],
    [401, 502, 'GITHUB_AUTH', 'token'],
  ])(
    'un %i de GitHub al publicar se explica y deja el borrador',
    async (upstream, status, code, text) => {
      start();
      const id = draft();
      const previewHash = await hashFor(id);
      github.createReview.mockRejectedValueOnce(httpError(upstream));
      const res = await publish(id, previewHash);
      expectError(res, status, code);
      expect(res.json<{ message: string }>().message).toContain(text);
      expect((await detail(id)).status).toBe('draft');
      expect((await publish(id, previewHash)).statusCode).toBe(200);
    },
  );

  it('mientras publica no admite otra publicación, cambios ni borrado', async () => {
    start();
    const id = draft();
    const previewHash = await hashFor(id);
    const [one] = (await detail(id)).findings;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    github.createReview.mockImplementationOnce(async () => {
      await gate;
      return { data: { html_url: URL_REVIEW } };
    });
    const running = publish(id, previewHash).then((res) => res);
    await vi.waitFor(() => expect(github.createReview).toHaveBeenCalled());
    expectError(await publish(id, previewHash), 409, 'PUBLISH_IN_PROGRESS');
    expectError(
      await request('PATCH', `/reviews/${id}/findings/${one!.id}`, { status: 'discarded' }),
      409,
      'PUBLISH_IN_PROGRESS',
    );
    expectError(await request('DELETE', `/reviews/${id}`), 409, 'PUBLISH_IN_PROGRESS');
    release();
    expect((await running).statusCode).toBe(200);
    expect(github.createReview).toHaveBeenCalledTimes(1);
  });

  it('sin hallazgos aceptados no hay nada que publicar', async () => {
    start();
    const id = draft([finding()], false);
    expectError(await preview(id), 422, 'NOTHING_TO_PUBLISH');
    expectError(await publish(id, '0'.repeat(64)), 422, 'NOTHING_TO_PUBLISH');
    expect(github.createReview).not.toHaveBeenCalled();
  });

  it('una revisión sin hallazgos publica el resumen como comentario', async () => {
    start();
    const id = draft([]);
    const shown = await preview(id);
    expect(shown.statusCode).toBe(200);
    const plan = PublishPreviewResponse.parse(shown.json());
    expect(plan.inline).toEqual([]);
    expect(plan.counts.accepted).toBe(0);
    expect((await publish(id, plan.previewHash)).statusCode).toBe(200);
    expect(github.createReview).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'COMMENT', body: plan.body, comments: [] }),
    );
  });

  it('rechaza un texto más largo de lo que admite GitHub, sin recortarlo', async () => {
    start();
    const id = draft([finding({ explanation: 'x'.repeat(70_000) })]);
    expectError(await preview(id), 422, 'PUBLISH_TOO_LARGE');
  });

  it('sin GITHUB_TOKEN responde 503 y el resto del servicio funciona', async () => {
    start({ configured: false });
    const id = draft();
    for (const res of [await preview(id), await publish(id, '0'.repeat(64))]) {
      expectError(res, 503, 'GITHUB_NOT_CONFIGURED');
      expect(res.json<{ message: string }>().message).toContain('GITHUB_TOKEN');
    }
    expect((await detail(id)).status).toBe('draft');
    expect((await request('GET', '/reviews?repo=acme/api')).statusCode).toBe(200);
    expect((await request('GET', '/internal/health')).statusCode).toBe(200);
  });

  it('respeta la herramienta deshabilitada, valida la entrada y exige el token interno', async () => {
    start();
    const id = draft();
    expectError(await preview(999), 404, 'REVIEW_NOT_FOUND');
    expectError(await request('POST', `/reviews/${id}/publish`, {}), 400, 'VALIDATION_ERROR');
    expectError(
      await request('POST', `/reviews/${id}/publish`, {
        previewHash: '0'.repeat(64),
        event: 'OTRO',
      }),
      400,
      'VALIDATION_ERROR',
    );
    const anonymous = await app.inject({ method: 'POST', url: `/reviews/${id}/publish/preview` });
    expect(anonymous.statusCode).toBe(401);
    repo = {
      ...REPO,
      config: { ...REPO.config, tools: { pr_reviewer: { enabled: false, settings: {} } } },
    };
    expectError(await preview(id), 403, 'TOOL_DISABLED');
    expect(github.createReview).not.toHaveBeenCalled();
  });

  it('la publicación no aparece en GET /internal/mcp ni se puede llamar como herramienta', async () => {
    start();
    const res = await request('GET', '/internal/mcp');
    const declared = serviceMcpSchema.parse(res.json());
    expect(declared.tools.map((tool) => tool.name)).toEqual(['get_pr_for_review', 'submit_review']);
    expect(declared.prompts.map((prompt) => prompt.name)).toEqual(['review_pull_request']);
    expect(res.body).not.toMatch(/\/publish|publish_/i);
    for (const name of ['publish', 'publish_review', 'preview']) {
      const call = await request('POST', `/internal/mcp/tools/${name}`, { arguments: {} });
      expect(call.statusCode).toBe(404);
    }
  });
});
