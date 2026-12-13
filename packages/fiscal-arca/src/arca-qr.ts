const ARCA_QR_URL = 'https://www.arca.gob.ar/fe/qr/';

export interface ArcaQrInput {
  /**
   * Fecha del comprobante AAAAMMDD, tal como se declaro a ARCA (CbteFch). El QR
   * tiene que decir esa fecha y no el instante de autorizacion: el contenedor
   * corre en UTC y despues de las 21:00 de Argentina ya es el dia siguiente.
   */
  receiptDate: string;
  issuerCuit: string;
  pointOfSale: number;
  receiptType: number;
  receiptNumber: number;
  totalAmount: string | number;
  currencyId?: string;
  currencyRate?: string | number;
  docType?: number;
  docNumber?: string;
  cae: string;
}

function toNumber(value: string | number) {
  return typeof value === 'number' ? value : Number.parseFloat(value);
}

export function buildArcaQrPayload(input: ArcaQrInput) {
  const docNumber = input.docNumber ? input.docNumber.replace(/\D/g, '') : '';
  const payload: Record<string, string | number> = {
    ver: 1,
    fecha: `${input.receiptDate.slice(0, 4)}-${input.receiptDate.slice(4, 6)}-${input.receiptDate.slice(6, 8)}`,
    cuit: Number(input.issuerCuit.replace(/\D/g, '')),
    ptoVta: input.pointOfSale,
    tipoCmp: input.receiptType,
    nroCmp: input.receiptNumber,
    importe: toNumber(input.totalAmount),
    moneda: input.currencyId || 'PES',
    ctz: toNumber(input.currencyRate || 1),
    tipoCodAut: 'E',
    codAut: Number(input.cae),
  };

  if (input.docType != null && docNumber) {
    payload.tipoDocRec = input.docType;
    payload.nroDocRec = Number(docNumber);
  }

  return payload;
}

export function buildArcaQrUrl(input: ArcaQrInput) {
  const payload = JSON.stringify(buildArcaQrPayload(input));
  return `${ARCA_QR_URL}?p=${Buffer.from(payload, 'utf8').toString('base64')}`;
}
