# Changelog

All notable changes to this repository are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the packages follow [Semantic Versioning](https://semver.org/).

## Unreleased

### @marianoudelgado/fiscal-arca 0.1.0
- First public release, extracted from a private project.
- WSFE protocol: SOAP builders and parsers for `FECAESolicitar`, `FECompUltimoAutorizado` and `FEParamGetPtosVenta`, `callWsfe`, amounts and receipt type helpers.
- Error mapping to human-readable Spanish with retry classification; wording customizable through `brandName`, `settingsLocation` and `billingScreen` (also accepted by `avisoParaElCajero`).
- Voucher dates in the right time zone, corrective retry (including the date floor of error 10016), fiscal QR.
- Local guard codes are `LOCAL_DATE_OUT_OF_WINDOW` and `LOCAL_NUMBER_ALREADY_USED`.

### @marianoudelgado/mercadopago-core 0.1.0
- First public release, extracted from a private project.
- Webhook signature verification (accepts `ts` in milliseconds and a lowercase `data.id`, as Mercado Pago sends them), Access Token validation, and payment-vs-declared-sale reconciliation.
- The default reconciliation day zone is `America/Argentina/Buenos_Aires`.
