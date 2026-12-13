import { describe, expect, it } from 'vitest';
import { clasificarCorreccion, fechaDeReintento, VENTANA_DIAS } from './reintento-correctivo.js';

const ARG = 'America/Argentina/Buenos_Aires';

// El caso real: una venta del 31/08/2026 a las 21:15 (hora argentina). El
// servidor corria en UTC, se mando CbteFch 20260901 y ARCA rechazo con la
// observacion 10152. Lo que hace falta es que ESE rechazo se pueda corregir y
// reintentar, en vez de quedar rechazado para siempre.
describe('clasificarCorreccion: que rechazos se pueden arreglar solos', () => {
  it('la fecha del comprobante es corregible: se puede recalcular', () => {
    expect(clasificarCorreccion([{ code: '10152', message: 'Fecha de comprobante fuera de rango' }]))
      .toEqual({ corregible: true, campo: 'cbte_fch' });
  });

  it('tambien la reconoce por texto cuando ARCA cambia el codigo', () => {
    expect(clasificarCorreccion([
      { code: '10999', message: 'La fecha del comprobante no puede exceder el mes de proceso' },
    ])).toEqual({ corregible: true, campo: 'cbte_fch' });
  });

  // Estos dependen de un dato que solo puede arreglar una persona. Recomputar
  // no los cambia: reintentar seria pegarle a ARCA con lo mismo para siempre.
  it.each([
    ['10015', 'Documento del cliente invalido'],
    ['10013', 'Factura A requiere CUIT'],
    ['10242', 'CondicionIVAReceptorId obligatorio'],
    ['10000', 'CUIT emisor con inconvenientes'],
    ['10005', 'Punto de venta no habilitado'],
    ['10023', 'Suma de importes IVA distinta'],
  ])('%s NO es corregible: el dato lo corrige una persona', (code, message) => {
    expect(clasificarCorreccion([{ code, message }])).toEqual({ corregible: false, campo: null });
  });

  it('un rechazo mixto no es corregible: queda el que necesita una persona', () => {
    expect(clasificarCorreccion([
      { code: '10152', message: 'Fecha fuera de rango' },
      { code: '10015', message: 'Documento del cliente invalido' },
    ])).toEqual({ corregible: false, campo: null });
  });

  it('sin mensajes no hay nada que corregir', () => {
    expect(clasificarCorreccion([])).toEqual({ corregible: false, campo: null });
  });
});

// La fecha correcta de un comprobante es el dia en que ocurrio la operacion,
// no el dia del reintento. ARCA solo la acepta dentro de su ventana; fuera de
// ella, facturar una operacion de agosto en septiembre es una decision
// contable y la toma una persona.
describe('fechaDeReintento: la cota dura', () => {
  const venta = new Date('2026-09-01T00:15:00.000Z'); // 31/08 21:15 en Argentina

  it('el mismo dia se corrige a la fecha real de la venta', () => {
    const r = fechaDeReintento(venta, new Date('2026-09-01T00:20:00.000Z'), ARG);

    expect(r.cbteFch).toBe('20260831');
    expect(r.admisible).toBe(true);
  });

  it('seis dias despues NO se reintenta: se paso la ventana de ARCA', () => {
    const r = fechaDeReintento(venta, new Date('2026-09-06T18:00:00.000Z'), ARG);

    expect(r.cbteFch).toBe('20260831');
    expect(r.admisible).toBe(false);
    expect(r.motivo).toMatch(/persona|contador|revis/i);
  });

  // El mismo caso al dia siguiente: un dia de distancia, pero cruza
  // el mes. ARCA no lo acepta y ademas es un cierre contable.
  it('al dia siguiente, si cruza el mes, tampoco se reintenta', () => {
    const r = fechaDeReintento(venta, new Date('2026-09-01T18:00:00.000Z'), ARG);

    expect(r.cbteFch).toBe('20260831');
    expect(r.admisible).toBe(false);
  });

  it(`dentro del mes y a ${VENTANA_DIAS} dias todavia entra`, () => {
    const compra = new Date('2026-09-02T15:00:00.000Z'); // 02/09 en Argentina
    const r = fechaDeReintento(compra, new Date('2026-09-07T15:00:00.000Z'), ARG);

    expect(r.cbteFch).toBe('20260902');
    expect(r.admisible).toBe(true);
  });

  it('la ventana se mide contra el dia de ARCA, no contra el del comercio', () => {
    // 01/09 02:15 en Madrid es todavia 31/08 en Argentina: el dia de la
    // operacion para ARCA es el argentino.
    const r = fechaDeReintento(venta, new Date('2026-09-01T00:20:00.000Z'), 'Europe/Madrid');

    expect(r.cbteFch).toBe('20260831');
    expect(r.admisible).toBe(true);
  });
});
