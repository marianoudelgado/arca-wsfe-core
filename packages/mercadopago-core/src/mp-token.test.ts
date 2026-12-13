import { describe, it, expect, vi, afterEach } from 'vitest';
import { validateMpAccessToken } from './mp-token.js';

function mockFetchResponse(status: number, body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
}

describe('validateMpAccessToken', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('devuelve la info del usuario cuando el token es válido', async () => {
    vi.stubGlobal('fetch', mockFetchResponse(200, { id: 123456, nickname: 'TEST_USER', site_id: 'MLA' }));
    const info = await validateMpAccessToken('APP_USR-valido');
    expect(info).toEqual({ userId: 123456, nickname: 'TEST_USER', siteId: 'MLA' });
  });

  it('lanza 400 cuando MP responde 401 (token inválido)', async () => {
    vi.stubGlobal('fetch', mockFetchResponse(401, { message: 'invalid token' }));
    await expect(validateMpAccessToken('mal-pegado')).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('no es válido'),
    });
  });

  it('lanza 400 cuando MP responde 403', async () => {
    vi.stubGlobal('fetch', mockFetchResponse(403, {}));
    await expect(validateMpAccessToken('sin-permisos')).rejects.toMatchObject({ statusCode: 400 });
  });

  it('lanza 502 cuando MP responde 5xx', async () => {
    vi.stubGlobal('fetch', mockFetchResponse(500, {}));
    await expect(validateMpAccessToken('APP_USR-x')).rejects.toMatchObject({ statusCode: 502 });
  });

  it('lanza 502 cuando no se puede contactar a MP', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    await expect(validateMpAccessToken('APP_USR-x')).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringContaining('No se pudo contactar'),
    });
  });
});
