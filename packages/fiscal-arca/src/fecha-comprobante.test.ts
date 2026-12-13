import { describe, expect, it } from 'vitest';
import { fechaComprobanteAfip, formatFechaAfip, parseFechaAfip } from './fecha-comprobante.js';

const ARG = 'America/Argentina/Buenos_Aires';

// Un servidor tipico corre en UTC: si el test corriera con otra zona del
// proceso, el rojo del bug original se escaparia.
describe('el reloj del proceso no decide la fecha del comprobante', () => {
  it('corre en UTC, como un servidor tipico', () => {
    expect(new Date('2026-09-01T00:15:00.000Z').getHours()).toBe(0);
  });
});

describe('fechaComprobanteAfip', () => {
  // El caso exacto que ARCA rechaza cuando el servidor corre en UTC:
  // 31/08/2026 21:15 en Argentina ya es 01/09 en UTC, y para concepto 1 la
  // fecha no puede salirse del mes de ARCA.
  it('a las 21:15 del ultimo dia de agosto manda 20260831, no 20260901', () => {
    expect(fechaComprobanteAfip(new Date('2026-09-01T00:15:00.000Z'), ARG)).toBe('20260831');
  });

  it('mantiene el ultimo dia del mes en meses de 30, de 31 y en febrero', () => {
    expect(fechaComprobanteAfip(new Date('2026-10-01T00:05:00.000Z'), ARG)).toBe('20260930');
    expect(fechaComprobanteAfip(new Date('2026-11-01T02:59:00.000Z'), ARG)).toBe('20261031');
    expect(fechaComprobanteAfip(new Date('2026-03-01T01:00:00.000Z'), ARG)).toBe('20260228');
  });

  it('no adelanta el año en la noche del 31 de diciembre', () => {
    expect(fechaComprobanteAfip(new Date('2027-01-01T00:30:00.000Z'), ARG)).toBe('20261231');
  });

  it('a las 10 de la mañana no cambia nada', () => {
    expect(fechaComprobanteAfip(new Date('2026-08-31T13:00:00.000Z'), ARG)).toBe('20260831');
    expect(fechaComprobanteAfip(new Date('2026-09-15T13:00:00.000Z'), ARG)).toBe('20260915');
  });

  it('respeta el dia del comercio cuando difiere del de ARCA dentro del mismo mes', () => {
    // Madrid (UTC+2 en verano): 15/09 01:00 alla, 14/09 20:00 en Argentina.
    // ARCA tolera N±5 dias, asi que gana el dia del comercio.
    expect(fechaComprobanteAfip(new Date('2026-09-14T23:00:00.000Z'), 'Europe/Madrid')).toBe('20260915');
  });

  it('cede ante ARCA cuando el dia del comercio cae en otro mes', () => {
    // Misma hora, pero fin de mes: 01/10 en Madrid contra 30/09 en Argentina.
    // Mandar 20261001 seria el rechazo 10152; se manda el dia argentino.
    expect(fechaComprobanteAfip(new Date('2026-09-30T23:00:00.000Z'), 'Europe/Madrid')).toBe('20260930');
  });
});

describe('formatFechaAfip', () => {
  it('usa el dia local del comercio, no el del contenedor', () => {
    expect(formatFechaAfip(new Date('2026-09-01T00:15:00.000Z'), ARG)).toBe('20260831');
    expect(formatFechaAfip(new Date('2026-09-01T15:00:00.000Z'), ARG)).toBe('20260901');
  });
});

describe('parseFechaAfip', () => {
  it('ubica el vencimiento del CAE en la medianoche argentina, no en la UTC', () => {
    // ARCA informa 20260807: guardarlo como medianoche UTC lo hace ver como
    // el 06/08 21:00 en el ticket del comercio, un dia antes de lo real.
    expect(parseFechaAfip('20260807')?.toISOString()).toBe('2026-08-07T03:00:00.000Z');
  });

  it('descarta valores que no son AAAAMMDD', () => {
    expect(parseFechaAfip(undefined)).toBeNull();
    expect(parseFechaAfip('2026-08-07')).toBeNull();
  });
});
