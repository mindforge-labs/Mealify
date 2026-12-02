# Project Phase Tracking

Last updated: 2026-12-02

## Current Status

- **Current phase:** Backend base and database schema — complete.
- **Next phase:** Telegram integration and BHX authentication — not started.
- **MVP status:** Foundation is in place; no user-facing meal, Telegram, or BHX workflows are implemented yet.

## Phase Overview

| Phase | Scope | Status |
| --- | --- | --- |
| 0. Product and API definition | MVP scope, architecture, Telegram decision, BHX API/auth contracts | Complete |
| 1. Backend base and schema | NestJS project, feature-module skeletons, Prisma models and initial migration | Complete |
| 2. Telegram and BHX authentication | Private-chat bot, Telegram user/session mapping, OTP, secure refresh-cookie handling | Not started |
| 3. Meal planning | Meal suggestions, meal-plan output and shopping-list generation | Not started |
| 4. BHX commerce | Product matching, cart operations, delivery, checkout, QR payment and cancellation | Not started |
| 5. End-to-end and deployment | Flow tests, error handling, deployment configuration and MVP demo | Not started |

## Completed

- Chosen stack: NestJS 11, TypeScript, PostgreSQL and Prisma; Telegram Bot is the selected messaging platform.
- Created the NestJS application entry point, global configuration, validation pipe, shutdown hooks and `GET /health`.
- Created starter modules for auth, agent, commerce, BHX and messaging.
- Added `PrismaService` and Prisma models for `bhx_account` and `conversation_session`.
- Generated the initial PostgreSQL migration at `prisma/migrations/20261202135000_init/migration.sql`.
- Added `.env.example`, setup instructions and npm scripts.
- Verified `npm run build`, `prisma validate` and `npm audit` (0 reported vulnerabilities).

## Remaining Work / Next Actions

### Phase 2 — Telegram and BHX authentication

- [ ] Configure a local PostgreSQL database and `.env`; apply the initial migration with `npm run prisma:migrate:dev -- --name init`.
- [ ] Implement Telegram private-chat updates and replies; use Telegram user ID as the account/session key.
- [ ] Implement OTP session creation and verification through the BHX adapter.
- [ ] Capture BHX `Set-Cookie` on the backend, encrypt the refresh-cookie value with AES-256-GCM, and persist it.
- [ ] Implement refresh-token rotation handling and serialize concurrent refreshes per Telegram user.
- [ ] Add focused tests for OTP state transitions, cookie persistence and refresh behavior.

### Later phases

- [ ] Implement meal suggestion and structured meal-plan/shopping-list generation.
- [ ] Implement BHX product search and deterministic cart/checkout workflows.
- [ ] Require explicit user confirmation before order submission; keep order and cancellation actions outside LLM control.
- [ ] Test the complete Telegram-to-payment flow and prepare deployment.

## Important Notes

- The initial migration has been generated but **has not been applied** to a PostgreSQL database.
- Feature modules are scaffolding only. Telegram handling, OTP, credential encryption, agent behavior and BHX API calls are not implemented.
- `CREDENTIAL_ENCRYPTION_KEY` is documented in `.env.example` but is not consumed by code yet.
- Build and schema validation were verified; no integration tests or live BHX/Telegram calls have been run.

## Project References

- [Project scope and phases](./Phase.md)
- [Technology stack](./techstack.md)
- [Architecture and database design](./arch.md)
- [BHX API contract](./bhx-apicontract.md)
- [BHX authentication flow](./bhx-authflow.md)
- [Local setup](./README.md)
