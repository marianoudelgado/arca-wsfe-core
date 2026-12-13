import { applyFiscalTexts, mapFiscalError } from './fiscal-errors.js';
import type { FiscalTextOptions } from './fiscal-errors.js';

// Lo que ve el CAJERO, en el momento del cobro y con el cliente enfrente.
//
// Por que existe: un comprobante rechazado en silencio puede pasar dias sin
// que nadie se entere, porque la pantalla de cobro no dice una palabra cuando
// la emision falla. Un fallo de plata que no se ve cuando pasa deja de ser un
// problema y se convierte en un incidente.
//
// El vocabulario es el del mostrador: nada de CAE, ni de codigos de ARCA, ni de
// "pending_retry". Tres situaciones y que hacer con cada una.

export type EstadoParaElCajero =
  | 'emitiendo'
  | 'emitido'
  | 'reintentando'
  | 'arca_no_responde'
  | 'no_se_pudo';

export interface AvisoParaElCajero {
  estado: EstadoParaElCajero;
  titulo: string;
  mensaje: string;
  /**
   * Siempre true. Esta aca porque es lo primero que necesita saber quien esta
   * atendiendo: el cobro YA ocurrio y la venta esta guardada. El comprobante es
   * otro tramite, y su resultado no pone la venta en discusion.
   */
  ventaRegistrada: true;
}

// Solo los 3 campos que esta funcion necesita de un comprobante guardado (una
// fila real suele tener muchos mas: CAE, totales, request/response de ARCA).
export interface FiscalReceiptForCashier {
  status: string;
  receiptNumber: number | null;
  retryLastError: string | null;
}

type Receipt = FiscalReceiptForCashier;

export function avisoParaElCajero(
  receipt: Receipt | null,
  options: string | FiscalTextOptions = {},
): AvisoParaElCajero {
  if (!receipt) {
    return {
      estado: 'emitiendo',
      titulo: 'Emitiendo el comprobante',
      mensaje: 'Esperá unos segundos.',
      ventaRegistrada: true,
    };
  }

  if (receipt.status === 'authorized') {
    return {
      estado: 'emitido',
      titulo: 'Comprobante emitido',
      mensaje: `Salió el comprobante N° ${receipt.receiptNumber ?? ''}`.trim(),
      ventaRegistrada: true,
    };
  }

  if (receipt.status === 'pending_retry') {
    // El unico corte que le importa al mostrador: si el problema es que ARCA no
    // esta contestando, no hay nada que arreglar y puede tardar. Si es otra
    // cosa, la aplicacion lo esta rearmando ahora.
    const arcaCaido = receipt.retryLastError
      && mapFiscalError(receipt.retryLastError, options).category === 'service_unavailable';
    if (arcaCaido) {
      return {
        estado: 'arca_no_responde',
        titulo: 'ARCA no está respondiendo',
        mensaje: 'La venta ya está guardada. El comprobante se emite solo cuando ARCA vuelva; podés seguir cobrando.',
        ventaRegistrada: true,
      };
    }
    return {
      estado: 'reintentando',
      titulo: 'Estamos reintentando el comprobante',
      mensaje: applyFiscalTexts('La venta ya está guardada. {Brand} lo reintenta solo, no hace falta que hagas nada.', options),
      ventaRegistrada: true,
    };
  }

  return {
    estado: 'no_se_pudo',
    titulo: 'No se pudo emitir el comprobante',
    mensaje: applyFiscalTexts('La venta ya está guardada. Avisale al encargado para que lo revise en {billing}.', options),
    ventaRegistrada: true,
  };
}
