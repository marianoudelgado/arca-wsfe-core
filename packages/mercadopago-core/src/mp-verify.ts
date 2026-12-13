import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Verifica firma del webhook de MercadoPago segun docs:
 *   https://www.mercadopago.com.ar/developers/es/docs/your-integrations/notifications/webhooks
 *
 * MP envia headers:
 *   x-signature: ts=<unix_timestamp>,v1=<hex_hmac_sha256>
 *   x-request-id: <uuid>
 *
 * El string firmado es: `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`
 * con HMAC-SHA256 usando el "Secret" del panel MP.
 *
 * Retorna true si la firma valida + timestamp no es muy viejo.
 */
export function verifyMpWebhookSignature(opts: {
  signatureHeader: string | undefined;
  requestIdHeader: string | undefined;
  dataId: string | undefined;
  secret: string;
  maxAgeSeconds?: number;
}): { ok: true } | { ok: false; reason: string } {
  const { signatureHeader, requestIdHeader, dataId, secret, maxAgeSeconds = 600 } = opts;

  if (!signatureHeader) return { ok: false, reason: 'no x-signature header' };
  if (!requestIdHeader) return { ok: false, reason: 'no x-request-id header' };
  if (!dataId) return { ok: false, reason: 'no data.id in body' };
  if (!secret) return { ok: false, reason: 'no webhook secret configured' };

  // Parse "ts=<n>,v1=<hex>"
  const parts: Record<string, string> = {};
  for (const segment of signatureHeader.split(',')) {
    const [k, v] = segment.trim().split('=', 2);
    if (k && v) parts[k] = v;
  }
  const ts = parts.ts;
  const v1 = parts.v1;
  if (!ts || !v1) return { ok: false, reason: 'malformed x-signature' };

  // Anti-replay: timestamp debe estar dentro de ventana razonable
  const tsNum = parseInt(ts, 10);
  if (!Number.isFinite(tsNum)) return { ok: false, reason: 'invalid ts' };
  // MP sends ts in milliseconds; accept seconds too (older docs and tests).
  const tsSeconds = tsNum > 1e11 ? tsNum / 1000 : tsNum;
  const ageSec = Math.abs(Date.now() / 1000 - tsSeconds);
  if (ageSec > maxAgeSeconds) {
    return { ok: false, reason: `ts too old: ${Math.round(ageSec)}s` };
  }

  // Manifest a firmar (formato exacto de MP)
  // MP signs alphanumeric ids in lowercase; numeric payment ids are unaffected.
  // Try the id as received first, then lowercased.
  const candidates = [...new Set([dataId, dataId.toLowerCase()])];
  let reason = 'signature mismatch';
  for (const id of candidates) {
    const manifest = `id:${id};request-id:${requestIdHeader};ts:${ts};`;
    const expected = createHmac('sha256', secret).update(manifest).digest('hex');
    try {
      const a = Buffer.from(expected, 'hex');
      const b = Buffer.from(v1, 'hex');
      if (a.length !== b.length) return { ok: false, reason: 'signature length mismatch' };
      if (timingSafeEqual(a, b)) return { ok: true };
    } catch {
      reason = 'signature decode error';
    }
  }
  return { ok: false, reason };
}
