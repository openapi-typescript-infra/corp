import { ExternalIDType, toExternalID } from '@justtellme/external-id';
import jsonwebtoken from 'jsonwebtoken';
import { describe, expect, test, vi } from 'vitest';
import { type AuthApp, getStytchTokenDetail } from '../src/authentication/stytch.ts';

const uuid = 'ee402898-e63f-479b-9f32-7b46acf5d6fa';
const id = toExternalID(ExternalIDType.Consumer, uuid);
const other = toExternalID(ExternalIDType.Consumer, '801e9258-e7ee-493c-af87-620007559a1a');
const jwt = jsonwebtoken.sign({ aud: ['project-test'], 'https://stytch.com/session': {} }, null, {
  algorithm: 'none',
});

function fixture(
  claims: Record<string, unknown>,
  externalId: string | null = id,
  userId = 'user-test',
) {
  const session = { session_id: 'session-test', user_id: 'user-test', custom_claims: claims };
  const authenticateJwtLocal = vi.fn().mockRejectedValue({ code: 'jwt_too_old' });
  const authenticate = vi.fn().mockResolvedValue({
    session,
    session_jwt: 'refreshed',
    user: { user_id: userId, external_id: externalId },
  });
  const app = {
    locals: {
      config: { auth: { stytch: { maxTokenAgeSeconds: 60, secret: 'test-only' } } },
      stytch: { sessions: { authenticateJwtLocal, authenticate } },
      logger: { warn: vi.fn(), error: vi.fn() },
    },
  } as unknown as AuthApp;
  return { app, session, authenticateJwtLocal, authenticate };
}

describe('Stytch session ownership', () => {
  test('keeps local validation for a signed session with an identity', async () => {
    const { app, authenticate, authenticateJwtLocal, session } = fixture({ id });
    authenticateJwtLocal.mockResolvedValue(session);
    expect((await getStytchTokenDetail(app, jwt))?.principal?.userUuid).toBe(uuid);
    expect(authenticate).not.toHaveBeenCalled();
  });

  test('accepts matching refreshed claims', async () => {
    const { app } = fixture({ id });
    const detail = await getStytchTokenDetail(app, jwt);
    expect(detail?.principal?.userUuid).toBe(uuid);
    expect(detail?.updated_session_jwt).toBe('refreshed');
  });

  test('rejects a different or unlinked account on refresh', async () => {
    for (const externalId of [other, null]) {
      const { app } = fixture({ id }, externalId);
      expect(await getStytchTokenDetail(app, jwt)).toBeUndefined();
    }
  });

  test('rejects a user who does not own the session', async () => {
    const { app } = fixture({ id }, id, 'another-user');
    expect(await getStytchTokenDetail(app, jwt)).toBeUndefined();
  });

  test('rejects missing and malformed identity claims', async () => {
    for (const claim of [undefined, 1, 'invalid', toExternalID(ExternalIDType.Group, uuid)]) {
      const { app, authenticateJwtLocal, session } = fixture({ id: claim });
      authenticateJwtLocal.mockResolvedValue(session);
      expect(await getStytchTokenDetail(app, jwt)).toBeUndefined();
    }
  });
});
