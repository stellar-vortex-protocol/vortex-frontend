# vortex-frontend

**Swap UI + solver portal for [Vortex Protocol](https://github.com/stellar-vortex-protocol).**

[![CI](https://github.com/stellar-vortex-protocol/vortex-frontend/actions/workflows/ci.yml/badge.svg)](https://github.com/stellar-vortex-protocol/vortex-frontend/actions/workflows/ci.yml)
[![Coverage](./coverage-badge.svg)](./coverage/)
[![Bundle Size](./bundle-size-badge.svg)](./scripts/check-bundle-size.mjs)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

Next.js 14 app providing the user-facing swap interface, intent explorer,
and solver dashboard. Built with TypeScript, Tailwind CSS, Zustand, and
SWR, with Freighter wallet integration for signing swaps and solver
registrations. Part of the multi-repo Vortex stack — see also
[`vortex-contract`](https://github.com/stellar-vortex-protocol/vortex-contract) and
[`vortex-backend`](https://github.com/stellar-vortex-protocol/vortex-backend).

---

## Pages

| Route | File | Description |
|---|---|---|
| `/` | `src/app/page.tsx` | Swap interface, live fills feed, and intent pipeline overview |
| `/analytics` | `src/app/analytics/page.tsx` | Protocol aggregation view for volume, route trends, and status distribution over the loaded live intent feed |
| `/explore` | `src/app/explore/page.tsx` | Browse all intents with status/chain filters, sorting, and pagination |
| `/explore/[id]` | `src/app/explore/[id]/page.tsx` | Single intent detail, with a settlement tx link once filled |
| `/solve` | `src/app/solve/page.tsx` | Solver leaderboard (sortable, time windows, filters, CSV), live open-intents board, and the solver registration wizard. State is URL-synced (`?tab=`, `?window=`, `?sort=`, `?step=` …) |
| `/solve/[address]` | `src/app/solve/[address]/page.tsx` | Solver profile: performance charts, coverage, fill history, penalties |
| `/solve/dashboard` | `src/app/solve/dashboard/page.tsx` | "My solver" dashboard for the connected solver wallet |
| `/solve/compare` | `src/app/solve/compare/page.tsx` | Side-by-side comparison of up to three solvers (`?a=&b=&c=`) |
| `/api/verify-solver` | `src/app/api/verify-solver/route.ts` | Server-side, SSRF-guarded stellar.toml fetch for solver home-domain badges (display only; see `docs/security-audit.md`) |
| `/api/account-status` | `src/app/api/account-status/route.ts` | Same-origin Horizon proxy used by the registration wizard's "account funded" check |
| `/governance` | `src/app/governance/page.tsx` | Governance proposals list and voting overview |
| `/governance/[id]` | `src/app/governance/[id]/page.tsx` | Governance proposal detail view with wallet-gated comment discussion thread and, for minimum-bond proposals, an impact preview ("N of M current solvers would no longer qualify", from `src/lib/governanceImpact.ts`) |
| `/requests` | `src/app/requests/page.tsx` | Community chain/token support requests: a connected wallet can request a chain or token (rejected with a clear message if it's already in `marketData.ts` or already requested) and upvote requests once each, sorted by upvotes. Backed by the in-memory mock `src/lib/supportRequestStore.ts` (same pattern as the governance mock store), so data resets on reload until a backend endpoint exists. A standalone route rather than a governance tab, because it's lightweight signal-gathering, not a parameter proposal with a vote |
| `/contributors` | `src/app/contributors/page.tsx` | Drips Wave contribution transparency dashboard parsing repository issue metrics |
| `/privacy` | `src/app/privacy/page.tsx` | Privacy & local-data center: inventory, export, clear, private mode |
| `/api/contributors` | `src/app/api/contributors/route.ts` | Cached server-side proxy for GitHub contributors (1 h revalidate, stale-while-error). `page` and `per_page` (max 100) select a page; the response carries `pagination` metadata |
| `/api/health` | `src/app/api/health/route.ts` | JSON `{ status, version, commit, uptime }` for the uptime monitor; no secrets or config |
| `/api/issue-prs` | `src/app/api/issue-prs/route.ts` | Resolves completed Wave issue numbers (`?ids=1,2`) to their merged closing PR via the GitHub timeline API (1 h cache, fails soft to no link) |
| `/governance/archive/export` | `src/app/governance/archive/export/route.ts` | `text/csv` download of the archive rows matching the active filters (same filter code as the page, formula-injection safe, capped at 5000 rows) |
| `/governance/calls` | `src/app/governance/calls/page.tsx` | Static archive of community call notes from `docs/calls/*.md` (see `docs/community-calls.md`) |

---

## Features

- **Wallet** — connect/disconnect Freighter, with the session persisted across reloads and silently restored (no popup) as long as the extension still allows the site.
- **Swaps** — live quotes over SWR, submitted end-to-end with Freighter signing.
- **Live data** — the homepage feed and the explorer both layer a WebSocket subscription on top of their REST snapshot, with a "Live"/"Polling" indicator reflecting actual socket state.
- **Solvers** — browse the leaderboard, accept open intents, and register a new solver (Stellar address + bond, validated client-side before submission).
- **Notifications** — a shared toast system surfaces the outcome of swaps, intent acceptance, solver registration, and wallet connection.
- **Responsive + accessible** — a mobile nav menu, ARIA-labeled forms/tabs/filters, a skip-to-content link, and keyboard-operable controls throughout.

---

## Local Development

### Prerequisites

- Node.js 20 (specified in `.nvmrc`)
- A running [`vortex-backend`](https://github.com/stellar-vortex-protocol/vortex-backend) relay (set its URL in `.env.local`)

#### Node Version Setup

This project enforces Node.js version 20. The `.nvmrc` file specifies the required version, and husky hooks will validate it on checkout.

If you use a Node version manager (nvm, fnm, volta, asdf, etc.), install the correct version:

```bash
# For nvm
nvm install && nvm use

# For fnm
fnm use

# For other managers, see their documentation
```

Then proceed with setup:

```bash
npm install
cp .env.example .env.local
npm run doctor # checks Node, env, lockfile, hooks, Playwright, ports and backend; prints a fix for each problem
npm run dev    # http://localhost:3000
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the 10-minute quick start and the common-failures table.

**Running without a backend:** `npm run dev:mock` serves the frontend against the in-browser MSW mock API (`src/mocks/`), so no relay is needed. Append `?mock=empty`, `?mock=error`, `?mock=slow` or `?mock=large` to a URL to reproduce those UI states. See [docs/testing.md](docs/testing.md#mock-api-msw) for the scenario catalogue.

### Required Environment Variables

| Variable                               | Where to get the value                                        |
| -------------------------------------- | ------------------------------------------------------------- |
| `NEXT_PUBLIC_API_URL`                  | URL of your running `vortex-backend` relay                    |
| `NEXT_PUBLIC_WS_URL`                   | WebSocket URL of the relay (usually with `/ws` path)          |
| `NEXT_PUBLIC_NETWORK`                  | Stellar network: `testnet`, `futurenet`, or `mainnet`         |
| `NEXT_PUBLIC_SETTLEMENT_CONTRACT`      | Settlement contract ID from `vortex-contract` deployment      |
| `NEXT_PUBLIC_SOLVER_REGISTRY_CONTRACT` | Solver registry contract ID from `vortex-contract` deployment |
| `NEXT_PUBLIC_SITE_URL`                 | Canonical site origin, used for absolute Open Graph image URLs |
| `NEXT_PUBLIC_SLASH_EVENTS_MOCK`        | Optional. `true` serves mock penalty events until the relay exposes `/slash-events` |
| `NEXT_PUBLIC_MOCK_API`                 | Optional. Set to `1` by `npm run dev:mock` to serve the MSW mock API (see [docs/testing.md](docs/testing.md#mock-api-msw)) |

Optional, **server-only** (never prefix with `NEXT_PUBLIC_`):

| Variable       | Purpose |
| -------------- | ------- |
| `GITHUB_TOKEN` | Raises the GitHub API rate limit for `/api/contributors` and `/api/issue-prs` (read-only, no scopes needed). Without it the route still works, and falls back to the last good response or a bundled snapshot when rate-limited. |

---

## Deployment

### Automated Production Deployment

This repository includes a GitHub Actions workflow (`.github/workflows/deploy.yml`) that automatically deploys the application to Vercel on every merge to `main`.

### Setup Production Deployment

To enable automated deployments, configure the following secrets in your GitHub repository settings:

**Vercel Secrets:**
- `VERCEL_TOKEN` — Vercel API token ([create here](https://vercel.com/account/tokens))
- `VERCEL_ORG_ID` — Your Vercel organization ID
- `VERCEL_PROJECT_ID` — Your Vercel project ID

**Environment Variables (production):**
- `NEXT_PUBLIC_API_URL` — Production `vortex-backend` relay URL
- `NEXT_PUBLIC_WS_URL` — Production WebSocket URL
- `NEXT_PUBLIC_NETWORK` — Production Stellar network
- `NEXT_PUBLIC_SETTLEMENT_CONTRACT` — Production contract ID
- `NEXT_PUBLIC_SOLVER_REGISTRY_CONTRACT` — Production contract ID

### Deployment Process

1. **Build**: Code is compiled and Next.js build artifacts are generated
2. **Deploy**: Artifacts are deployed to Vercel using production environment variables
3. **Verification**: Deployment status is recorded and summarized in the GitHub Actions log

The workflow runs only on merges to `main`, not on every PR.

### PR Preview Deployments

Pull requests automatically receive live preview deployments to facilitate visual review. Each PR preview:

- **Updates automatically** as new commits are pushed
- **Uses staging backend** (testnet) to isolate testing from production
- **Includes a comment** with the preview URL when deployment succeeds
- **Gracefully handles** fork PRs by explaining local setup instead

#### Fork PR Limitations

For security, pull requests from forks do not receive preview deployments. This prevents exposing deployment credentials. Contributors from forks can:

1. Clone the repository
2. Checkout the PR branch
3. Run `npm run dev` locally with their own `.env.local` configuration
4. Test changes with a local backend instance

#### Setup PR Preview

PR previews require the same Vercel configuration as production deployments (see section above). Additionally, you can configure staging-specific environment variables:

- `NEXT_PUBLIC_PREVIEW_API_URL` — Staging backend URL
- `NEXT_PUBLIC_PREVIEW_WS_URL` — Staging WebSocket URL
- `NEXT_PUBLIC_PREVIEW_NETWORK` — Staging network (e.g., `testnet`)
- `NEXT_PUBLIC_PREVIEW_SETTLEMENT_CONTRACT` — Staging contract ID
- `NEXT_PUBLIC_PREVIEW_SOLVER_REGISTRY_CONTRACT` — Staging contract ID

If preview-specific variables are not set, the workflow uses sensible defaults pointing to testnet.

### Scripts

| Script                       | Description                                                       |
| ---------------------------- | ----------------------------------------------------------------- |
| `npm run dev`                | Start Next.js local development server                            |
| `npm run dev:mock`           | Start the dev server against the MSW mock API (no relay needed; `?mock=empty\|error\|slow\|large`) |
| `npm run build`              | Compile and bundle production application                         |
| `npm run start`              | Serve production build locally                                    |
| `npm run lint`               | Run ESLint across codebase                                        |
| `npm run check:editorconfig` | Verify formatting consistency with `.editorconfig`                |
| `npm run check:env`          | Check env vars, `.env.example` and this README against `src/lib/env-schema.mjs` |
| `npm run check:i18n`         | Check locale catalogs, `t()` keys and hard-coded JSX text (see docs/architecture.md) |
| `npm run check:manifest`     | Fail on duplicate `package.json` keys or npm scripts that are referenced but not defined |
| `npm run typecheck`          | Run strict TypeScript typechecking (`tsc --noEmit`)               |
| `npm test`                   | Run the Vitest test suite                                         |
| `npm run test:coverage`      | Run tests with V8 coverage reports                                |
| `npm run test:e2e`           | Run the Playwright end-to-end suite (`e2e/`)                      |
| `npm run storybook`          | Start Storybook on http://localhost:6006                          |
| `npm run build:storybook`    | Build the static Storybook into `storybook-static/`               |
| `npm run test:visual`        | Run the Storybook visual regression specs (`.storybook/playwright/`) |

---

## Staging Environment & QA

A dedicated staging environment is configured for demoing features, verifying pull requests, and QA testing against realistic synthetic datasets without requiring live mainnet funds or local relay infrastructure.

### Connecting to Staging

1. Copy the staging configuration template:
   ```bash
   cp .env.staging.example .env.local
   ```
2. Start the development server against the staging relay:
   ```bash
   npm run dev
   ```

### Staging Architecture & Synthetic Datasets

The staging deployment targets Stellar Testnet and connects to a staging relay seeded with synthetic test datasets:

- **Intents:** Spans all lifecycle states (`pending`, `accepted`, `filled`, `failed`) across supported chains (Stellar, Ethereum, Arbitrum, Polygon).
- **Solvers:** Multiple solver profiles with varying bond sizes, completion volumes, and latency profiles to validate leaderboard rendering and edge cases.
- **Data Seeding Script:** Maintainers can seed or reset staging data using:
  ```bash
  npm run seed:staging -- --api-url <STAGING_RELAY_URL>
  ```
  Both arguments are optional, and the `--` is required for npm to forward them to the script:
  - `--api-url <url>`: relay to seed. Defaults to `NEXT_PUBLIC_API_URL` from the shell environment, then `https://staging-api.vortex-protocol.org`.
  - `--dry-run`: print a summary without sending a request.

---

## Operations & Monitoring

### Staging Synthetic Checks

A scheduled Playwright run (`.github/workflows/uptime-check.yml`) exercises the user path on staging every 15 minutes: page load, relay `/health`, live feed, WebSocket open, and a quote request. Failures open or update a single `incident` issue, and recovery closes it. Runbook, configuration, and the status page are in [`docs/synthetic-monitoring.md`](./docs/synthetic-monitoring.md).

---

## Code Standards

- **Formatting:** Enforced via `.editorconfig` (UTF-8, 2 spaces, LF line endings, trailing whitespace trimming). Validated in CI via `npm run check:editorconfig`.
- **TypeScript:** Configured with hardened strictness flags (`noImplicitOverride`, `noPropertyAccessFromIndexSignature`, `noUnusedLocals`, `noUnusedParameters`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). Checked via `npm run typecheck`.

---

### Bundle Analysis

To generate a visual breakdown of the production bundle, build with the `ANALYZE=true` flag:

```bash
ANALYZE=true npm run build
```

This generates an interactive treemap visualization in `.next-analyze/` showing what modules contribute to bundle size. Open `client.html` in your browser to explore the breakdown.

The CI pipeline automatically generates and uploads bundle analysis reports on every build as a downloadable artifact, making it easy to spot size regressions in pull requests.

### Visual Regression Testing

Storybook components are tested for visual regressions using Playwright. This catches unintended CSS changes that might break component appearance.

**Run locally:**

```bash
npm run storybook      # Start Storybook dev server on http://localhost:6006
npm run build:storybook # Build Storybook static site
npm run test:visual    # Run visual regression tests
```

**Workflow:**

1. Tests run against the built Storybook (`storybook-static/`)
2. Playwright captures screenshots of all story variants
3. Screenshots are compared against baseline images
4. Differences are reported as test failures
5. CI artifacts include a visual regression report with diffs

**First time setup / Updating baselines:**

When adding new stories or intentionally changing component styles, update the baseline snapshots:

```bash
npm run build:storybook
npm run test:visual -- --update
```

Commit the updated baseline images in `.storybook/playwright/` so future runs have a reference point.

The CI pipeline runs visual regression tests on every build, preventing CSS regressions from reaching production.

## Troubleshooting

### Freighter not detected

- Make sure the [Freighter](https://freighter.app/) extension is installed and unlocked.
- On Firefox, ensure the extension is enabled for the current container or profile.
- If you see "Freighter extension is not installed or enabled", try reloading the page after unlocking the extension.

### Backend relay not running or `.env.local` misconfigured

- Confirm `vortex-backend` is running and the relay is reachable.
- Verify `NEXT_PUBLIC_API_URL` in `.env/local` points to the correct backend origin.
- If `NEXT_PUBLIC_WS_URL` is missing, live feeds will silently fall back to polling only.
- Restart the dev server after changing `.env.local`.

### Wrong Node version

- This project requires **Node.js 20+**. Confirm with `node -v`.
- If you use `nvm` or `fnm`, run `nvm install && nvm use` (or the equivalent) from the repo root.

---

## Roadmap

- [x] Wallet integration — connect Freighter, sign swaps and solver registrations, persist sessions
- [x] Intent explorer page (`/explore`) — browse all intents with filtering, sorting, and pagination
- [x] Live WebSocket feeds for fills and open intents
- [x] Shared toast/notification system
- [x] Mobile responsive nav, accessibility pass
- [ ] Per-wallet swap history / "my intents" view
- [ ] Solver reputation detail (fill history, uptime over time)
- [ ] Localization

Quarterly community reports on protocol activity, shipped changes and governance
live in [`docs/reports/`](./docs/reports/): start with the latest,
[2026 Q3](./docs/reports/2026-q3.md), or the [template](./docs/reports/TEMPLATE.md).

---

## Contributing

### Code Ownership & Review Requirements

This repository uses a [CODEOWNERS](./.github/CODEOWNERS) file to automatically assign reviewers based on the paths changed in a pull request. Critical areas like wallet storage (`src/store/wallet.ts`), API logic (`src/lib/api.ts`), solver registration, and CI/CD workflows require approval from designated maintainers before merging.

For more details, see the [CODEOWNERS](./.github/CODEOWNERS) file.

### Security Practices

- **Pinned Actions**: All GitHub Actions used in CI/CD workflows are pinned to specific commit SHAs (not mutable version tags) to prevent supply-chain attacks. Version comments are included for readability.
- **Dependabot**: Automatically maintains SHA pins via weekly GitHub Actions updates. Review and merge Dependabot PRs to stay current with security patches.
- **Minimal Permissions**: Workflows declare only the minimum required permissions (`contents: read`, `checks: write`) following the principle of least privilege.

### Issue Complexity Labels

Issues on the Wave tracker use the following complexity labels with corresponding point values to help contributors find tasks that match their availability:

| Label   | Points | Description                                               |
| ------- | ------ | --------------------------------------------------------- |
| Trivial | 1      | Small fix, typo, or minor change — quick to complete      |
| Medium  | 3      | Feature work or bug fix requiring moderate investigation  |
| High    | 5      | Significant implementation effort or architectural change |

See our repository [CONTRIBUTING.md](./CONTRIBUTING.md) and [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md) for contribution rules and community standards.

## Security

Please read the [security policy](./SECURITY.md) before reporting a potential
vulnerability. Use GitHub's private vulnerability reporting flow rather than a
public issue for security-sensitive details.

## License

[MIT](./LICENSE) © 2025 Vortex Protocol Contributors

## Handsoff notes

<!-- handsoff-issue-895 -->
- #895: Toast notifications never reach the screen reader

<!-- handsoff-issue-970 -->
- #970: `docs/configuration.md` still documents the removed `NEXT_PUBLIC_LEGACY_QUOTE_API` flag

<!-- handsoff-issue-964 -->
- #964: Proposal detail page fetches the full proposal list to find one proposal
