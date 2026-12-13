# @marianoudelgado/fiscal-arca

**EN:** Pure ARCA/AFIP electronic invoicing (WSFE) core for TypeScript: SOAP request builders and response parsers, human-readable error mapping with retry classification, voucher dates in the right time zone, corrective retry logic and fiscal QR. No database, no WSAA, no framework.

**ES:** Núcleo puro de facturación electrónica ARCA/AFIP (WSFE) en TypeScript: armado y parseo de SOAP, errores de ARCA traducidos a lenguaje claro (con clasificación de reintento), fechas de comprobante en la zona horaria correcta, reintento correctivo y QR fiscal. Sin base de datos, sin WSAA, sin framework.

Full usage examples / ejemplos completos: see the [repository README](../../README.md).

## API

**WSFE protocol** (`wsfe-protocol`)
- `buildFECAESolicitarRequest` / `parseFECAESolicitarResponse`: request and read the CAE.
- `buildFECompUltimoAutorizadoRequest` / `parseFECompUltimoAutorizadoResponse`: last authorized voucher.
- `buildFEParamGetPtosVentaRequest` / `parseFEParamGetPtosVentaResponse`: enabled points of sale.
- `callWsfe(environment, soapBody, soapAction)`: the actual `fetch` to homologation or production.
- `calculateAmounts(total, receiptType)`: net / VAT split (21% for A/B, none for C).
- `getReceiptTypeCode`, `getReceiptTypeName`, `getCreditNoteTypeCode`, `getCreditNoteTypeForReceipt`.

**Errors** (`fiscal-errors`): `mapFiscalError`, `mapFiscalMessages`, `shouldRetryRejectedAfipResponse`, `applyFiscalTexts`. Wording is customizable (`brandName`, `settingsLocation`, `billingScreen`).

**Dates** (`fecha-comprobante`): `fechaComprobanteAfip`, `formatFechaAfip`, `parseFechaAfip`.

**Corrective retry** (`reintento-correctivo`): `clasificarCorreccion`, `fechaDeReintento` (includes the date floor required by error 10016 when you pass the last authorized voucher date).

**Counter notice** (`aviso-al-cajero`): `avisoParaElCajero`: turns a voucher state into a plain message for the person at the register.

**Fiscal QR** (`arca-qr`): `buildArcaQrPayload`, `buildArcaQrUrl`.

## What you build yourself / Lo que armás vos

1. WSAA login and per-merchant credentials (certificate, key, CUIT, point of sale).
2. Persistence of the result (authorized / rejected, CAE, number).
3. What "the thing being invoiced" is in your domain (sale, order, appointment...).

License: MIT.
