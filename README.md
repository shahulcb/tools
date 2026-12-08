# Printdesk

Browser-based ID card, photo and PDF tools for print shops and service centres. "Printdesk" is a placeholder name, set in `src/config/brand.ts`.

Files are processed on the user's device. The app has no database, no file storage and no analytics.

## Setup

Requires Node 24 or newer and pnpm.

```bash
pnpm install
pnpm dev          # http://localhost:3000
```

## Scripts

| Command | Purpose |
|---|---|
| `pnpm build` | Production build |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | TypeScript, strict mode |
| `pnpm test` | Unit tests (Vitest) |
| `pnpm test:e2e` | End-to-end tests (Playwright). Run `pnpm build` first. |

## Where things live

| Path | Contents |
|---|---|
| `src/config/tools.ts` | The tool list. The dashboard, sidebar and command palette all read from it. |
| `src/components/shell/` | Sidebar, top bar, command palette |
| `src/components/tool/` | Shared Upload → Adjust → Export layout and dropzone |
| `src/components/ui/` | Base components in the shadcn/ui style |
| `src/lib/files/` | File validation by content (magic bytes) |
| `src/app/globals.css` | Colour tokens for light and dark themes |

## Deployment

Deploy to Vercel as a standard Next.js app. There are no services to run alongside it.
