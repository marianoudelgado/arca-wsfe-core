import { parseFechaAfip } from './fecha-comprobante.js';

const WSFE_URLS = {
  homologation: 'https://wswhomo.afip.gov.ar/wsfev1/service.asmx',
  production: 'https://servicios1.afip.gov.ar/wsfev1/service.asmx',
} as const;
const WSFE_TIMEOUT_MS = 20000;

export type FiscalEnvironment = keyof typeof WSFE_URLS;

export type FiscalReceiptType = 'A' | 'B' | 'C';
export type FiscalCreditNoteType = 'NC_A' | 'NC_B' | 'NC_C';

export interface FiscalPointOfSale {
  number: number;
  type: string | null;
  blockedAt: string | null;
  closedAt: string | null;
  raw: Record<string, string | null>;
}

interface AfipMessage {
  code: string;
  message: string;
}

function xmlEscape(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlDecode(value: string) {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractTag(xml: string, tagName: string) {
  const match = xml.match(new RegExp(`<(?:[\\w-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tagName}>`, 'i'));
  return match?.[1] ? xmlDecode(match[1].trim()) : undefined;
}

function extractBlocks(xml: string, tagName: string) {
  return [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${tagName}>`, 'gi'))]
    .map((match) => match[1]);
}

function parseMessages(xml: string, blockTag: string, itemTag: string): AfipMessage[] {
  const parent = extractTag(xml, blockTag);
  if (!parent) return [];
  return extractBlocks(parent, itemTag).map((block) => ({
    code: extractTag(block, 'Code') || '',
    message: extractTag(block, 'Msg') || '',
  })).filter((msg) => msg.code || msg.message);
}

function assertNoSoapFault(xml: string) {
  const fault = extractTag(xml, 'faultstring');
  if (fault) {
    throw Object.assign(new Error(`AFIP WSFE error: ${fault}`), { statusCode: 502, code: 'WSFE_FAULT' });
  }
}

function buildAuthXml(auth: { token: string; sign: string; cuit: string }) {
  return `<ar:Auth>
        <ar:Token>${xmlEscape(auth.token)}</ar:Token>
        <ar:Sign>${xmlEscape(auth.sign)}</ar:Sign>
        <ar:Cuit>${auth.cuit}</ar:Cuit>
      </ar:Auth>`;
}

function buildSoapEnvelope(operation: string, innerXml: string) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ar="http://ar.gov.afip.dif.FEV1/">
  <soapenv:Header/>
  <soapenv:Body>
    <ar:${operation}>
      ${innerXml}
    </ar:${operation}>
  </soapenv:Body>
</soapenv:Envelope>`;
}

export function buildFECompUltimoAutorizadoRequest(input: {
  token: string;
  sign: string;
  cuit: string;
  pointOfSale: number;
  receiptType: number;
}) {
  return buildSoapEnvelope('FECompUltimoAutorizado', `${buildAuthXml(input)}
      <ar:PtoVta>${input.pointOfSale}</ar:PtoVta>
      <ar:CbteTipo>${input.receiptType}</ar:CbteTipo>`);
}

export function buildFEParamGetPtosVentaRequest(input: {
  token: string;
  sign: string;
  cuit: string;
}) {
  return buildSoapEnvelope('FEParamGetPtosVenta', buildAuthXml(input));
}

export function parseFECompUltimoAutorizadoResponse(xml: string) {
  assertNoSoapFault(xml);
  const errors = parseMessages(xml, 'Errors', 'Err');
  if (errors.length > 0) {
    throw Object.assign(new Error(`AFIP rechazo FECompUltimoAutorizado: ${errors.map((e) => `${e.code} ${e.message}`).join('; ')}`), {
      statusCode: 502,
      code: 'WSFE_ERRORS',
      errors,
    });
  }
  return Number.parseInt(extractTag(xml, 'CbteNro') || '0', 10) || 0;
}

export function parseFEParamGetPtosVentaResponse(xml: string): FiscalPointOfSale[] {
  assertNoSoapFault(xml);
  const errors = parseMessages(xml, 'Errors', 'Err');
  if (errors.length > 0) {
    throw Object.assign(new Error(`AFIP rechazo FEParamGetPtosVenta: ${errors.map((e) => `${e.code} ${e.message}`).join('; ')}`), {
      statusCode: 502,
      code: 'WSFE_ERRORS',
      errors,
    });
  }

  const points: FiscalPointOfSale[] = [];
  for (const block of extractBlocks(xml, 'PtoVenta')) {
    const number = Number.parseInt(extractTag(block, 'Nro') || '', 10);
    if (!Number.isInteger(number) || number <= 0) continue;
    const type = extractTag(block, 'EmisionTipo') ?? extractTag(block, 'Tipo') ?? null;
    const blockedAt = extractTag(block, 'Bloqueado') ?? null;
    const closedAt = extractTag(block, 'FchBaja') ?? null;
    points.push({
      number,
      type,
      blockedAt,
      closedAt,
      raw: {
        Nro: String(number),
        EmisionTipo: type,
        Bloqueado: blockedAt,
        FchBaja: closedAt,
      },
    });
  }
  return points;
}

interface AssociatedReceipt {
  receiptType: number;
  pointOfSale: number;
  receiptNumber: number;
}

function toAmount(value: number) {
  return value.toFixed(2);
}

export function buildFECAESolicitarRequest(input: {
  token: string;
  sign: string;
  cuit: string;
  pointOfSale: number;
  receiptType: number;
  receiptNumber: number;
  cbteFch: string;
  docType?: number;
  docNumber?: string;
  recipientVatConditionId?: number;
  netAmount: string;
  vatAmount: string;
  exemptAmount?: string;
  totalAmount: string;
  associatedReceipt?: AssociatedReceipt;
}) {
  const docType = input.docType ?? 99;
  const docNumber = input.docNumber ?? '0';
  const exemptAmount = input.exemptAmount ?? '0.00';
  const vat = Number.parseFloat(input.vatAmount);
  const ivaXml = vat > 0
    ? `<ar:Iva>
              <ar:AlicIva>
                <ar:Id>5</ar:Id>
                <ar:BaseImp>${input.netAmount}</ar:BaseImp>
                <ar:Importe>${input.vatAmount}</ar:Importe>
              </ar:AlicIva>
            </ar:Iva>`
    : '';
  const isClassA = [1, 2, 3].includes(input.receiptType);
  const recipientVatConditionId = input.recipientVatConditionId ?? (isClassA ? 1 : 5);
  const recipientVatConditionXml =
    `<ar:CondicionIVAReceptorId>${recipientVatConditionId}</ar:CondicionIVAReceptorId>`;
  const associatedReceiptXml = input.associatedReceipt
    ? `<ar:CbtesAsoc>
              <ar:CbteAsoc>
                <ar:Tipo>${input.associatedReceipt.receiptType}</ar:Tipo>
                <ar:PtoVta>${input.associatedReceipt.pointOfSale}</ar:PtoVta>
                <ar:Nro>${input.associatedReceipt.receiptNumber}</ar:Nro>
              </ar:CbteAsoc>
            </ar:CbtesAsoc>`
    : '';

  return buildSoapEnvelope('FECAESolicitar', `${buildAuthXml(input)}
      <ar:FeCAEReq>
        <ar:FeCabReq>
          <ar:CantReg>1</ar:CantReg>
          <ar:PtoVta>${input.pointOfSale}</ar:PtoVta>
          <ar:CbteTipo>${input.receiptType}</ar:CbteTipo>
        </ar:FeCabReq>
        <ar:FeDetReq>
          <ar:FECAEDetRequest>
            <ar:Concepto>1</ar:Concepto>
            <ar:DocTipo>${docType}</ar:DocTipo>
            <ar:DocNro>${docNumber}</ar:DocNro>
            ${recipientVatConditionXml}
            <ar:CbteDesde>${input.receiptNumber}</ar:CbteDesde>
            <ar:CbteHasta>${input.receiptNumber}</ar:CbteHasta>
            <ar:CbteFch>${input.cbteFch}</ar:CbteFch>
            <ar:ImpTotal>${input.totalAmount}</ar:ImpTotal>
            <ar:ImpTotConc>0.00</ar:ImpTotConc>
            <ar:ImpNeto>${input.netAmount}</ar:ImpNeto>
            <ar:ImpOpEx>${exemptAmount}</ar:ImpOpEx>
            <ar:ImpTrib>0.00</ar:ImpTrib>
            <ar:ImpIVA>${input.vatAmount}</ar:ImpIVA>
            <ar:MonId>PES</ar:MonId>
            <ar:MonCotiz>1.00</ar:MonCotiz>
            ${associatedReceiptXml}
            ${ivaXml}
          </ar:FECAEDetRequest>
        </ar:FeDetReq>
      </ar:FeCAEReq>`);
}

export function parseFECAESolicitarResponse(xml: string) {
  assertNoSoapFault(xml);
  const detail = extractBlocks(xml, 'FECAEDetResponse')[0] || '';
  const errors = parseMessages(xml, 'Errors', 'Err');
  const observations = parseMessages(detail, 'Observaciones', 'Obs');
  const result = extractTag(detail, 'Resultado') || extractTag(xml, 'Resultado') || null;
  const cae = extractTag(detail, 'CAE') || null;
  const caeExpiresAt = parseFechaAfip(extractTag(detail, 'CAEFchVto'));

  return {
    result,
    cae,
    caeExpiresAt,
    errors,
    observations,
    cbteDesde: Number.parseInt(extractTag(detail, 'CbteDesde') || '0', 10) || null,
    cbteHasta: Number.parseInt(extractTag(detail, 'CbteHasta') || '0', 10) || null,
  };
}

export async function callWsfe(environment: FiscalEnvironment, soapBody: string, soapAction: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WSFE_TIMEOUT_MS);
  try {
    const res = await fetch(WSFE_URLS[environment], {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        'SOAPAction': `http://ar.gov.afip.dif.FEV1/${soapAction}`,
      },
      body: soapBody,
      signal: controller.signal,
    });
    const body = await res.text();
    if (!res.ok) {
      throw Object.assign(new Error(`AFIP WSFE HTTP ${res.status}: ${body.slice(0, 300)}`), {
        statusCode: 502,
        code: res.status >= 500 ? 'WSFE_RETRIABLE' : 'WSFE_HTTP_ERROR',
        retriable: res.status >= 500,
      });
    }
    return body;
  } catch (err) {
    if (err instanceof Error && (err.name === 'AbortError' || (err as { retriable?: boolean }).retriable)) {
      throw Object.assign(err, { statusCode: 503, code: 'WSFE_RETRIABLE', retriable: true });
    }
    if (err instanceof TypeError) {
      throw Object.assign(err, { statusCode: 503, code: 'WSFE_RETRIABLE', retriable: true });
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export function getReceiptTypeCode(type: FiscalReceiptType) {
  if (type === 'A') return 1;
  return type === 'B' ? 6 : 11;
}

export function getReceiptTypeName(receiptType: number): FiscalReceiptType {
  if (receiptType === 1) return 'A';
  if (receiptType === 6) return 'B';
  if (receiptType === 11) return 'C';
  throw Object.assign(new Error('Tipo de comprobante fiscal no soportado'), { statusCode: 400 });
}

export function getCreditNoteTypeCode(type: FiscalCreditNoteType) {
  if (type === 'NC_A') return 3;
  return type === 'NC_B' ? 8 : 13;
}

export function getCreditNoteTypeForReceipt(receiptType: number): FiscalCreditNoteType {
  if (receiptType === 1) return 'NC_A';
  if (receiptType === 6) return 'NC_B';
  if (receiptType === 11) return 'NC_C';
  throw Object.assign(new Error('El comprobante original no admite nota de credito automatica'), { statusCode: 400 });
}

export function calculateAmounts(total: number, receiptType: FiscalReceiptType | FiscalCreditNoteType) {
  if (receiptType === 'A' || receiptType === 'B' || receiptType === 'NC_A' || receiptType === 'NC_B') {
    const net = Math.round((total / 1.21) * 100) / 100;
    const vat = Math.round((total - net) * 100) / 100;
    return { netAmount: toAmount(net), vatAmount: toAmount(vat), exemptAmount: '0.00', totalAmount: toAmount(total) };
  }
  return { netAmount: toAmount(total), vatAmount: '0.00', exemptAmount: '0.00', totalAmount: toAmount(total) };
}

export const WSFE_TIMEOUT = WSFE_TIMEOUT_MS;
export { WSFE_URLS };
