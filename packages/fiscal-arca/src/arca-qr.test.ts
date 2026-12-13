import { describe, expect, it } from 'vitest';
import { buildArcaQrPayload, buildArcaQrUrl } from './arca-qr.js';

describe('arca-qr', () => {
  it('builds the official QR payload for an authorized receipt', () => {
    expect(buildArcaQrPayload({
      receiptDate: '20260728',
      issuerCuit: '20-00000000-1',
      pointOfSale: 3,
      receiptType: 1,
      receiptNumber: 45,
      totalAmount: '1210.00',
      currencyId: 'PES',
      currencyRate: '1.000000',
      docType: 80,
      docNumber: '20-11111111-2',
      cae: '12345678901234',
    })).toEqual({
      ver: 1,
      fecha: '2026-07-28',
      cuit: 20000000001,
      ptoVta: 3,
      tipoCmp: 1,
      nroCmp: 45,
      importe: 1210,
      moneda: 'PES',
      ctz: 1,
      tipoDocRec: 80,
      nroDocRec: 20111111112,
      tipoCodAut: 'E',
      codAut: 12345678901234,
    });
  });

  it('builds the official URL with base64 JSON payload', () => {
    const url = buildArcaQrUrl({
      receiptDate: '20260728',
      issuerCuit: '20000000001',
      pointOfSale: 3,
      receiptType: 11,
      receiptNumber: 45,
      totalAmount: '1000.00',
      cae: '12345678901234',
    });

    const encoded = url.replace('https://www.arca.gob.ar/fe/qr/?p=', '');
    const decoded = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')) as Record<string, unknown>;

    expect(url).toMatch(/^https:\/\/www\.arca\.gob\.ar\/fe\/qr\/\?p=/);
    expect(decoded.tipoCmp).toBe(11);
    expect(decoded.moneda).toBe('PES');
    expect(decoded.tipoCodAut).toBe('E');
  });

  // El QR tiene que decir la misma fecha que se le declaro a ARCA (CbteFch).
  // Derivarla del instante de autorizacion en UTC la corria un dia entero
  // todas las noches despues de las 21:00 de Argentina.
  it('usa la fecha declarada a ARCA, no el dia UTC de la autorizacion', () => {
    expect(buildArcaQrPayload({
      receiptDate: '20260831',
      issuerCuit: '20000000001',
      pointOfSale: 2,
      receiptType: 6,
      receiptNumber: 195,
      totalAmount: '5000.00',
      cae: '12345678901234',
    }).fecha).toBe('2026-08-31');
  });
});
