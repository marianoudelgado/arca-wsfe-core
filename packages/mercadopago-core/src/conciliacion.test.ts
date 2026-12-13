import { describe, it, expect } from 'vitest';
import { conciliarPagos, inicioDelDia, montoCoincide, VENTANA_DESPUES_MS } from './conciliacion.js';

// Confirmar que la plata que el cliente dice haber mandado ENTRO. El fraude
// clasico de mostrador: muestran la pantalla del celular, se van, y la
// transferencia nunca llego. O peor: llego UNA y la muestran en dos compras.
const t0 = new Date('2026-09-18T14:00:00Z');
const min = (n: number) => new Date(t0.getTime() + n * 60000);
const ahora = min(240);

const venta = (id: string, total: string, at = t0) => ({ id, total, at });
const pago = (id: string, amount: number, approvedAt: Date, payerDoc = '20222222223') => ({
  id, amount, approvedAt, payerDocType: 'CUIT', payerDocNumber: payerDoc,
});

describe('conciliarPagos', () => {
  it('EL CASO FELIZ: una venta por transferencia y un pago igual, minutos despues', () => {
    const r = conciliarPagos([venta('v1', '1500.00')], [pago('p1', 1500, min(2))], { ahora });
    expect(r).toEqual([{ saleId: 'v1', status: 'confirmed', paymentId: 'p1', amount: 1500, approvedAt: min(2), payerDocType: 'CUIT', payerDocNumber: '20222222223' }]);
  });

  it('EL FRAUDE: un solo pago real no confirma dos ventas del mismo monto (ni siquiera la primera)', () => {
    const r = conciliarPagos(
      [venta('v1', '1500.00', min(0)), venta('v2', '1500.00', min(5))],
      [pago('p1', 1500, min(1))],
      { ahora },
    );
    // Si gana la primera y era la de la otra venta, el pago queda tomado y la
    // correcta no se puede vincular: ninguna confirma, se vincula a mano.
    expect(r.map((x) => [x.saleId, x.status, x.paymentId])).toEqual([
      ['v1', 'not_found', undefined],
      ['v2', 'not_found', undefined],
    ]);
  });

  it('un pago que dos ventas pueden tomar no confirma ninguna, aunque una tenga un solo candidato', () => {
    // v1 solo ve p1; v2 (mas tarde) ve p1 y p2. p1 esta en disputa.
    const r = conciliarPagos(
      [venta('v1', '1500.00', min(0)), venta('v2', '1500.00', min(120))],
      [pago('p1', 1500, min(1)), pago('p2', 1500, min(200))],
      { ahora: min(400) },
    );
    expect(r.every((x) => x.status === 'not_found' && x.paymentId === undefined)).toBe(true);
  });

  it('dos ventas pendientes del mismo monto con la ventana abierta quedan pendientes, sin confirmar', () => {
    const r = conciliarPagos(
      [venta('v1', '1500.00', min(0)), venta('v2', '1500.00', min(5))],
      [pago('p1', 1500, min(1))],
      { ahora: min(10) },
    );
    expect(r.map((x) => x.status)).toEqual(['pending', 'pending']);
  });

  it('ventas de montos distintos no compiten: cada una confirma con el suyo', () => {
    const r = conciliarPagos(
      [venta('v1', '1500.00', min(0)), venta('v2', '900.00', min(5))],
      [pago('p1', 1500, min(1)), pago('p2', 900, min(6))],
      { ahora },
    );
    expect(r.map((x) => [x.saleId, x.status, x.paymentId])).toEqual([
      ['v1', 'confirmed', 'p1'],
      ['v2', 'confirmed', 'p2'],
    ]);
  });

  it('dos pagos del mismo monto en la ventana son ambiguos: no confirma ninguna venta', () => {
    const r = conciliarPagos(
      [venta('v1', '1500.00', min(0)), venta('v2', '1500.00', min(10))],
      [pago('p1', 1500, min(1)), pago('p2', 1500, min(11))],
      { ahora },
    );
    expect(r.map((x) => [x.saleId, x.status, x.paymentId])).toEqual([
      ['v1', 'not_found', undefined],
      ['v2', 'not_found', undefined],
    ]);
  });

  it('un pago ya usado en una corrida anterior no vuelve a confirmar nada', () => {
    const r = conciliarPagos([venta('v9', '1500.00')], [pago('p1', 1500, min(1))], { ahora, pagosYaUsados: new Set(['p1']) });
    expect(r[0].status).toBe('not_found');
  });

  it('el neto acreditado viaja con el veredicto pero no confirma una venta por ese neto', () => {
    const r = conciliarPagos(
      [venta('v1', '1500.00'), venta('v2', '1455.00')],
      [{ ...pago('p1', 1500, min(2)), netAmount: 1455 }],
      { ahora },
    );
    expect(r.find((x) => x.saleId === 'v1')).toMatchObject({ status: 'confirmed', amount: 1500, netAmount: 1455 });
    expect(r.find((x) => x.saleId === 'v2')?.status).toBe('not_found');
  });

  it('el monto tiene que ser EXACTO al centavo', () => {
    expect(conciliarPagos([venta('v1', '1500.00')], [pago('p1', 1500.01, min(1))], { ahora })[0].status).toBe('not_found');
    expect(conciliarPagos([venta('v1', '1500.50')], [pago('p1', 1500.5, min(1))], { ahora })[0].status).toBe('confirmed');
  });

  it('venta cargada 9 h despues del pago, el mismo dia (caso $450 del 30/10): confirma', () => {
    // Pago 12:52 y venta cargada 22:05, hora Argentina (UTC-3).
    const v = venta('v450', '450.00', new Date('2026-10-31T01:05:00Z'));
    const p = pago('p450', 450, new Date('2026-10-30T15:52:00Z'));
    const r = conciliarPagos([v], [p], { ahora: new Date('2026-10-31T09:00:00Z') });
    expect(r[0]).toMatchObject({ status: 'confirmed', paymentId: 'p450' });
  });

  it('un pago del dia anterior no confirma una venta cargada al dia siguiente', () => {
    // Pago 30/10 18:00 y venta 31/10 10:00, hora Argentina.
    const r = conciliarPagos(
      [venta('v1', '450.00', new Date('2026-10-31T13:00:00Z'))],
      [pago('p1', 450, new Date('2026-10-30T21:00:00Z'))],
      { ahora: new Date('2026-10-31T20:00:00Z') },
    );
    expect(r[0].status).toBe('not_found');
  });

  it('una venta apenas pasada la medianoche conserva los 30 min hacia atras', () => {
    // Venta 00:10 del 31/10 y pago 23:50 del 30/10, hora Argentina.
    const r = conciliarPagos(
      [venta('v1', '800.00', new Date('2026-10-31T03:10:00Z'))],
      [pago('p1', 800, new Date('2026-10-31T02:50:00Z'))],
      { ahora: new Date('2026-10-31T09:00:00Z') },
    );
    expect(r[0].status).toBe('confirmed');
    expect(conciliarPagos(
      [venta('v1', '800.00', new Date('2026-10-31T03:10:00Z'))],
      [pago('p1', 800, new Date('2026-10-31T02:30:00Z'))], // 40 min antes, otro dia
      { ahora: new Date('2026-10-31T09:00:00Z') },
    )[0].status).toBe('not_found');
  });

  it('inicioDelDia usa la hora de Argentina, no la de UTC', () => {
    // 31/10 01:05Z es 30/10 22:05 en Argentina: el dia arranca el 30/10 03:00Z.
    expect(inicioDelDia(new Date('2026-10-31T01:05:00Z')).toISOString()).toBe('2026-10-30T03:00:00.000Z');
    expect(inicioDelDia(new Date('2026-10-31T03:00:00Z')).toISOString()).toBe('2026-10-31T03:00:00.000Z');
  });

  it('y puede transferir DESPUES, dentro de la ventana; fuera de ella no cuenta', () => {
    expect(conciliarPagos([venta('v1', '800.00')], [pago('p1', 800, new Date(t0.getTime() + VENTANA_DESPUES_MS - 1000))], { ahora })[0].status).toBe('confirmed');
    expect(conciliarPagos([venta('v1', '800.00')], [pago('p1', 800, new Date(t0.getTime() + VENTANA_DESPUES_MS + 60000))], { ahora })[0].status).toBe('not_found');
  });

  it('una venta reciente sin pago todavia es PENDIENTE, no "no encontrado": el cliente puede estar transfiriendo', () => {
    const r = conciliarPagos([venta('v1', '800.00', min(0))], [], { ahora: min(20) });
    expect(r[0].status).toBe('pending');
  });

  it('pasada la ventana sin pago, ya es "no encontrado"', () => {
    const r = conciliarPagos([venta('v1', '800.00', min(0))], [], { ahora: new Date(t0.getTime() + VENTANA_DESPUES_MS + 60000) });
    expect(r[0].status).toBe('not_found');
  });

  it('un pago ya usado por otra venta no cuenta para la ambiguedad: el que queda libre confirma', () => {
    const r = conciliarPagos([venta('v1', '1500.00', min(10))], [pago('usado', 1500, min(0)), pago('libre', 1500, min(12))], { ahora, pagosYaUsados: new Set(['usado']) });
    expect(r[0]).toMatchObject({ status: 'confirmed', paymentId: 'libre' });
  });

  it('montoCoincide compara al centavo', () => {
    expect(montoCoincide('450.00', 450)).toBe(true);
    expect(montoCoincide('450.00', 450.01)).toBe(false);
  });

  it('un pago no aprobado no cuenta aunque coincida', () => {
    const r = conciliarPagos([venta('v1', '1500.00')], [{ ...pago('p1', 1500, min(1)), approved: false }], { ahora });
    expect(r[0].status).toBe('not_found');
  });
});
