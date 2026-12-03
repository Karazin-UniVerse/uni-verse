<div align="center">

# UniVerse

**Digital Academic Hub for V. N. Karazin Kharkiv National University**

[![CI](https://github.com/Karazin-UniVerse/uni-verse/actions/workflows/ci.yml/badge.svg)](https://github.com/Karazin-UniVerse/uni-verse/actions/workflows/ci.yml)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=Karazin-UniVerse_uni-verse&metric=alert_status)](https://sonarcloud.io/dashboard?id=Karazin-UniVerse_uni-verse)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=Karazin-UniVerse_uni-verse&metric=coverage)](https://sonarcloud.io/dashboard?id=Karazin-UniVerse_uni-verse)
[![Code Smells](https://sonarcloud.io/api/project_badges/measure?project=Karazin-UniVerse_uni-verse&metric=code_smells)](https://sonarcloud.io/dashboard?id=Karazin-UniVerse_uni-verse)

![Next.js 16](https://img.shields.io/badge/Next.js_16-000000?style=flat&logo=nextdotjs&logoColor=white)
![React 19](https://img.shields.io/badge/React_19-20232A?style=flat&logo=react&logoColor=61DAFB)
![NestJS](https://img.shields.io/badge/NestJS-E0234E?style=flat&logo=nestjs&logoColor=white)
![TypeScript 6](https://img.shields.io/badge/TypeScript_6-3178C6?style=flat&logo=typescript&logoColor=white)
![Prisma 7](https://img.shields.io/badge/Prisma_7-2D3748?style=flat&logo=prisma&logoColor=white)
![PostgreSQL 16](https://img.shields.io/badge/PostgreSQL_16-4169E1?style=flat&logo=postgresql&logoColor=white)
![Turborepo](https://img.shields.io/badge/Turborepo-EF4444?style=flat&logo=turborepo&logoColor=white)
![pnpm 10](https://img.shields.io/badge/pnpm_10-F69220?style=flat&logo=pnpm&logoColor=white)

[Quickstart](#-quickstart) · [Architecture](#-architecture) · [Scripts](#-scripts) · [Workflow](#-workflow) · [Docs](#-documentation)

</div>

UniVerse is a full-stack monorepo powering **UniHub** — the student portal uniting Moodle LMS courses, grades, and assignments, academic timetables, the student opportunities catalog, and university Google Workspace SSO.

---

## ⚡ Quickstart

**Prerequisites:** `Node.js` 22 or 24 (LTS) · `pnpm` 10 (`corepack enable && corepack prepare pnpm@10.0.0 --activate`) · `Git` 2.40+ · `PostgreSQL` 16+ _(local backend only)_ · `Python` 3.11+ & `Grip` 0.5.0 _(required to push; see [docs/grip.md](docs/grip.md))_.

### Interactive Setup (Recommended)

```bash
git clone https://github.com/Karazin-UniVerse/uni-verse.git
cd uni-verse
pnpm dev:https
```

The wizard configures your environment and starts the right servers:

- **Frontend-only** (`https://api.universemvp.tech`) — develops UI against live Moodle data over local self-signed HTTPS without local NestJS or PostgreSQL. Use `pnpm dev:select` if you prefer plain HTTP.
- **Fullstack** (`http://localhost:3001`) — writes `.env` and `packages/backend/.env`, generates Prisma Client (`pnpm db:generate`), optionally syncs the schema (`pnpm db:migrate`), and runs `pnpm dev` over HTTP.

| Service           | Local URL                                        | Notes                                                    |
| :---------------- | :----------------------------------------------- | :------------------------------------------------------- |
| **UniHub Portal** | [https://localhost:3000](https://localhost:3000) | Next.js 16 student portal (`http://` with local backend) |
| **Backend API**   | [http://localhost:3001](http://localhost:3001)   | NestJS gateway & Swagger (`/api`)                        |
| **Una Storybook** | [http://localhost:6006](http://localhost:6006)   | `pnpm --filter @universe/ui storybook`                   |

> [!NOTE]
> **Authentication:** Moodle login delegates to `https://moodle.universemvp.tech`. Google SSO is restricted to `@student.karazin.ua` and `@karazin.ua` (`GOOGLE_ALLOWED_DOMAINS`, HTTP 403 otherwise). Ask the **Project Coordinator** for test Moodle or Google OAuth credentials.

<details>
<summary><strong>Manual setup (without the wizard)</strong></summary>

1. **Install dependencies and copy environment variables:**

   ```bash
   pnpm install
   cp .env.example .env            # PowerShell: Copy-Item .env.example .env
   ```

   - **Frontend-only:** set `NEXT_PUBLIC_API_URL="https://api.universemvp.tech"` in `packages/uni-hub/.env.local`.
   - **Local backend:** copy the root `.env.example` to `packages/backend/.env` and fill in your local values.

2. **Initialize the database (local backend only):**

   ```bash
   pnpm db:generate
   pnpm db:migrate
   ```

   _(Optional)_ Run this only when a data-loss change is intentional, and only against a local development database (it passes `--accept-data-loss`):

   ```bash
   pnpm db:migrate:force
   ```

3. **Start services:**

   ```bash
   pnpm dev                                # Full monorepo (Turborepo)
   pnpm --filter @universe/uni-hub dev     # Frontend only
   pnpm --filter @universe/backend start:dev  # Backend only
   pnpm --filter @universe/ui storybook    # Storybook component catalog
   ```

</details>

---

## 🏗 Architecture

```text
uni-verse/
├── packages/
│   ├── core/       # @universe/core — shared contracts (types/), constants, grade math & utils
│   ├── ui/         # @universe/ui — Una design system (@una), composite UI, SCSS tokens & Storybook
│   ├── uni-hub/    # @universe/uni-hub — Next.js 16 (App Router, Turbopack) student portal
│   ├── backend/    # @universe/backend — NestJS API Gateway, Moodle proxy & Grip gateway
│   └── database/   # @universe/database — Prisma 7 client & PostgreSQL data layer
├── tests/e2e/      # Requirement-driven Vitest E2E suite
├── scripts/        # Dev wizard, Grip CLI, Lighthouse CI, Graphify & context/skills sync
├── configs/        # Shared Oxlint, ESLint, Stylelint & TypeScript presets
├── docs/           # Onboarding, engineering rules, deployment & tooling guides
└── .env.example    # Single source of truth for environment variables
```

---

## 🛠 Scripts

| Command                                           | Purpose                                                              |
| :------------------------------------------------ | :------------------------------------------------------------------- |
| `pnpm dev:https` / `pnpm dev:select` / `pnpm dev` | Interactive wizard (self-signed HTTPS / HTTP prompt) / full monorepo |
| `pnpm lint` / `pnpm lint:style`                   | Oxlint (0 warnings) / Stylelint (CSS & SCSS)                         |
| `pnpm lint:fix` _(alias: `pnpm fix`)_             | Auto-fix Oxlint, Stylelint, and Prettier                             |
| `pnpm format` / `pnpm format:check`               | Format or verify formatting with Prettier                            |
| `pnpm typecheck`                                  | Strict TypeScript check across all packages                          |
| `pnpm test` / `pnpm test:e2e`                     | Unit tests across packages / requirement E2E suite                   |
| `pnpm build`                                      | Production build across all packages                                 |

<details>
<summary><strong>More scripts (coverage, audits, Grip, Graphify & sync)</strong></summary>

```bash
# Backend coverage, Lighthouse CI & unused-code audit
pnpm --filter @universe/backend test:cov
pnpm lhci
pnpm knip

# Grip pre-push enrollment & status (docs/grip.md)
pnpm grip:setup
pnpm grip:status

# Local codebase graph (docs/graphify.md)
pnpm graphify:extract
pnpm graphify:query

# Sync / verify shared agent rules & skills
pnpm skills:sync && pnpm skills:check
pnpm gemini:sync && pnpm gemini:check

# Script test suites
pnpm test:grip
pnpm test:lhci
pnpm test:graphify
pnpm test:skills
pnpm test:deploy
```

To revoke your Grip session and remove the shared enrollment for **all** local UniVerse checkouts and worktrees (later pushes require `pnpm grip:setup` again):

```bash
pnpm grip:remove
```

</details>

---

## 🔄 Workflow

- **Branches & PRs:** Working PRs target `develop` (never `main`); for stacked PRs (`gh stack`), the first PR targets `develop` and each later PR targets the branch below it. Use Conventional Commits, include the ticket code in the title (e.g. `RS-258: ...`), link the Notion task, and attach visual evidence for UI changes.
- **Git Hooks:** Husky runs Oxlint, Stylelint, Prettier, and syncs `GEMINI.md` / `.claude/skills/` on commit; pushing runs the mandatory [Grip pre-push quiz](docs/grip.md) (`pnpm grip:setup`).
- **CI & Quality Gates:** GitHub Actions runs CI, CodeQL, SonarCloud, Code Freeze checks, and VPS deployments. Quality bars live in [CONSTRAINTS.md](CONSTRAINTS.md).
- **Engineering Rules & Skills:** Canonical rules live in [AGENTS.md](AGENTS.md) and `docs/ai/`; shared skills live in `.agents/skills/`.

---

## 📚 Documentation

| Document                                   | Topic                                                         |
| :----------------------------------------- | :------------------------------------------------------------ |
| [docs/ONBOARDING.md](docs/ONBOARDING.md)   | Contributor onboarding and architecture walkthrough           |
| [CONTRIBUTING.md](CONTRIBUTING.md)         | Branching, merge criteria, Code Freeze & release cycle        |
| [CONSTRAINTS.md](CONSTRAINTS.md)           | Enforced repository quality bars and security constraints     |
| [docs/ai/workflow.md](docs/ai/workflow.md) | Git workflow, stacked PRs, PR metadata & pre-commit checklist |
| [docs/deployment.md](docs/deployment.md)   | VPS deployment & GitHub Actions setup                         |
| [docs/grip.md](docs/grip.md)               | Mandatory Grip interactive pre-push quiz setup                |
| [docs/graphify.md](docs/graphify.md)       | Local codebase structural knowledge graphs                    |
| [docs/knip.md](docs/knip.md)               | Unused-code and dependency auditing                           |
| [docs/context7.md](docs/context7.md)       | Context7 MCP setup for library documentation                  |

## Sponsors

UniVerse runs on a server provided free of charge by [BlueServers](https://blueservers.com/free-dedicated-server) through their program for education and research projects. Thank you for supporting our student team!
