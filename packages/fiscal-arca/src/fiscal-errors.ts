export interface AfipRawMessage {
  code?: string | number | null;
  message?: string | null;
}

export interface HumanFiscalMessage {
  code: string;
  title: string;
  message: string;
  action: string;
  category:
    | 'invalid_cuit'
    | 'certificate'
    | 'delegation'
    | 'point_of_sale'
    | 'numbering'
    | 'recipient'
    | 'amounts'
    | 'rg_5616'
    | 'service_unavailable'
    // Frenos propios de quien integra el paquete: no los devolvio ARCA, los
    // decide la aplicacion para no seguir sola con algo que tiene que mirar
    // una persona.
    | 'date_window'
    | 'duplicate_risk'
    | 'unknown';
  retriable: boolean;
}

type WsfeErrorEntry = Omit<HumanFiscalMessage, 'code'>;

const RETRY_ACTION = 'No repitas la venta. {Brand} va a reintentar automaticamente; tambien podes reintentar desde {billing}.';
const SUPPORT_ACTION = 'No es un problema de tu configuracion: avisa a soporte de {brand} y pasales el detalle tecnico.';

const ARCA_INTERNAL: WsfeErrorEntry = {
  title: 'ARCA esta con problemas tecnicos',
  message: 'ARCA devolvio un error interno. No es un problema de tu configuracion.',
  category: 'service_unavailable',
  retriable: true,
  action: RETRY_ACTION,
};

const BAD_REQUEST_BUILT: WsfeErrorEntry = {
  title: 'ARCA rechazo el pedido que armo {brand}',
  message: 'El pedido de autorizacion se armo con datos que ARCA no acepta.',
  category: 'unknown',
  retriable: false,
  action: SUPPORT_ACTION,
};

const POS_RANGE: WsfeErrorEntry = {
  title: 'Punto de venta invalido',
  message: 'El numero de punto de venta tiene que estar entre 1 y 99998.',
  category: 'point_of_sale',
  retriable: false,
  action: 'Corregi el numero de punto de venta en {settings}.',
};

const POS_NOT_ENABLED: WsfeErrorEntry = {
  title: 'Punto de venta no habilitado',
  message: 'El punto de venta configurado no esta dado de alta en ARCA para factura electronica por web service.',
  category: 'point_of_sale',
  retriable: false,
  action: 'En ARCA, da de alta el punto de venta como "Factura Electronica - Web Service" (RECE), o carga en {settings} un numero que ya este habilitado.',
};

const BAD_RECEIPT_TYPE: WsfeErrorEntry = {
  title: 'Tipo de comprobante no habilitado',
  message: 'ARCA no acepta el tipo de comprobante que se intento emitir con tu CUIT.',
  category: 'unknown',
  retriable: false,
  action: 'Revisa que la condicion fiscal cargada en {settings} (Responsable Inscripto o Monotributo) sea la real. Si esta bien, avisa a soporte de {brand}.',
};

const BAD_NUMBER_RANGE: WsfeErrorEntry = {
  title: 'ARCA rechazo la numeracion del pedido',
  message: 'El rango de numeros de comprobante que armo {brand} no es valido para ARCA.',
  category: 'numbering',
  retriable: false,
  action: SUPPORT_ACTION,
};

const BAD_VAT_AMOUNTS: WsfeErrorEntry = {
  title: 'ARCA rechazo los importes del comprobante',
  message: 'Los importes o el detalle de IVA que calculo {brand} no cierran para ARCA.',
  category: 'amounts',
  retriable: false,
  action: SUPPORT_ACTION,
};

const RG_5616: WsfeErrorEntry = {
  title: 'Falta condicion frente al IVA del receptor',
  message: 'ARCA exige informar la condicion de IVA del receptor segun RG 5616.',
  category: 'rg_5616',
  retriable: false,
  action: 'Para factura A carga CUIT y condicion de IVA del cliente; para B/C se usa Consumidor Final por defecto.',
};

// Fault del WSAA (ns1:cms, "El CEE ya posee un TA valido"): los tickets de
// acceso duran ~12 horas y ARCA no emite otro mientras el vigente siga en pie.
// Pasa tipicamente tras un reinicio del proceso (se pierde el cache en memoria
// del TA). No es un problema de configuracion: hay que esperar o reusar el vigente.
const WSAA_TA_VIGENTE: WsfeErrorEntry = {
  title: 'ARCA ya le dio acceso a {brand} hace un rato',
  message: 'ARCA entrega un permiso de acceso que dura unas 12 horas y no da otro mientras el vigente siga activo. No es un error de tu configuración.',
  category: 'service_unavailable',
  retriable: true,
  action: 'No cambies nada: esperá unos minutos y volvé a intentar. Si después de varias horas sigue igual, avisá a soporte de {brand}.',
};

// Codigos oficiales de error de WSFEv1 (manual para el desarrollador ARCA/AFIP
// COMPG, seccion 1.4 "Tratamiento de errores" y anexos de validaciones de
// FECAESolicitar y FECompUltimoAutorizado). El codigo es la fuente de verdad
// para clasificar; el texto del mensaje solo se usa como fallback cuando el
// codigo no esta en esta tabla.
//
// Regla de oro: retriable=true SOLO para fallas genuinamente transitorias
// (errores internos 500-502 y numeracion desincronizada 10016). Todo rechazo
// de negocio o de configuracion queda NO reintentable y se le muestra al
// comerciante con una accion concreta.
//
// Ademas de los codigos de ARCA, la tabla lleva dos frenos propios de quien
// integra el paquete (prefijo LOCAL_). Se guardan como un error mas del
// comprobante, asi que necesitan su entrada: sin codigo propio caian en el
// fallback por texto y el mensaje del guard de duplicados —que nombra el punto
// de venta— terminaba diciendole al comerciante "Punto de venta no habilitado".
const WSFE_ERROR_CODES: Record<string, WsfeErrorEntry> = {
  // La aplicacion decidio no reintentar: la operacion quedo fuera de la ventana
  // de fechas de ARCA y reemitirla hoy le cambiaria el periodo.
  LOCAL_DATE_OUT_OF_WINDOW: {
    title: 'La fecha de este comprobante ya vencio para ARCA',
    message: 'La venta es de una fecha que ARCA ya no acepta para emitir un comprobante.',
    category: 'date_window',
    retriable: false,
    action: '{Brand} no lo reintenta mas: emitirlo hoy cambiaria el periodo de la operacion. Consultalo con tu contador. Si esa venta no necesitaba comprobante, cerra el aviso.',
  },
  // La aplicacion decidio no reintentar: ARCA ya consumio el numero que se
  // mando, asi que reemitir puede facturarle dos veces al mismo cliente.
  LOCAL_NUMBER_ALREADY_USED: {
    title: 'ARCA ya tiene un comprobante con ese numero',
    message: 'El numero que {brand} envio ya figura autorizado en ARCA: puede ser que este comprobante haya salido y la respuesta se haya perdido.',
    category: 'duplicate_risk',
    retriable: false,
    action: 'No se emite otro para no facturar dos veces. Fijate en ARCA si ese comprobante es el de esta venta; si lo es, no hay nada que hacer y podes cerrar el aviso.',
  },

  // 1.4 — errores internos de infraestructura de ARCA (transitorios)
  '500': ARCA_INTERNAL, // Error interno de aplicacion
  '501': ARCA_INTERNAL, // Error interno de base de datos
  '502': ARCA_INTERNAL, // Error interno de base de datos - transaccion activa

  // 1.4 — validacion de token (autorizacion)
  '600': {
    // No se corresponden token y firma / usuario no autorizado
    title: 'ARCA no acepta la autorizacion de {brand}',
    message: 'ARCA rechazo el token de acceso: la firma no se corresponde o el usuario no esta autorizado para esta operacion.',
    category: 'delegation',
    retriable: false,
    action: 'Revisa en {settings} que el certificado sea el correcto y que la delegacion a {brand} siga activa. Si sigue igual, avisa a soporte.',
  },
  '601': {
    // CUIT representada no incluida en token
    title: 'Delegacion fiscal no habilitada',
    message: 'ARCA dice que tu CUIT no esta incluido en la autorizacion con la que factura {brand}.',
    category: 'delegation',
    retriable: false,
    action: 'En ARCA, entra a Administrador de Relaciones y autoriza Facturacion Electronica (wsfe) al CUIT de {brand}. Despues volve a validar.',
  },
  '602': {
    // "No existen datos en nuestros registros" (texto de ARCA)
    title: 'ARCA no encontro datos',
    message: 'ARCA no tiene registros para lo que se consulto. Suele pasar cuando el CUIT no tiene puntos de venta electronicos dados de alta.',
    category: 'point_of_sale',
    retriable: false,
    action: 'En ARCA, da de alta un punto de venta para factura electronica (tipo RECE) y cargalo en {settings}.',
  },

  // FECAESolicitar — emisor
  '10000': {
    // CUIT emisor con inconvenientes (domicilio fiscal, actividades, autorizacion clase A, etc.)
    title: 'ARCA observa tu CUIT',
    message: 'ARCA rechazo el comprobante por el estado de tu CUIT (domicilio fiscal, actividades o autorizacion para emitir).',
    category: 'invalid_cuit',
    retriable: false,
    action: 'Entra a ARCA con tu CUIT y regulariza lo que indica el detalle del rechazo (domicilio fiscal electronico, actividades, autorizacion para emitir).',
  },

  // FECAESolicitar — cabecera
  '10001': BAD_REQUEST_BUILT, // CantReg fuera de rango
  '10002': BAD_REQUEST_BUILT, // CantReg no coincide con el detalle
  '10003': BAD_REQUEST_BUILT, // cantidad de registros supera el maximo
  '10004': POS_RANGE, // PtoVta fuera de 1-99998
  '10005': POS_NOT_ENABLED, // punto de venta no dado de alta / no es tipo RECE
  '10006': BAD_RECEIPT_TYPE, // CbteTipo no numerico
  '10007': BAD_RECEIPT_TYPE, // CbteTipo no corresponde a la clase

  // FECAESolicitar — detalle
  '10008': BAD_NUMBER_RANGE, // CbteDesde fuera de rango
  '10010': BAD_NUMBER_RANGE, // CbteHasta fuera de rango
  '10011': BAD_NUMBER_RANGE, // CbteHasta menor a CbteDesde
  '10012': BAD_NUMBER_RANGE, // CbteDesde debe igualar CbteHasta
  '10013': {
    // clase A/M exige DocTipo 80 (CUIT)
    title: 'Factura A requiere CUIT del cliente',
    message: 'Para factura A el cliente tiene que identificarse con CUIT.',
    category: 'recipient',
    retriable: false,
    action: 'Carga el CUIT del cliente y volve a emitir el comprobante.',
  },
  '10014': {
    // RG 4444: por el monto hay que identificar al receptor
    title: 'Hay que identificar al cliente',
    message: 'Por el monto de la venta, ARCA exige informar el documento del cliente.',
    category: 'recipient',
    retriable: false,
    action: 'Carga el DNI o CUIT del cliente y volve a emitir el comprobante.',
  },
  '10015': {
    // DocTipo/DocNro invalidos o no coinciden con padron
    title: 'Documento del cliente invalido',
    message: 'ARCA no acepta el tipo o numero de documento informado para el cliente.',
    category: 'recipient',
    retriable: false,
    action: 'Revisa el tipo y numero de documento del cliente y volve a emitir el comprobante.',
  },
  '10016': {
    // CbteDesde/CbteFch no se corresponden con el proximo a autorizar
    title: 'Numeracion fiscal desincronizada',
    message: 'El numero o la fecha del comprobante no coinciden con el proximo a autorizar en ARCA.',
    category: 'numbering',
    retriable: true,
    action: 'No hace falta que hagas nada: {Brand} consulta el ultimo numero autorizado en ARCA y reintenta solo.',
  },
  '10018': BAD_VAT_AMOUNTS, // objeto IVA/AlicIva obligatorio segun ImpIVA
  '10019': BAD_VAT_AMOUNTS, // Id de alicuota IVA
  '10020': BAD_VAT_AMOUNTS, // BaseImp de alicuota IVA
  '10021': BAD_VAT_AMOUNTS, // Importe de alicuota IVA
  '10022': BAD_VAT_AMOUNTS, // alicuota IVA repetida
  '10023': BAD_VAT_AMOUNTS, // suma de importes IVA distinta de ImpIVA
  '10024': BAD_VAT_AMOUNTS, // tributos obligatorios segun ImpTrib

  // RG 5616 — condicion de IVA del receptor
  '10242': RG_5616, // CondicionIVAReceptorId obligatorio / valor invalido
  '10246': RG_5616, // observacion por CondicionIVAReceptorId faltante

  // FECompUltimoAutorizado
  '11000': POS_RANGE, // PtoVta fuera de 1-99998
  '11001': BAD_RECEIPT_TYPE, // CbteTipo no habilitado en este WS
  '11002': POS_NOT_ENABLED, // punto de venta no habilitado en este WS
};

function normalize(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function messageText(input: AfipRawMessage | Error | string) {
  if (typeof input === 'string') return input;
  if (input instanceof Error) return input.message;
  return input.message || '';
}

function messageCode(input: AfipRawMessage | Error | string) {
  if (typeof input === 'string' || input instanceof Error) return '';
  return input.code == null ? '' : String(input.code);
}

// El fault ns1:cms del WSAA viaja como Error con codigo estable
// (WSAA_TA_ALREADY_VALID) o, si ya paso por otra capa, solo como texto
// ("...ya posee un TA valido...").
function isWsaaValidTicketError(input: AfipRawMessage | Error | string, normalized: string) {
  if (input instanceof Error && (input as { code?: unknown }).code === 'WSAA_TA_ALREADY_VALID') {
    return true;
  }
  return normalized.includes('ta valido') || normalized.includes('posee un ta');
}

// Fallas de transporte locales (timeout, HTTP 5xx, red caida).
// Solo aplica a errores locales sin codigo de ARCA: un rechazo de negocio de
// WSFE jamas se clasifica como transitorio por el texto.
function isTransientTransportMessage(normalized: string) {
  return (
    normalized.includes('timeout')
    || normalized.includes('abort')
    || normalized.includes('wsfe_retriable')
    || /http 5\d\d/.test(normalized)
    || normalized.includes('econnrefused')
    || normalized.includes('econnreset')
    || normalized.includes('etimedout')
    || normalized.includes('socket hang up')
    || normalized.includes('fetch failed')
    || normalized.includes('no respondio')
  );
}

/**
 * Opciones para personalizar los textos de usuario (title / message / action).
 *
 * Las entradas de WSFE_ERROR_CODES estan escritas con placeholders:
 *   {brand}    nombre de tu sistema (default: "el sistema")
 *   {Brand}    lo mismo, con la primera letra en mayuscula
 *   {settings} donde se configura la facturacion ARCA (default: "la configuracion de facturacion ARCA")
 *   {billing}  la pantalla donde se ve/reintenta un comprobante (default: "la pantalla de facturacion")
 * y se resuelven una sola vez, al final, en mapFiscalError.
 */
export interface FiscalTextOptions {
  brandName?: string;
  settingsLocation?: string;
  billingScreen?: string;
}

export const DEFAULT_BRAND_NAME = 'el sistema';
export const DEFAULT_SETTINGS_LOCATION = 'la configuracion de facturacion ARCA';
export const DEFAULT_BILLING_SCREEN = 'la pantalla de facturacion';

/** Acepta un string (atajo para brandName) o el objeto de opciones completo. */
export function applyFiscalTexts(text: string, options: string | FiscalTextOptions = {}): string {
  const o: FiscalTextOptions = typeof options === 'string' ? { brandName: options } : options;
  const brand = o.brandName ?? DEFAULT_BRAND_NAME;
  const capitalized = brand.charAt(0).toUpperCase() + brand.slice(1);
  let result = text
    .replaceAll('{brand}', brand)
    .replaceAll('{Brand}', capitalized)
    .replaceAll('{settings}', o.settingsLocation ?? DEFAULT_SETTINGS_LOCATION)
    .replaceAll('{billing}', o.billingScreen ?? DEFAULT_BILLING_SCREEN);
  if (brand === DEFAULT_BRAND_NAME) {
    // "de el sistema" -> "del sistema", "a el sistema" -> "al sistema"
    result = result.replace(/\bde el sistema\b/g, 'del sistema').replace(/\ba el sistema\b/g, 'al sistema');
  }
  return result;
}

/**
 * Calcula el mensaje con placeholders; mapFiscalError los resuelve al final.
 */
function resolveFiscalError(input: AfipRawMessage | Error | string): HumanFiscalMessage {
  const rawMessage = messageText(input);
  const normalized = normalize(rawMessage);
  const code = messageCode(input);

  // Fuente de verdad: el codigo oficial de WSFEv1.
  const known = WSFE_ERROR_CODES[code];
  if (known) {
    return { code, ...known };
  }

  // Fault de WSAA por ticket de acceso vigente: va antes que el resto de los
  // fallbacks por texto porque su mensaje menciona "valido" y podria caer en
  // ramas equivocadas (no es un problema de delegacion ni de certificado).
  if (isWsaaValidTicketError(input, normalized)) {
    return { code: code || 'WSAA_TA_ALREADY_VALID', ...WSAA_TA_VIGENTE };
  }

  // The merchant never finished activation: no certificate of its own and no
  // delegation. Only the merchant can fix it, from its panel.
  if (normalized.includes('credenciales fiscales incompletas')) {
    return {
      code,
      title: 'Falta completar la activación fiscal',
      message: 'Tu comercio no tiene certificado propio ni delegación a {brand} en ARCA, así que todavía no se puede facturar.',
      action: 'Entra a {billing} y completa la activacion: delega el servicio de facturacion electronica a {brand} en ARCA o subi tu certificado.',
      category: 'certificate',
      retriable: false,
    };
  }

  // Configuracion del servidor incompleta (credenciales delegadas del
  // proveedor del sistema): el comerciante no puede arreglarlo desde su panel.
  if (normalized.includes('credenciales fiscales')) {
    return {
      code,
      title: 'Falta configuración del lado de {brand}',
      message: 'Al servidor de {brand} le faltan credenciales fiscales para operar con ARCA. No es un problema de tu cuenta.',
      action: SUPPORT_ACTION,
      category: 'certificate',
      retriable: false,
    };
  }

  // Fallback por texto, solo cuando el codigo no esta en la tabla (errores
  // locales, fallas de WSAA, o codigos nuevos de ARCA).
  if (
    normalized.includes('cuit')
    && (normalized.includes('invalid') || normalized.includes('invalido') || normalized.includes('no configurado'))
  ) {
    return {
      code,
      title: 'CUIT invalido',
      message: 'El CUIT del comercio no tiene 11 digitos validos.',
      action: 'Revisalo en {settings} y guardalo sin guiones ni espacios.',
      category: 'invalid_cuit',
      retriable: false,
    };
  }

  if (normalized.includes('certificado') || normalized.includes('certificate') || normalized.includes('openssl')) {
    const expired = normalized.includes('venc') || normalized.includes('expir') || normalized.includes('notafter');
    return {
      code,
      title: expired ? 'Certificado vencido' : 'Certificado fiscal invalido',
      message: expired
        ? 'El certificado fiscal ya no esta vigente para firmar tickets de acceso.'
        : 'ARCA no pudo validar el certificado o la clave privada configurados.',
      action: expired
        ? 'Genera un certificado nuevo en ARCA y cargalo junto con su clave privada.'
        : 'Verifica que el certificado y la clave privada sean el par correcto y que esten en formato PEM.',
      category: 'certificate',
      retriable: false,
    };
  }

  // VA ANTES QUE LA DELEGACION Y NO ES UN DETALLE DE ORDEN: el mensaje del
  // 10016 dice "no se corresponde con el proximo a AUTORIZar", y la rama de
  // delegacion matchea includes('autoriz'). Cuando ARCA no manda el codigo,
  // ese includes demasiado ancho se comia la numeracion y le decia al
  // comerciante que el sistema no tiene autorizacion para facturar por su CUIT —
  // mandandolo a rehacer un tramite de ARCA que no estaba roto, cuando la
  // delegacion estaba perfecta.
  if (
    normalized.includes('proximo a autorizar')
    || normalized.includes('ultimo comprobante autorizado')
    || (normalized.includes('fecha del comprobante') && normalized.includes('anterior'))
  ) {
    return { code, ...WSFE_ERROR_CODES['10016'] };
  }

  if (
    normalized.includes('represent')
    || normalized.includes('deleg')
    || normalized.includes('autoriz')
    || normalized.includes('relation')
  ) {
    return {
      code,
      title: 'Delegacion fiscal no habilitada',
      message: 'ARCA no encuentra la autorizacion para que {brand} facture por este CUIT.',
      action: 'En Administrador de Relaciones, autoriza Facturacion Electronica/wsfe al CUIT del servicio y vuelve a validar.',
      category: 'delegation',
      retriable: false,
    };
  }

  if (normalized.includes('condicionivareceptor') || normalized.includes('condicion iva receptor') || normalized.includes('rg 5616')) {
    return { code, ...RG_5616 };
  }

  if (/\bpto\b/.test(normalized) || normalized.includes('punto de venta') || normalized.includes('ptovta')) {
    return { code, ...POS_NOT_ENABLED };
  }

  if (normalized.includes('proximo a autorizar')) {
    // Texto caracteristico del 10016: numeracion desincronizada, si es
    // reintentable porque el sistema reconsulta el ultimo autorizado.
    return {
      code,
      title: 'Numeracion fiscal desincronizada',
      message: 'ARCA rechazo el numero de comprobante calculado.',
      action: 'No hace falta que hagas nada: {Brand} consulta el ultimo numero autorizado en ARCA y reintenta solo.',
      category: 'numbering',
      retriable: true,
    };
  }

  if (normalized.includes('comprobante') && (normalized.includes('numero') || normalized.includes('numeracion'))) {
    return {
      code,
      title: 'Numeracion fiscal rechazada',
      message: 'ARCA rechazo el numero de comprobante enviado.',
      action: 'Proba reintentar desde {billing}. Si vuelve a fallar, avisa a soporte de {brand}.',
      category: 'numbering',
      retriable: false,
    };
  }

  if (!code && isTransientTransportMessage(normalized)) {
    return {
      code,
      title: 'ARCA no respondio',
      message: 'La venta quedo registrada, pero ARCA no respondio a tiempo.',
      action: RETRY_ACTION,
      category: 'service_unavailable',
      retriable: true,
    };
  }

  return {
    code,
    title: 'ARCA rechazo el comprobante',
    message: rawMessage || 'ARCA devolvio un error sin detalle suficiente.',
    action: 'Revisa los datos fiscales del comercio y del comprobante. Si no sabes que corregir, avisa a soporte de {brand} con el detalle tecnico.',
    category: 'unknown',
    retriable: false,
  };
}

export function mapFiscalError(
  input: AfipRawMessage | Error | string,
  options: string | FiscalTextOptions = {},
): HumanFiscalMessage {
  const resolved = resolveFiscalError(input);
  return {
    ...resolved,
    title: applyFiscalTexts(resolved.title, options),
    message: applyFiscalTexts(resolved.message, options),
    action: applyFiscalTexts(resolved.action, options),
  };
}

export function mapFiscalMessages(
  messages: AfipRawMessage[] | null | undefined,
  options: string | FiscalTextOptions = {},
) {
  return (messages ?? []).map((message) => mapFiscalError(message, options));
}

// Un rechazo de ARCA solo se reintenta si TODOS sus errores son transitorios;
// cualquier error de negocio o configuracion deja el comprobante rechazado
// para que el comerciante lo vea y lo corrija.
export function shouldRetryRejectedAfipResponse(messages: AfipRawMessage[]) {
  return messages.length > 0 && messages.every((message) => mapFiscalError(message).retriable);
}
