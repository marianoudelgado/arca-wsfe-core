import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { verifyMpWebhookSignature } from './mp-verify.js';

const SECRET = 'fake-test-secret-not-a-real-webhook-secret';

function buildSignature(opts: { dataId: string; requestId: string; ts: number }) {
  const manifest = `id:${opts.dataId};request-id:${opts.requestId};ts:${opts.ts};`;
  const v1 = createHmac('sha256', SECRET).update(manifest).digest('hex');
  return `ts=${opts.ts},v1=${v1}`;
}

describe('verifyMpWebhookSignature', () => {
  it('valid signature passes', () => {
    const ts = Math.floor(Date.now() / 1000);
    const sig = buildSignature({ dataId: 'PAY-123', requestId: 'req-abc', ts });
    const r = verifyMpWebhookSignature({
      signatureHeader: sig,
      requestIdHeader: 'req-abc',
      dataId: 'PAY-123',
      secret: SECRET,
    });
    expect(r.ok).toBe(true);
  });

  it('tampered signature rejected', () => {
    const ts = Math.floor(Date.now() / 1000);
    let sig = buildSignature({ dataId: 'PAY-123', requestId: 'req-abc', ts });
    sig = sig.slice(0, -4) + '0000';
    const r = verifyMpWebhookSignature({
      signatureHeader: sig,
      requestIdHeader: 'req-abc',
      dataId: 'PAY-123',
      secret: SECRET,
    });
    expect(r.ok).toBe(false);
  });

  it('different dataId rejected (signature reuse attempt)', () => {
    const ts = Math.floor(Date.now() / 1000);
    const sig = buildSignature({ dataId: 'PAY-123', requestId: 'req-abc', ts });
    const r = verifyMpWebhookSignature({
      signatureHeader: sig,
      requestIdHeader: 'req-abc',
      dataId: 'PAY-999',
      secret: SECRET,
    });
    expect(r.ok).toBe(false);
  });

  it('wrong secret rejected', () => {
    const ts = Math.floor(Date.now() / 1000);
    const sig = buildSignature({ dataId: 'PAY-123', requestId: 'req-abc', ts });
    const r = verifyMpWebhookSignature({
      signatureHeader: sig,
      requestIdHeader: 'req-abc',
      dataId: 'PAY-123',
      secret: 'fake-wrong-secret',
    });
    expect(r.ok).toBe(false);
  });

  it('old timestamp rejected (anti-replay)', () => {
    const ts = Math.floor(Date.now() / 1000) - 700; // 700s ago > 600s window
    const sig = buildSignature({ dataId: 'PAY-123', requestId: 'req-abc', ts });
    const r = verifyMpWebhookSignature({
      signatureHeader: sig,
      requestIdHeader: 'req-abc',
      dataId: 'PAY-123',
      secret: SECRET,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/old/);
  });

  it('missing header rejected', () => {
    const r = verifyMpWebhookSignature({
      signatureHeader: undefined,
      requestIdHeader: 'req-abc',
      dataId: 'PAY-123',
      secret: SECRET,
    });
    expect(r.ok).toBe(false);
  });

  it('missing secret rejected', () => {
    const ts = Math.floor(Date.now() / 1000);
    const sig = buildSignature({ dataId: 'PAY-123', requestId: 'req-abc', ts });
    const r = verifyMpWebhookSignature({
      signatureHeader: sig,
      requestIdHeader: 'req-abc',
      dataId: 'PAY-123',
      secret: '',
    });
    expect(r.ok).toBe(false);
  });

  it('malformed signature header rejected', () => {
    const r = verifyMpWebhookSignature({
      signatureHeader: 'garbage',
      requestIdHeader: 'req-abc',
      dataId: 'PAY-123',
      secret: SECRET,
    });
    expect(r.ok).toBe(false);
  });
});

describe('verifyMpWebhookSignature (quality checklist)', () => {
  it('accepts a millisecond ts, which is what Mercado Pago sends', () => {
    const ts = Date.now();
    const sig = buildSignature({ dataId: '123', requestId: 'req-abc', ts });
    expect(verifyMpWebhookSignature({ signatureHeader: sig, requestIdHeader: 'req-abc', dataId: '123', secret: SECRET })).toEqual({ ok: true });
  });

  it('still rejects an old millisecond ts', () => {
    const ts = Date.now() - 700_000;
    const sig = buildSignature({ dataId: '123', requestId: 'req-abc', ts });
    const r = verifyMpWebhookSignature({ signatureHeader: sig, requestIdHeader: 'req-abc', dataId: '123', secret: SECRET });
    expect(r.ok).toBe(false);
  });

  it('lowercases an alphanumeric data.id before building the manifest', () => {
    const ts = Math.floor(Date.now() / 1000);
    const sig = buildSignature({ dataId: 'abc123', requestId: 'req-abc', ts });
    expect(verifyMpWebhookSignature({ signatureHeader: sig, requestIdHeader: 'req-abc', dataId: 'ABC123', secret: SECRET })).toEqual({ ok: true });
  });
});
