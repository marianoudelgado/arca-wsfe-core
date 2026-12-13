// Aritmetica de zona horaria propia: este paquete no tiene dependencias de
// runtime, asi que no importa una libreria de fechas.
//
// Limites de dia y mes en la zona horaria del comercio.
//
// Por que existe: los contenedores corren en UTC. Armar el dia con
// `new Date(now.getFullYear(), now.getMonth(), now.getDate())` toma la zona del
// SERVIDOR, asi que en Argentina (UTC-3) todo lo vendido despues de las 21:00
// caia en el dia siguiente: a esa hora ya es medianoche en UTC.

export const DEFAULT_TIMEZONE = 'America/Argentina/Buenos_Aires';

/** Diferencia entre la hora de pared en `tz` y UTC, para ese instante. */
function desfasajeMs(fecha: Date, tz: string): number {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const parte of fmt.formatToParts(fecha)) {
    if (parte.type !== 'literal') p[parte.type] = parte.value;
  }
  const comoSiFueraUTC = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second),
  );
  return comoSiFueraUTC - fecha.getTime();
}

/** Año, mes (0-11) y dia tal como se ven en `tz`. */
export function partesLocales(fecha: Date, tz: string) {
  const desplazada = new Date(fecha.getTime() + desfasajeMs(fecha, tz));
  return {
    year: desplazada.getUTCFullYear(),
    month: desplazada.getUTCMonth(),
    day: desplazada.getUTCDate(),
  };
}

/**
 * Instante UTC de la medianoche de un dia de calendario `tz`. Acepta dia 0 o
 * dia+1 (Date.UTC normaliza), asi que sirve tanto de limite inferior como de
 * superior exclusivo.
 * Se resuelve en dos pasos porque el desfasaje depende de la fecha: se estima,
 * se corrige, y si el horario de verano movio el resultado se usa el segundo.
 */
export function medianocheLocal(tz: string, year: number, month: number, day: number): Date {
  const tentativo = Date.UTC(year, month, day, 0, 0, 0);
  const off1 = desfasajeMs(new Date(tentativo), tz);
  const corregido = tentativo - off1;
  const off2 = desfasajeMs(new Date(corregido), tz);
  return new Date(off1 === off2 ? corregido : tentativo - off2);
}
