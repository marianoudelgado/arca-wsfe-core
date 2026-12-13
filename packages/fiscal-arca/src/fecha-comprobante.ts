import { DEFAULT_TIMEZONE, medianocheLocal, partesLocales } from './tz.js';

// Fechas de comprobante en el formato AAAAMMDD que pide ARCA.
//
// Por que existe: los contenedores corren en UTC, asi que `toISOString()` arma
// el dia del SERVIDOR. Despues de las 21:00 de Argentina eso ya es el dia
// siguiente: una venta del 31/08 a las 21:15 (hora argentina) saldria con
// 20260901, un mes distinto al suyo, y ARCA la rechaza (obs. 10152).

// ARCA opera en hora argentina: su dia N sale de este reloj, no del comercio.
const TZ_ARCA = DEFAULT_TIMEZONE;

function armar({ year, month, day }: { year: number; month: number; day: number }) {
  return `${year}${String(month + 1).padStart(2, '0')}${String(day).padStart(2, '0')}`;
}

/** Dia de calendario de `fecha` visto en `tz`, en formato AAAAMMDD. */
export function formatFechaAfip(fecha: Date, tz: string = DEFAULT_TIMEZONE): string {
  return armar(partesLocales(fecha, tz));
}

/**
 * CbteFch: la fecha que se declara a ARCA.
 *
 * Manda el dia del COMERCIO, que es el que el comprobante dice y el que el
 * comerciante ve en su reloj. ARCA tolera N±5 dias respecto de su propio dia N,
 * asi que un desfasaje de horas no molesta.
 *
 * El unico borde duro es el mes: para concepto 1 (productos) CbteFch no puede
 * exceder el mes de N. Un comercio en otra zona horaria puede haber empezado un
 * mes que en Argentina todavia no arranco (o al reves); ahi el dia del comercio
 * seria un rechazo seguro, y se cede al dia argentino. Para un comercio
 * argentino ambos coinciden siempre y esta rama nunca corre.
 */
export function fechaComprobanteAfip(ahora: Date, tz: string = DEFAULT_TIMEZONE): string {
  const comercio = partesLocales(ahora, tz);
  const arca = partesLocales(ahora, TZ_ARCA);
  const mismoMes = comercio.year === arca.year && comercio.month === arca.month;
  return armar(mismoMes ? comercio : arca);
}

/**
 * AAAAMMDD de ARCA -> instante. Se ancla a la medianoche ARGENTINA porque son
 * fechas de calendario emitidas por ARCA (p. ej. CAEFchVto): anclarlas a la
 * medianoche UTC las muestra un dia antes en el ticket del comercio.
 */
export function parseFechaAfip(valor: string | undefined): Date | null {
  if (!valor || !/^\d{8}$/.test(valor)) return null;
  const year = Number(valor.slice(0, 4));
  const month = Number(valor.slice(4, 6));
  const day = Number(valor.slice(6, 8));
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const fecha = medianocheLocal(TZ_ARCA, year, month - 1, day);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

/**
 * Limites del filtro AAAA-MM-DD del listado de comprobantes, en la zona del
 * comercio. Armarlos en UTC dejaba afuera todo lo emitido despues de las 21:00
 * del dia pedido y metia adentro la noche del dia anterior.
 * `hasta` es inclusivo porque el listado filtra con <=.
 */
export function rangoDeComprobantes(desde: string | undefined, hasta: string | undefined, tz: string) {
  const medianocheDe = (valor: string, corrimientoDeDias: number) => {
    const [year, month, day] = valor.split('-').map(Number);
    return medianocheLocal(tz, year, month - 1, day + corrimientoDeDias);
  };
  return {
    desde: desde ? medianocheDe(desde, 0) : undefined,
    // Medianoche del dia siguiente menos 1 ms: el ultimo instante del dia local.
    hasta: hasta ? new Date(medianocheDe(hasta, 1).getTime() - 1) : undefined,
  };
}
