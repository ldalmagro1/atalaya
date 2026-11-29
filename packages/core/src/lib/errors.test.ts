import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { AppError, registerErrorHandling } from './errors.js';

async function respond(error: AppError) {
  const app = Fastify();
  registerErrorHandling(app);
  app.get('/x', async () => {
    throw error;
  });
  const res = await app.inject({ url: '/x' });
  await app.close();
  return res;
}

describe('registerErrorHandling', () => {
  it('suma resetAt a la respuesta cuando el error lo trae', async () => {
    const resetAt = '2027-01-15T08:00:00.000Z';
    const res = await respond(new AppError('GITHUB_RATE_LIMIT', 'límite', 429, { resetAt }));
    expect(res.json()).toEqual({ code: 'GITHUB_RATE_LIMIT', message: 'límite', resetAt });
  });

  it('sin resetAt responde solo { code, message }', async () => {
    const res = await respond(new AppError('X', 'm', 400));
    expect(res.json()).toEqual({ code: 'X', message: 'm' });
  });
});
