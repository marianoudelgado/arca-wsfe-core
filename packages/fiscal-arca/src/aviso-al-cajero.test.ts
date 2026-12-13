import { describe, expect, it } from 'vitest';
import { avisoParaElCajero } from './aviso-al-cajero.js';

// Un cajero no sabe que es un CAE, ni le importa. Lo unico que necesita
// saber, con el cliente todavia en el mostrador, es si el comprobante salio,
// si se esta arreglando solo, o si tiene que llamar a alguien.
function comprobante(extra: Record<string, unknown>) {
  return { status: 'pending_retry', retryLastError: null, receiptNumber: null, pointOfSale: 2, ...extra } as never;
}

describe('avisoParaElCajero: personalizacion de textos', () => {
  it('usa el nombre del sistema que le pasen, y un texto neutro si no le pasan ninguno', () => {
    const reintentando = comprobante({ retryLastError: 'Fecha de comprobante fuera de rango' });

    expect(avisoParaElCajero(reintentando).mensaje).toMatch(/El sistema lo reintenta solo/);
    expect(avisoParaElCajero(reintentando, 'Acme').mensaje).toMatch(/Acme lo reintenta solo/);
    expect(avisoParaElCajero(comprobante({ status: 'rejected' }), { billingScreen: 'Comprobantes' }).mensaje).toMatch(/en Comprobantes/);
  });
});

describe('avisoParaElCajero: las tres situaciones, en criollo', () => {
  it('todavia no hay comprobante: se esta emitiendo', () => {
    expect(avisoParaElCajero(null).estado).toBe('emitiendo');
  });

  it('salio: lo dice con el numero, no con el CAE', () => {
    const aviso = avisoParaElCajero(comprobante({ status: 'authorized', receiptNumber: 195, cae: '12345678901234' }));

    expect(aviso.estado).toBe('emitido');
    expect(aviso.mensaje).toContain('195');
  });

  it('lo estamos reintentando solo: el cajero no hace nada', () => {
    const aviso = avisoParaElCajero(comprobante({ retryLastError: 'Fecha de comprobante fuera de rango' }));

    expect(aviso.estado).toBe('reintentando');
    expect(aviso.mensaje).toMatch(/sol|autom/i);
  });

  it('ARCA no responde: se reintenta despues', () => {
    const aviso = avisoParaElCajero(comprobante({ retryLastError: 'La venta quedo registrada, pero ARCA no respondio a tiempo' }));

    expect(aviso.estado).toBe('arca_no_responde');
    expect(aviso.mensaje).toMatch(/ARCA/);
  });

  it('no se pudo: hay que revisarlo, y dice a quien avisarle', () => {
    const aviso = avisoParaElCajero(comprobante({ status: 'rejected' }));

    expect(aviso.estado).toBe('no_se_pudo');
    expect(aviso.mensaje).toMatch(/encargado|due/i);
  });

  it('ningun mensaje le habla al cajero de CAE ni de codigos de ARCA', () => {
    const todos = [
      avisoParaElCajero(null),
      avisoParaElCajero(comprobante({ status: 'authorized', receiptNumber: 195 })),
      avisoParaElCajero(comprobante({ retryLastError: 'ARCA no respondio' })),
      avisoParaElCajero(comprobante({ status: 'rejected' })),
    ];

    for (const aviso of todos) {
      expect(`${aviso.titulo} ${aviso.mensaje}`).not.toMatch(/\bCAE\b|\bWSFE\b|\bCbteFch\b|\b10\d{3}\b/);
    }
  });

  // El cobro ya ocurrio. El aviso informa; que la venta este guardada no
  // depende de que el comprobante salga.
  it('la venta nunca queda en duda: ningun aviso la pone en discusion', () => {
    expect(avisoParaElCajero(comprobante({ status: 'rejected' })).ventaRegistrada).toBe(true);
    expect(avisoParaElCajero(null).ventaRegistrada).toBe(true);
  });
});
