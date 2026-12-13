import type { AfipRawMessage } from './fiscal-errors.js';
import { mapFiscalError } from './fiscal-errors.js';
import { fechaComprobanteAfip, formatFechaAfip } from './fecha-comprobante.js';
import { DEFAULT_TIMEZONE } from './tz.js';

// Reintento CORRECTIVO: la tercera categoria de rechazo.
//
// Hasta ahora un error de ARCA era reintentable (se reenvia igual y sale) o
// terminal (no sale nunca). Faltaba un caso intermedio: el pedido estaba mal
// armado POR QUIEN INTEGRA, reenviarlo identico fallaba para siempre, pero
// rearmarlo con el dato bien salia. Ni reintentable ni terminal: CORREGIBLE.
//
// La regla para entrar aca es una sola y es dura: la causa del rechazo tiene
// que ser un dato que la aplicacion computa y puede volver a computar bien sola. Todo
// lo que dependa de un dato que solo puede arreglar una persona (el CUIT que
// tipeo el cajero, la condicion de IVA del cliente, el alta del punto de venta)
// es terminal y va al humano, aunque reintentar fuera "gratis".

export type CampoCorregible = 'cbte_fch';

export interface Correccion {
  corregible: boolean;
  campo: CampoCorregible | null;
}

const NO_CORREGIBLE: Correccion = { corregible: false, campo: null };

// ARCA acepta CbteFch dentro de N±5 dias para concepto 1 (productos), y ademas
// no puede exceder el mes de N. Pedimos las DOS cosas: la lectura estricta nos
// hace parar mas seguido, y parar es el lado seguro — del otro lado hay una
// factura emitida en un periodo contable que no es el suyo.
export const VENTANA_DIAS = 5;

// Rechazos cuya causa es la fecha que armo la aplicacion. Es el unico campo que hoy
// sabemos recomputar bien: sale de la fecha de la operacion, que ya esta
// guardada y no depende de nadie.
//
// 10152 es el codigo con el que ARCA rechaza un comprobante cuya fecha se armo
// con el reloj UTC del servidor (por ejemplo, 20260901 para una venta del 31/08
// a las 21:15 hora argentina).
const CODIGOS_FECHA = new Set(['10152']);

// ARCA reusa y renumera codigos entre versiones del WS. El texto es respaldo,
// no fuente de verdad: exige nombrar la fecha DEL COMPROBANTE y un problema de
// rango. Un rechazo por fecha de servicio (concepto 2/3) no entra: este
// paquete arma concepto 1 (productos) y esos campos ni se mandan.
function esRechazoDeFecha(mensaje: AfipRawMessage) {
  const codigo = mensaje.code == null ? '' : String(mensaje.code);
  if (CODIGOS_FECHA.has(codigo)) return true;

  const texto = (mensaje.message || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  const hablaDeLaFechaDelComprobante = /fecha (del |de )?(comprobante|cbte)|cbtefch/.test(texto);
  const hablaDeRango = /rango|no puede exceder|anterior a|posterior a|fuera de/.test(texto);
  return hablaDeLaFechaDelComprobante && hablaDeRango;
}

/**
 * Clasifica un rechazo de ARCA (errores + observaciones juntos).
 *
 * Corregible solo si TODOS los mensajes lo son: un rechazo mixto tiene algo que
 * una persona tiene que mirar, y reintentar solo lo taparia.
 */
export function clasificarCorreccion(mensajes: AfipRawMessage[]): Correccion {
  if (mensajes.length === 0) return NO_CORREGIBLE;
  // Un mensaje ya clasificado como reintentable (500/501/502, 10016) no llega
  // por este camino, pero si llegara no deberia bloquear la correccion.
  const pendientes = mensajes.filter((mensaje) => !mapFiscalError(mensaje).retriable);
  if (pendientes.length === 0) return NO_CORREGIBLE;
  if (!pendientes.every(esRechazoDeFecha)) return NO_CORREGIBLE;
  return { corregible: true, campo: 'cbte_fch' };
}

/**
 * CbteFch con el que hay que rearmar el comprobante, y si ARCA todavia lo
 * acepta.
 *
 * La fecha correcta es la de la OPERACION, no la del reintento: el comprobante
 * documenta una venta que ya ocurrio. Se calcula con la misma funcion que usa
 * la emision normal, aplicada al instante de la venta.
 */
export function fechaDeReintento(
  ocurrioEn: Date,
  ahora: Date,
  tz: string = DEFAULT_TIMEZONE,
  // Fecha del ULTIMO comprobante autorizado en este punto de venta y tipo, tal
  // como la devuelve ARCA en FECompUltimoAutorizado (AAAAMMDD).
  //
  // POR QUE EXISTE ESTE PARAMETRO: ARCA tiene una
  // tercera regla que es facil no mirar — la fecha de un comprobante NO
  // PUEDE SER ANTERIOR a la del ultimo autorizado de esa secuencia. Una venta
  // del 08/09 facturada el 09/09, despues de que ese dia ya salieron
  // comprobantes fechados 09/09, se rechaza con el error 10016. La ventana de
  // +-5 dias y el mismo mes daban admisible, asi que nada lo detectaba, y cada
  // reintento rearmaba la MISMA fecha: el comprobante quedaba trabado para
  // siempre.
  cbteFchUltimoAutorizado?: string | null,
) {
  const deLaVenta = fechaComprobanteAfip(ocurrioEn, tz);
  // Se corre a la fecha del ultimo autorizado, que es la MAS TEMPRANA que ARCA
  // todavia acepta. Nunca a hoy porque si: correrla de mas mueve la operacion
  // mas lejos de su fecha real sin necesidad.
  const piso = esFechaAfip(cbteFchUltimoAutorizado) ? cbteFchUltimoAutorizado! : null;
  const corrida = piso != null && piso > deLaVenta;
  const cbteFch = corrida ? piso! : deLaVenta;
  // El dia N de ARCA es el argentino: la ventana se mide contra su reloj.
  const hoy = formatFechaAfip(ahora, DEFAULT_TIMEZONE);
  // La admisibilidad se mide contra la fecha REAL DE LA VENTA, no contra la ya
  // corrida: si se midiera contra el piso, correr la fecha se auto-aprobaria
  // siempre y el guard que manda al humano no dispararia nunca. Lo que hay que
  // preguntarse es si la operacion sigue siendo de un periodo que ARCA acepta,
  // no si la fecha que acabamos de fabricar lo es.
  const dias = Math.abs(diasEntre(deLaVenta, hoy));
  const mismoMes = deLaVenta.slice(0, 6) === hoy.slice(0, 6);
  const admisible = dias <= VENTANA_DIAS && mismoMes;

  return {
    cbteFch,
    /** La fecha se movio adelante para respetar el ultimo autorizado de ARCA. */
    corrida,
    /** La fecha real de la operacion, aunque el comprobante salga con otra. */
    cbteFchDeLaVenta: deLaVenta,
    admisible,
    motivo: admisible
      ? null
      : `El comprobante corresponde al ${formatoLegible(deLaVenta)} y ARCA ya no acepta esa fecha. Emitirlo con la fecha de hoy cambia el periodo de la operacion: lo tiene que revisar una persona con su contador.`,
  };
}

/** AAAAMMDD y nada mas: ARCA devuelve 0 cuando el punto de venta no emitio aun. */
function esFechaAfip(valor: string | null | undefined): valor is string {
  return typeof valor === 'string' && /^\d{8}$/.test(valor);
}

function diasEntre(desde: string, hasta: string) {
  const aUtc = (valor: string) => Date.UTC(
    Number(valor.slice(0, 4)),
    Number(valor.slice(4, 6)) - 1,
    Number(valor.slice(6, 8)),
  );
  return Math.round((aUtc(hasta) - aUtc(desde)) / 86400000);
}

function formatoLegible(cbteFch: string) {
  return `${cbteFch.slice(6, 8)}/${cbteFch.slice(4, 6)}/${cbteFch.slice(0, 4)}`;
}
