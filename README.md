# arca-wsfe-core

**[English](#english) · [Español](#español)**

---

## English

Small, dependency-free TypeScript building blocks for commerce software in Argentina. Two independent packages, no database, no framework, no vendor lock-in: they take plain values in and return plain values out.

| Package | What it does |
|---|---|
| [`@marianoudelgado/fiscal-arca`](packages/fiscal-arca) | ARCA/AFIP electronic invoicing (**WSFE**): builds and parses the SOAP/XML (CAE request, last authorized voucher, points of sale), maps ARCA errors to human-readable Spanish messages (with retry / do-not-retry classification), computes the voucher date in the right time zone, decides corrective retries (incl. the date floor of error 10016) and builds the fiscal QR URL. |
| [`@marianoudelgado/mercadopago-core`](packages/mercadopago-core) | Mercado Pago: webhook signature verification (`x-signature`), Access Token validation, and reconciliation of "declared as paid by transfer" sales against real payments, so one real payment can only confirm one sale (fake-transfer-screenshot fraud). |

**Not included, on purpose:** WSAA login (certificate / token and sign), persistence, and anything about *what* you invoice. You bring the credentials and storage; these packages know how to talk to ARCA and Mercado Pago.

### Install

Once published to npm:

```bash
npm install @marianoudelgado/fiscal-arca
npm install @marianoudelgado/mercadopago-core
```

Requires Node.js 20+ (uses global `fetch`; the QR helper uses `Buffer`).

### Usage: ARCA invoicing (WSFE)

```ts
import {
  buildFECompUltimoAutorizadoRequest,
  parseFECompUltimoAutorizadoResponse,
  buildFECAESolicitarRequest,
  parseFECAESolicitarResponse,
  callWsfe,
  calculateAmounts,
  fechaComprobanteAfip,
  mapFiscalError,
  buildArcaQrUrl,
} from '@marianoudelgado/fiscal-arca';

// token/sign come from your own WSAA login; cuit is the issuer's CUIT.
const auth = { token, sign, cuit: '20000000001' };
const pointOfSale = 1;
const receiptType = 11; // Factura C

// 1. Last authorized voucher number
const lastXml = await callWsfe(
  'homologation', // or 'production'
  buildFECompUltimoAutorizadoRequest({ ...auth, pointOfSale, receiptType }),
  'FECompUltimoAutorizado',
);
const last = parseFECompUltimoAutorizadoResponse(lastXml);

// 2. Request the CAE (amounts as strings, e.g. "1500.00")
const responseXml = await callWsfe(
  'homologation',
  buildFECAESolicitarRequest({
    ...auth,
    pointOfSale,
    receiptType,
    receiptNumber: last + 1,
    cbteFch: fechaComprobanteAfip(new Date()), // YYYYMMDD in the right time zone
    ...calculateAmounts(1500, 'C'),            // { netAmount, vatAmount, exemptAmount, totalAmount }
  }),
  'FECAESolicitar',
);
const result = parseFECAESolicitarResponse(responseXml);

if (result.result === 'A' && result.cae) {
  console.log('CAE', result.cae, result.caeExpiresAt);
} else {
  // Human-readable messages, with a retriable flag. Customize the wording:
  for (const raw of [...result.errors, ...result.observations]) {
    const msg = mapFiscalError(raw, { brandName: 'Acme POS', settingsLocation: 'Settings > Invoicing' });
    console.log(msg.title, '-', msg.action, msg.retriable ? '(will retry)' : '(needs a person)');
  }
}
```

Every user-facing text can be customized with `brandName`, `settingsLocation` and `billingScreen`; by default they are neutral ("el sistema", "la configuracion de facturacion ARCA").

### Usage: Mercado Pago

```ts
import {
  verifyMpWebhookSignature,
  validateMpAccessToken,
  conciliarPagos,
} from '@marianoudelgado/mercadopago-core';

// Webhook: verify before trusting the notification
const check = verifyMpWebhookSignature({
  signatureHeader: req.headers['x-signature'] as string | undefined,
  requestIdHeader: req.headers['x-request-id'] as string | undefined,
  dataId: req.query['data.id'] as string | undefined,
  secret: process.env.MP_WEBHOOK_SECRET!,
});
if (!check.ok) return res.status(401).end(check.reason);

// Validate a merchant's Access Token when they paste it
const info = await validateMpAccessToken(accessToken); // { userId, nickname?, siteId? }

// Reconcile "paid by transfer" sales against real payments (one payment confirms one sale)
const verdicts = conciliarPagos(
  [{ id: 'sale-1', total: '1500.00', at: new Date() }],
  [{ id: 'pay-1', amount: 1500, approvedAt: new Date() }],
  { ahora: new Date() },
);
// verdicts[0].status: 'confirmed' | 'pending' | 'not_found'
```

### Development

```bash
pnpm install
pnpm build
pnpm test
```

### Disclaimer

Not affiliated with, endorsed by, or sponsored by ARCA/AFIP or Mercado Pago. The software is provided "as is" (see [LICENSE](LICENSE)); always validate in ARCA's homologation environment before issuing real vouchers, and check the current ARCA/Mercado Pago documentation.

---

## Español

Piezas chicas de TypeScript, sin dependencias, para software de comercios en Argentina. Dos paquetes independientes, sin base de datos, sin framework y sin atarte a nada: reciben valores simples y devuelven valores simples.

| Paquete | Qué hace |
|---|---|
| [`@marianoudelgado/fiscal-arca`](packages/fiscal-arca) | Facturación electrónica ARCA/AFIP (**WSFE**): arma y parsea el SOAP/XML (pedido de CAE, último comprobante autorizado, puntos de venta), traduce los errores de ARCA a mensajes en castellano claro (con clasificación reintentable / no reintentable), calcula la fecha del comprobante en la zona horaria correcta, decide reintentos correctivos (incluido el piso de fecha del error 10016) y arma la URL del QR fiscal. |
| [`@marianoudelgado/mercadopago-core`](packages/mercadopago-core) | Mercado Pago: verificación de la firma del webhook (`x-signature`), validación del Access Token y conciliación de ventas "cobradas por transferencia" contra pagos reales, de modo que un pago real confirme una sola venta (fraude del comprobante de transferencia falso). |

**Lo que NO incluye, a propósito:** el login WSAA (certificado, token y sign), la persistencia y todo lo que tenga que ver con *qué* facturás. Las credenciales y el almacenamiento los ponés vos; estos paquetes saben cómo hablar con ARCA y con Mercado Pago.

### Instalación

Una vez publicados en npm:

```bash
npm install @marianoudelgado/fiscal-arca
npm install @marianoudelgado/mercadopago-core
```

Requiere Node.js 20+ (usa `fetch` global; el helper de QR usa `Buffer`).

### Uso: facturación ARCA (WSFE)

El ejemplo en inglés de arriba funciona igual: `token` y `sign` salen de tu propio login WSAA, `cuit` es el CUIT del emisor, y los importes van como string (`"1500.00"`). Los mensajes de error se personalizan así:

```ts
const msg = mapFiscalError(
  { code: '10005', message: 'Punto de venta no habilitado' },
  { brandName: 'Mi Sistema', settingsLocation: 'Ajustes > Facturación', billingScreen: 'Comprobantes' },
);
// msg.title, msg.message, msg.action, msg.category, msg.retriable
```

Sin opciones, los textos son neutros ("el sistema", "la configuracion de facturacion ARCA").

### Uso: Mercado Pago

El ejemplo de arriba también aplica: `verifyMpWebhookSignature` antes de confiar en la notificación, `validateMpAccessToken` cuando el comercio pega su token, y `conciliarPagos` para cruzar ventas contra pagos reales.

### Desarrollo

```bash
pnpm install
pnpm build
pnpm test
```

### Aviso

No tiene relación con ARCA/AFIP ni con Mercado Pago, ni está avalado por ellos. El software se entrega "tal cual" (ver [LICENSE](LICENSE)); validá siempre en el ambiente de homologación de ARCA antes de emitir comprobantes reales y revisá la documentación vigente de ARCA y de Mercado Pago.
