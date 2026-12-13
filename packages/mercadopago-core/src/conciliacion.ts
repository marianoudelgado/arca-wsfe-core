// Cruce puro entre ventas cobradas "por transferencia / MercadoPago" y los pagos
// que de verdad entraron a la cuenta de Mercado Pago del comercio.
//
// PARA QUE: el fraude clasico de mostrador. El cliente muestra la pantalla del
// celular con la transferencia "hecha", se va, y la plata nunca llega. O llega
// UNA vez y la misma pantalla sirve para dos compras. El comerciante se entera
// a fin de mes, si se entera.
//
// La regla de oro es la segunda: UN PAGO REAL CONFIRMA UNA SOLA VENTA. Un pago
// que ya confirmo algo (en esta corrida o en una anterior) no vuelve a usarse.
//
// La ventana va desde el inicio del dia de la venta (hora Argentina) hasta 3 h
// despues. Solo confirma si hay UN unico pago libre con ese monto en la
// ventana y ninguna otra venta pendiente puede tomarlo; si no, no adivina: el
// comercio lo vincula a mano.
//
// Sin acceso a la base ni a la red: recibe listas y devuelve veredictos, asi se
// prueba con fechas fijas. Quien lo llama trae los pagos de la API de Mercado
// Pago (GET /v1/payments/search, que incluye las transferencias entrantes por
// CVU como operation_type "account_fund") y persiste el resultado.

export const VENTANA_ANTES_MS = 30 * 60000;   // margen minimo hacia atras (cubre una venta cargada apenas pasada la medianoche)
export const VENTANA_DESPUES_MS = 3 * 3600000; // el cajero registro y el cliente "lo manda ahora"
/** Zona del dia comercial: la ventana hacia atras llega hasta el inicio del MISMO dia de la venta. */
export const ZONA_DIA_COMERCIAL = 'America/Argentina/Buenos_Aires';

/**
 * Inicio (00:00) del dia calendario de `at` en `timeZone`, como instante UTC.
 * Sin dependencias: Intl da la hora local y de ahi sale el offset.
 */
export function inicioDelDia(at: Date, timeZone = ZONA_DIA_COMERCIAL): Date {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  const localComoUtc = Date.UTC(
    Number(partes.year), Number(partes.month) - 1, Number(partes.day),
    Number(partes.hour), Number(partes.minute), Number(partes.second),
  );
  const offsetMs = localComoUtc - Math.floor(at.getTime() / 1000) * 1000;
  return new Date(Date.UTC(Number(partes.year), Number(partes.month) - 1, Number(partes.day)) - offsetMs);
}

/**
 * Desde cuando puede haber entrado el pago de una venta: el inicio del mismo
 * dia (hora Argentina) o 30 min antes, lo que sea mas temprano. Cubre al
 * comercio que carga las ventas tarde, en tanda a la noche.
 */
export function inicioVentana(at: Date): Date {
  return new Date(Math.min(inicioDelDia(at).getTime(), at.getTime() - VENTANA_ANTES_MS));
}

export type EstadoConciliacion = 'confirmed' | 'not_found' | 'pending';

export interface VentaAConciliar {
  id: string;
  /** Total tal como esta en la base (string decimal con dos decimales). */
  total: string;
  /** Momento real del cobro (si la venta se cargo despues, el momento en que se cobro, no el de carga). */
  at: Date;
}

export interface PagoRecibido {
  id: string;
  /**
   * Lo que pagó el comprador (bruto): el total de la venta. Nunca el neto
   * acreditado después de comisión o de Ingresos Brutos.
   */
  amount: number;
  /**
   * Neto acreditado en Mercado Pago, si se conoce. No participa del cruce:
   * viaja en el veredicto para quien quiera informar "cuánto entró".
   */
  netAmount?: number | null;
  approvedAt: Date;
  /** Default true: quien lo llama filtra por aprobados, pero un rechazado que se cuele no confirma nada. */
  approved?: boolean;
  payerDocType?: string | null;
  payerDocNumber?: string | null;
}

export interface Veredicto {
  saleId: string;
  status: EstadoConciliacion;
  paymentId?: string;
  /** Bruto con el que matcheó (lo que pagó el comprador). */
  amount?: number;
  /** Neto acreditado, si el pago lo traía. No es el monto de la factura. */
  netAmount?: number | null;
  approvedAt?: Date;
  payerDocType?: string | null;
  payerDocNumber?: string | null;
}

export function conciliarPagos(
  ventas: VentaAConciliar[],
  pagos: PagoRecibido[],
  opts: { ahora: Date; pagosYaUsados?: ReadonlySet<string> },
): Veredicto[] {
  const usados = opts.pagosYaUsados ?? new Set<string>();
  const candidatos = pagos.filter((p) => p.approved !== false && !usados.has(p.id));

  const ordenadas = [...ventas].sort((a, b) => a.at.getTime() - b.at.getTime());

  // Todos los pagos libres del mismo monto dentro de la ventana de cada venta.
  const delMontoPorVenta = new Map(ordenadas.map((venta) => {
    const totalCentavos = aCentavos(venta.total);
    const desde = inicioVentana(venta.at).getTime();
    const hasta = venta.at.getTime() + VENTANA_DESPUES_MS;
    return [venta.id, candidatos.filter((pago) => {
      if (Math.round(pago.amount * 100) !== totalCentavos) return false;
      const t = pago.approvedAt.getTime();
      return t >= desde && t <= hasta;
    })];
  }));

  // Cuantas ventas de esta corrida pueden tomar cada pago. Si dos ventas
  // pueden tomar el MISMO pago, no se adivina de cual es: ninguna confirma con
  // el, queda para vincular a mano. Confirmar la equivocada bloquea a la otra
  // (el pago ya esta usado) y hay que desvincularlo a mano.
  const ventasPorPago = new Map<string, number>();
  for (const delMonto of delMontoPorVenta.values()) {
    for (const pago of delMonto) ventasPorPago.set(pago.id, (ventasPorPago.get(pago.id) ?? 0) + 1);
  }

  return ordenadas.map((venta) => {
    const hasta = venta.at.getTime() + VENTANA_DESPUES_MS;
    // Con una ventana de un dia entero, dos pagos iguales tambien son
    // ambiguos: se confirma solo con UN pago que ninguna otra venta pueda tomar.
    const delMonto = delMontoPorVenta.get(venta.id) ?? [];
    const mejor = delMonto.length === 1 && ventasPorPago.get(delMonto[0].id) === 1 ? delMonto[0] : undefined;

    if (mejor) {
      return {
        saleId: venta.id, status: 'confirmed', paymentId: mejor.id, amount: mejor.amount,
        ...(mejor.netAmount != null ? { netAmount: mejor.netAmount } : {}),
        approvedAt: mejor.approvedAt, payerDocType: mejor.payerDocType ?? null, payerDocNumber: mejor.payerDocNumber ?? null,
      };
    }
    // Mientras la ventana siga abierta, "todavia no" no es "no": el cliente
    // puede estar transfiriendo en este momento.
    const ventanaAbierta = opts.ahora.getTime() <= hasta;
    return { saleId: venta.id, status: ventanaAbierta ? 'pending' : 'not_found' };
  });
}

/** El bruto de un pago es exactamente el total de la venta, al centavo. */
export function montoCoincide(totalVenta: string, montoPago: number): boolean {
  return Math.round(montoPago * 100) === aCentavos(totalVenta);
}

/** "1500.50" -> 150050. Por string y no por float: 0.1 + 0.2 y esas cosas. */
function aCentavos(total: string): number {
  const [entero, dec = ''] = String(total).trim().split('.');
  const centavos = (dec + '00').slice(0, 2);
  return Number(entero) * 100 + (Number(entero) < 0 ? -1 : 1) * Number(centavos);
}
