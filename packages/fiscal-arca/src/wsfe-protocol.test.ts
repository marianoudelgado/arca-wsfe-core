import { describe, expect, it } from 'vitest';
import {
  buildFECAESolicitarRequest,
  buildFECompUltimoAutorizadoRequest,
  buildFEParamGetPtosVentaRequest,
  calculateAmounts,
  getCreditNoteTypeCode,
  getCreditNoteTypeForReceipt,
  getReceiptTypeCode,
  getReceiptTypeName,
  parseFECAESolicitarResponse,
  parseFECompUltimoAutorizadoResponse,
  parseFEParamGetPtosVentaResponse,
} from './wsfe-protocol.js';

const AUTH = { token: 't0k3n', sign: 's1gn', cuit: '20000000001' };

// Este archivo no tenia ningun test dedicado: lo que arma y lee el XML que se
// manda a ARCA se verificaba solo de forma indirecta en otros tests de
// integracion. Es la parte que decide cuanto IVA se declara y que numero de
// comprobante se pide, asi que antes de mover esto a un paquete separado
// necesita cobertura propia.

describe('calculateAmounts — el desglose de IVA que ve ARCA', () => {
  it('factura A/B: descompone el total en neto + IVA 21%', () => {
    const amounts = calculateAmounts(1210, 'A');
    expect(amounts.netAmount).toBe('1000.00');
    expect(amounts.vatAmount).toBe('210.00');
    expect(amounts.totalAmount).toBe('1210.00');
    expect(amounts.exemptAmount).toBe('0.00');
  });

  it('factura C: todo es neto, sin IVA discriminado', () => {
    const amounts = calculateAmounts(1000, 'C');
    expect(amounts.netAmount).toBe('1000.00');
    expect(amounts.vatAmount).toBe('0.00');
  });

  it('nota de credito A/B tambien descompone IVA', () => {
    const amounts = calculateAmounts(605, 'NC_A');
    expect(amounts.netAmount).toBe('500.00');
    expect(amounts.vatAmount).toBe('105.00');
  });

  it('redondea a 2 decimales sin perder centavos', () => {
    const amounts = calculateAmounts(100, 'A');
    // 100 / 1.21 = 82.6446..., redondeado 82.64; iva = 100 - 82.64 = 17.36
    expect(amounts.netAmount).toBe('82.64');
    expect(amounts.vatAmount).toBe('17.36');
  });
});

describe('getReceiptTypeCode / getReceiptTypeName — van y vuelven', () => {
  it('A=1, B=6, C=11', () => {
    expect(getReceiptTypeCode('A')).toBe(1);
    expect(getReceiptTypeCode('B')).toBe(6);
    expect(getReceiptTypeCode('C')).toBe(11);
  });

  it('el codigo vuelve a la misma letra', () => {
    expect(getReceiptTypeName(1)).toBe('A');
    expect(getReceiptTypeName(6)).toBe('B');
    expect(getReceiptTypeName(11)).toBe('C');
  });

  it('un codigo no soportado rechaza en vez de inventar una letra', () => {
    expect(() => getReceiptTypeName(99)).toThrow(/no soportado/);
  });
});

describe('getCreditNoteTypeCode / getCreditNoteTypeForReceipt', () => {
  it('mapea NC_A=3, NC_B=8, NC_C=13', () => {
    expect(getCreditNoteTypeCode('NC_A')).toBe(3);
    expect(getCreditNoteTypeCode('NC_B')).toBe(8);
    expect(getCreditNoteTypeCode('NC_C')).toBe(13);
  });

  it('la nota de credito que corresponde a cada factura', () => {
    expect(getCreditNoteTypeForReceipt(1)).toBe('NC_A');
    expect(getCreditNoteTypeForReceipt(6)).toBe('NC_B');
    expect(getCreditNoteTypeForReceipt(11)).toBe('NC_C');
  });

  it('un comprobante que no admite nota de credito automatica, rechaza', () => {
    expect(() => getCreditNoteTypeForReceipt(99)).toThrow(/no admite nota de credito/);
  });
});

describe('buildFECAESolicitarRequest — el XML que se manda a ARCA', () => {
  it('lleva los importes y la fecha tal como se pasaron', () => {
    const xml = buildFECAESolicitarRequest({
      ...AUTH,
      pointOfSale: 2,
      receiptType: 6,
      receiptNumber: 100,
      cbteFch: '20260901',
      netAmount: '1000.00',
      vatAmount: '210.00',
      totalAmount: '1210.00',
    });

    expect(xml).toContain('<ar:ImpTotal>1210.00</ar:ImpTotal>');
    expect(xml).toContain('<ar:ImpNeto>1000.00</ar:ImpNeto>');
    expect(xml).toContain('<ar:ImpIVA>210.00</ar:ImpIVA>');
    expect(xml).toContain('<ar:CbteFch>20260901</ar:CbteFch>');
    expect(xml).toContain('<ar:PtoVta>2</ar:PtoVta>');
    expect(xml).toContain('<ar:CbteTipo>6</ar:CbteTipo>');
  });

  it('sin receptor identificado, usa DocTipo 99 (consumidor final)', () => {
    const xml = buildFECAESolicitarRequest({
      ...AUTH,
      pointOfSale: 2,
      receiptType: 6,
      receiptNumber: 100,
      cbteFch: '20260901',
      netAmount: '1000.00',
      vatAmount: '210.00',
      totalAmount: '1210.00',
    });

    expect(xml).toContain('<ar:DocTipo>99</ar:DocTipo>');
    expect(xml).toContain('<ar:DocNro>0</ar:DocNro>');
  });

  // isClassA decide la condicion IVA por defecto cuando no se especifica:
  // factura A asume receptor Responsable Inscripto (1), el resto Consumidor Final (5).
  it('factura A sin condicion IVA explicita, asume Responsable Inscripto', () => {
    const xml = buildFECAESolicitarRequest({
      ...AUTH,
      pointOfSale: 2,
      receiptType: 1,
      receiptNumber: 100,
      cbteFch: '20260901',
      netAmount: '1000.00',
      vatAmount: '210.00',
      totalAmount: '1210.00',
    });

    expect(xml).toContain('<ar:CondicionIVAReceptorId>1</ar:CondicionIVAReceptorId>');
  });

  it('factura B/C sin condicion IVA explicita, asume Consumidor Final', () => {
    const xml = buildFECAESolicitarRequest({
      ...AUTH,
      pointOfSale: 2,
      receiptType: 6,
      receiptNumber: 100,
      cbteFch: '20260901',
      netAmount: '1000.00',
      vatAmount: '210.00',
      totalAmount: '1210.00',
    });

    expect(xml).toContain('<ar:CondicionIVAReceptorId>5</ar:CondicionIVAReceptorId>');
  });

  it('con IVA en 0 (factura C), no manda el bloque Iva', () => {
    const xml = buildFECAESolicitarRequest({
      ...AUTH,
      pointOfSale: 2,
      receiptType: 11,
      receiptNumber: 100,
      cbteFch: '20260901',
      netAmount: '1000.00',
      vatAmount: '0.00',
      totalAmount: '1000.00',
    });

    expect(xml).not.toContain('<ar:Iva>');
  });

  it('nota de credito: lleva el comprobante asociado', () => {
    const xml = buildFECAESolicitarRequest({
      ...AUTH,
      pointOfSale: 2,
      receiptType: 8,
      receiptNumber: 50,
      cbteFch: '20260901',
      netAmount: '1000.00',
      vatAmount: '210.00',
      totalAmount: '1210.00',
      associatedReceipt: { receiptType: 6, pointOfSale: 2, receiptNumber: 100 },
    });

    expect(xml).toContain('<ar:CbtesAsoc>');
    expect(xml).toContain('<ar:Nro>100</ar:Nro>');
  });
});

describe('parseFECAESolicitarResponse — la respuesta de ARCA', () => {
  it('autorizado: devuelve CAE y vencimiento', () => {
    const xml = `<?xml version="1.0"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <ar:FECAESolicitarResponse xmlns:ar="http://ar.gov.afip.dif.FEV1/">
      <ar:FECAESolicitarResult>
        <ar:FeDetResp>
          <ar:FECAEDetResponse>
            <ar:Resultado>A</ar:Resultado>
            <ar:CbteDesde>101</ar:CbteDesde>
            <ar:CbteHasta>101</ar:CbteHasta>
            <ar:CAE>12345678901234</ar:CAE>
            <ar:CAEFchVto>20260915</ar:CAEFchVto>
          </ar:FECAEDetResponse>
        </ar:FeDetResp>
      </ar:FECAESolicitarResult>
    </ar:FECAESolicitarResponse>
  </soapenv:Body>
</soapenv:Envelope>`;

    const result = parseFECAESolicitarResponse(xml);
    expect(result.cae).toBe('12345678901234');
    expect(result.result).toBe('A');
    expect(result.cbteDesde).toBe(101);
    expect(result.errors).toHaveLength(0);
    expect(result.caeExpiresAt).not.toBeNull();
  });

  it('rechazado: devuelve los errores de ARCA, sin CAE', () => {
    const xml = `<?xml version="1.0"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <ar:FECAESolicitarResponse xmlns:ar="http://ar.gov.afip.dif.FEV1/">
      <ar:FECAESolicitarResult>
        <ar:Errors>
          <ar:Err>
            <ar:Code>10016</ar:Code>
            <ar:Msg>Fecha de comprobante atrasada</ar:Msg>
          </ar:Err>
        </ar:Errors>
        <ar:FeDetResp>
          <ar:FECAEDetResponse>
            <ar:Resultado>R</ar:Resultado>
          </ar:FECAEDetResponse>
        </ar:FeDetResp>
      </ar:FECAESolicitarResult>
    </ar:FECAESolicitarResponse>
  </soapenv:Body>
</soapenv:Envelope>`;

    const result = parseFECAESolicitarResponse(xml);
    expect(result.cae).toBeNull();
    expect(result.result).toBe('R');
    expect(result.errors).toEqual([{ code: '10016', message: 'Fecha de comprobante atrasada' }]);
  });

  it('un SOAP fault (ej. credenciales invalidas) tira error, no un resultado vacio', () => {
    const xml = `<?xml version="1.0"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <soapenv:Fault>
      <faultstring>Coe no autorizado</faultstring>
    </soapenv:Fault>
  </soapenv:Body>
</soapenv:Envelope>`;

    expect(() => parseFECAESolicitarResponse(xml)).toThrow(/Coe no autorizado/);
  });
});

describe('buildFECompUltimoAutorizadoRequest / parseFECompUltimoAutorizadoResponse', () => {
  it('pide el ultimo numero autorizado para un punto de venta y tipo', () => {
    const xml = buildFECompUltimoAutorizadoRequest({ ...AUTH, pointOfSale: 2, receiptType: 6 });
    expect(xml).toContain('<ar:PtoVta>2</ar:PtoVta>');
    expect(xml).toContain('<ar:CbteTipo>6</ar:CbteTipo>');
  });

  it('parsea el ultimo numero autorizado', () => {
    const xml = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <ar:FECompUltimoAutorizadoResponse xmlns:ar="http://ar.gov.afip.dif.FEV1/">
      <ar:FECompUltimoAutorizadoResult>
        <ar:CbteNro>245</ar:CbteNro>
      </ar:FECompUltimoAutorizadoResult>
    </ar:FECompUltimoAutorizadoResponse>
  </soapenv:Body>
</soapenv:Envelope>`;

    expect(parseFECompUltimoAutorizadoResponse(xml)).toBe(245);
  });

  it('sin numero (punto de venta nuevo), devuelve 0', () => {
    const xml = `<soapenv:Envelope><soapenv:Body>
      <ar:FECompUltimoAutorizadoResponse xmlns:ar="http://ar.gov.afip.dif.FEV1/">
        <ar:FECompUltimoAutorizadoResult></ar:FECompUltimoAutorizadoResult>
      </ar:FECompUltimoAutorizadoResponse>
    </soapenv:Body></soapenv:Envelope>`;

    expect(parseFECompUltimoAutorizadoResponse(xml)).toBe(0);
  });
});

describe('buildFEParamGetPtosVentaRequest / parseFEParamGetPtosVentaResponse', () => {
  it('parsea los puntos de venta habilitados', () => {
    const xml = `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">
  <soapenv:Body>
    <ar:FEParamGetPtosVentaResponse xmlns:ar="http://ar.gov.afip.dif.FEV1/">
      <ar:FEParamGetPtosVentaResult>
        <ar:ResultGet>
          <ar:PtoVenta>
            <ar:Nro>2</ar:Nro>
            <ar:EmisionTipo>CAE</ar:EmisionTipo>
            <ar:Bloqueado>N</ar:Bloqueado>
          </ar:PtoVenta>
          <ar:PtoVenta>
            <ar:Nro>5</ar:Nro>
            <ar:EmisionTipo>CAE - Ri Iva</ar:EmisionTipo>
            <ar:Bloqueado>N</ar:Bloqueado>
          </ar:PtoVenta>
        </ar:ResultGet>
      </ar:FEParamGetPtosVentaResult>
    </ar:FEParamGetPtosVentaResponse>
  </soapenv:Body>
</soapenv:Envelope>`;

    const points = parseFEParamGetPtosVentaResponse(xml);
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ number: 2, type: 'CAE', blockedAt: 'N' });
    // ARCA no siempre devuelve el string pelado "CAE": un punto de venta de
    // responsable inscripto trae "CAE - Ri Iva". El parser no debe asumir un
    // valor fijo.
    expect(points[1]).toMatchObject({ number: 5, type: 'CAE - Ri Iva' });
  });

  it('ignora bloques sin numero valido', () => {
    const xml = `<soapenv:Envelope><soapenv:Body>
      <ar:FEParamGetPtosVentaResponse xmlns:ar="http://ar.gov.afip.dif.FEV1/">
        <ar:FEParamGetPtosVentaResult><ar:ResultGet>
          <ar:PtoVenta><ar:EmisionTipo>CAE</ar:EmisionTipo></ar:PtoVenta>
        </ar:ResultGet></ar:FEParamGetPtosVentaResult>
      </ar:FEParamGetPtosVentaResponse>
    </soapenv:Body></soapenv:Envelope>`;

    expect(parseFEParamGetPtosVentaResponse(xml)).toHaveLength(0);
  });
});
