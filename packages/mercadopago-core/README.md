# @marianoudelgado/mercadopago-core

**EN:** Pure Mercado Pago core for TypeScript: webhook signature verification, Access Token validation and reconciliation of declared transfers against real payments (one real payment can only confirm one sale). No database.

**ES:** Núcleo puro de Mercado Pago en TypeScript: verificación de la firma del webhook, validación del Access Token y conciliación de transferencias declaradas contra pagos reales (un pago real confirma una sola venta). Sin base de datos.

Full usage examples / ejemplos completos: see the [repository README](../../README.md).

## API

- `verifyMpWebhookSignature({ signatureHeader, requestIdHeader, dataId, secret, maxAgeSeconds? })` → `{ ok: true } | { ok: false, reason }`. Accepts `ts` in seconds or milliseconds and a lowercase `data.id`, as Mercado Pago sends them.
- `validateMpAccessToken(token)` → `{ userId, nickname?, siteId? }` (calls `GET /users/me`; throws a user-readable error on 401/403/5xx).
- `conciliarPagos(ventas, pagos, { ahora, pagosYaUsados? })` → one verdict per sale: `confirmed`, `pending` or `not_found`. Window: from the start of the sale's day (`America/Argentina/Buenos_Aires` by default, see `inicioDelDia`) until 3 h later; it never guesses between ambiguous payments.
- `montoCoincide`, `inicioDelDia`, `inicioVentana`, `VENTANA_ANTES_MS`, `VENTANA_DESPUES_MS`.

License: MIT.
