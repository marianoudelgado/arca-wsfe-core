const MP_API = 'https://api.mercadopago.com';

export interface MpTokenInfo {
  userId: number;
  nickname?: string;
  siteId?: string;
}

/**
 * Valida un Access Token de MercadoPago contra GET /users/me.
 * Se usa al guardar la configuracion del comercio para que sepa
 * en el momento si pegó mal el token, en vez de enterarse en el primer cobro.
 */
export async function validateMpAccessToken(token: string): Promise<MpTokenInfo> {
  let res: Response;
  try {
    res = await fetch(`${MP_API}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    throw Object.assign(
      new Error('No se pudo contactar a MercadoPago para validar el Access Token. Reintentá en unos minutos.'),
      { statusCode: 502 },
    );
  }

  if (res.status === 401 || res.status === 403) {
    throw Object.assign(
      new Error('El Access Token de MercadoPago no es válido o está vencido. Copialo completo desde el panel de desarrolladores de MercadoPago (empieza con APP_USR- o TEST-).'),
      { statusCode: 400 },
    );
  }

  if (!res.ok) {
    throw Object.assign(
      new Error(`MercadoPago respondió ${res.status} al validar el Access Token. Reintentá en unos minutos.`),
      { statusCode: 502 },
    );
  }

  const body = await res.json() as { id: number; nickname?: string; site_id?: string };
  return { userId: body.id, nickname: body.nickname, siteId: body.site_id };
}
