# Contributing / Cómo contribuir

Thanks for your interest! / ¡Gracias por tu interés!

## Ground rules / Reglas del juego

- Keep the packages **pure**: no database, no framework, no app-specific code. If a change needs one of those, it probably belongs in your application.
- Keep runtime dependencies at zero unless there is a very good reason.
- Every behavior change needs a test. Bug fixes need a regression test that fails before the fix.
- User-facing texts are in Spanish (Argentina) and must stay neutral: use the `{brand}`, `{Brand}`, `{settings}` and `{billing}` placeholders in `fiscal-errors.ts` instead of naming a product.
- Never commit real certificates, keys, tokens, CUITs of real people/companies, CAEs or customer data. Test fixtures must be obviously fake (for example CUIT `20-00000000-1`).

## Setup

```bash
corepack enable
pnpm install
pnpm build
pnpm test
```

Requires Node.js 20+ and pnpm 10.

## Pull requests

1. Open an issue first for anything bigger than a small fix.
2. Fork, create a branch, make the change with tests.
3. Run `pnpm build && pnpm test` and make sure both pass.
4. Update `CHANGELOG.md` under "Unreleased".
5. Open the PR and describe what changed and why.

Be kind and constructive. Issues and PRs in English or Spanish are both welcome. / Issues y PRs en inglés o castellano son bienvenidos.

By contributing you agree that your contribution is licensed under the MIT License.
