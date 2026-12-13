# Security Policy / Política de seguridad

## Supported versions

Only the latest published minor version of each package receives security fixes.

## Reporting a vulnerability / Cómo reportar una vulnerabilidad

**Please do not open a public issue for security problems.**

Use GitHub's private vulnerability reporting: go to the **Security** tab of this repository and click **Report a vulnerability**. / Usá el reporte privado de vulnerabilidades de GitHub: pestaña **Security** del repositorio, **Report a vulnerability**.

Include: the affected package and version, a description, steps to reproduce, and the impact. You can expect an acknowledgement within a few days; this is a volunteer-maintained project, so fix times depend on severity and availability.

## Scope

Examples of what is in scope: signature verification bypass in `verifyMpWebhookSignature`, a reconciliation flaw that lets one payment confirm several sales, XML injection in the WSFE request builders.

Out of scope: vulnerabilities in ARCA/AFIP or Mercado Pago services themselves, and misuse of credentials by the application that integrates these packages. Never share real certificates, private keys or access tokens in a report.
