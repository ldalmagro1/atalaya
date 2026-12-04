import type { Finding, ReviewDetail } from '@atalaya/contracts';
import { fakeGateway, fakeRepo, jsonResponse } from '../../test-gateway';

/** Datos inventados del revisor y un gateway falso con el repo 1. */

export const API = '/api/tools/pr_reviewer';
export const REPO_PATH = `${API}/repos/octo-ejemplo/demo`;

export const fakeFinding = (id: number, rest: Partial<Finding> = {}): Finding => ({
  id,
  idx: id - 1,
  severity: 'minor',
  category: 'bug',
  file: 'src/a.ts',
  lineStart: 3,
  lineEnd: 4,
  title: `Hallazgo ${id}`,
  explanation: 'Explicación inventada del hallazgo.',
  suggestion: null,
  confidence: 'high',
  evidence: null,
  status: 'pending',
  outsideChanges: false,
  ...rest,
});

export const fakeReview = (rest: Partial<ReviewDetail> = {}): ReviewDetail => {
  const findings = rest.findings ?? [
    fakeFinding(1, { severity: 'critical' }),
    fakeFinding(2),
    fakeFinding(3, { confidence: 'low', outsideChanges: true }),
  ];
  return {
    id: 1,
    repoOwner: 'octo-ejemplo',
    repoName: 'demo',
    prNumber: 7,
    prTitle: 'Cambio de ejemplo',
    prUrl: 'https://github.com/octo-ejemplo/demo/pull/7',
    headSha: 'a'.repeat(40),
    baseSha: 'b'.repeat(40),
    reportedModel: null,
    focusNote: null,
    files: ['src/a.ts'],
    status: 'draft',
    summary: 'Resumen inventado de la revisión.',
    risk: 'medium',
    publishedAt: null,
    publishedUrl: null,
    createdAt: '2026-03-15 12:00:00',
    findingCount: findings.length,
    acceptedCount: findings.filter((finding) => finding.status === 'accepted').length,
    ...rest,
    findings,
  };
};

type Routes = NonNullable<Parameters<typeof fakeGateway>[0]>;

export function reviewerGateway(routes: Routes = {}, enabled = true) {
  return fakeGateway({
    'GET /api/repos': () => jsonResponse({ repos: [fakeRepo()] }),
    'GET /api/repos/1': () =>
      jsonResponse({ ...fakeRepo(), toolsResolved: { pr_reviewer: { enabled, settings: {} } } }),
    ...routes,
  });
}

/** Una revisión en memoria que responde a los cambios como el servicio. */
export function statefulReview(initial: ReviewDetail = fakeReview()) {
  let review = initial;
  const set = (rest: Partial<ReviewDetail>) => {
    review = fakeReview({ ...review, ...rest });
    return jsonResponse(review);
  };
  const routes: Routes = {
    [`GET ${API}/reviews/1`]: () => jsonResponse(review),
    [`POST ${API}/reviews/1/findings/bulk`]: (body) => {
      const { ids, status } = body as { ids: number[]; status: Finding['status'] };
      return set({
        findings: review.findings.map((item) =>
          ids.includes(item.id) ? { ...item, status } : item,
        ),
      });
    },
    [`POST ${API}/reviews/1/discard`]: () => set({ status: 'discarded' }),
    [`POST ${API}/reviews/1/restore`]: () => set({ status: 'draft' }),
  };
  for (const { id } of initial.findings) {
    routes[`PATCH ${API}/reviews/1/findings/${id}`] = (body) => {
      const findings = review.findings.map((item) =>
        item.id === id ? { ...item, ...(body as Partial<Finding>) } : item,
      );
      set({ findings });
      return jsonResponse(findings.find((item) => item.id === id));
    };
  }
  return { routes, current: () => review };
}
