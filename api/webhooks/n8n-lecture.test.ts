import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  upsert: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({ createClient: mocks.createClient }));

import handler from './n8n-lecture';

function createRequest(body: Record<string, unknown>): VercelRequest {
  return {
    method: 'POST',
    headers: { 'x-n8n-secret': 'test-secret' },
    body,
  } as unknown as VercelRequest;
}

function createResponse() {
  const response = {
    statusCode: 0,
    body: undefined as unknown,
    status(statusCode: number) {
      this.statusCode = statusCode;
      return this;
    },
    json(body: unknown) {
      this.body = body;
      return this;
    },
    setHeader() {
      return this;
    },
  };
  return response;
}

const lecture = {
  schema: 1,
  id: 'ped_test',
  name: 'Test pédiatrie',
  keys: [],
  contrasts: [],
  cards: [],
  quiz: [],
  vf: [],
};

beforeEach(() => {
  vi.stubEnv('N8N_WEBHOOK_SECRET', 'test-secret');
  vi.stubEnv('SUPABASE_URL', 'https://example.supabase.co');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test-service-role-key');
  mocks.upsert.mockResolvedValue({ error: null });
  mocks.createClient.mockReturnValue({
    from: vi.fn(() => ({ upsert: mocks.upsert })),
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('n8n lecture webhook', () => {
  it('saves a generated lecture to the configured recipient account', async () => {
    const response = createResponse();
    await handler(createRequest({
      lecture,
      pediatrie: true,
      moduleId: 'builtin-pediatrie',
      subfolder: 'NÉONATALOGIE',
      userId: 'recipient-user',
    }), response as unknown as VercelResponse);

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ success: true, savedToDatabase: true });
    expect(mocks.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'ped_test',
        user_id: 'recipient-user',
        content: expect.objectContaining({
          moduleId: 'builtin-pediatrie',
          subfolder: 'NÉONATALOGIE',
        }),
      }),
      { onConflict: 'user_id,id' },
    );
  });

  it('does not report success when the recipient account is missing', async () => {
    const response = createResponse();
    await handler(createRequest({ lecture }), response as unknown as VercelResponse);

    expect(response.statusCode).toBe(400);
    expect(response.body).toMatchObject({ error: 'A recipient userId is required to save the imported lecture.' });
    expect(mocks.upsert).not.toHaveBeenCalled();
  });

  it('reports database write failures instead of returning a success response', async () => {
    mocks.upsert.mockResolvedValue({ error: new Error('write failed') });
    const response = createResponse();
    await handler(createRequest({ lecture, userId: 'recipient-user' }), response as unknown as VercelResponse);

    expect(response.statusCode).toBe(502);
    expect(response.body).toMatchObject({ error: 'The lecture was received but could not be saved to the app database.' });
  });
});
