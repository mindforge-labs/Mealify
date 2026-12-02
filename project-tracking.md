# Project Phase Tracking

Last updated: 2026-12-02

## Current Status

- **Current phase:** Phase 3 meal suggestion and post-selection shopping-list core implemented; Telegram interaction and live Gemini verification remain.
- **Next phase:** Connect meal planning to Telegram, then live BHX commerce adapter integration.
- **MVP status:** Foundation, Docker-based PostgreSQL migration path, commerce workflow scaffold, Phase 2 auth flow, and tested staged meal-planning core are in place; live Telegram/BHX verification remains.

## Phase Overview

| Phase | Scope | Status |
| --- | --- | --- |
| 0. Product and API definition | MVP scope, architecture, Telegram decision, BHX API/auth contracts | Complete |
| 1. Backend base and schema | NestJS project, feature-module skeletons, Prisma models and initial migration | Complete |
| 2. Telegram and BHX authentication | Private-chat bot, Telegram user/session mapping, OTP, secure refresh-cookie handling | OTP flow previously live-verified; latest refresh test returned 401; Telegram integration pending |
| 3. Meal planning | Gemini meal suggestions, validated user selection and deterministic shopping-list generation | Core implemented; Telegram and live API verification pending |
| 4. BHX commerce | Product matching, cart operations, delivery, checkout, QR payment and cancellation | Scaffolded; authenticated profile GET implemented |
| 5. End-to-end and deployment | Flow tests, error handling, deployment configuration and MVP demo | Local Docker setup added |

## Completed

- Chosen stack: NestJS 11, TypeScript, PostgreSQL and Prisma; Telegram Bot is the selected messaging platform.
- Created the NestJS application entry point, global configuration, validation pipe, shutdown hooks and `GET /health`.
- Created starter modules for auth, agent, commerce, BHX and messaging.
- Added `PrismaService` and Prisma models for `bhx_account` and `conversation_session`.
- Generated the initial PostgreSQL migration at `prisma/migrations/20261202135000_init/migration.sql`.
- Added `.env.example`, setup instructions and npm scripts.
- Verified `npm run build`, `prisma validate` and `npm audit` (0 reported vulnerabilities).
- Added the BHX commerce contract port and an unconfigured adapter that fails explicitly without making network calls.
- Added commerce workflow state transitions and persisted per-user cart/checkout context, including explicit confirmation before order submission and cancellation.
- Added a focused state-machine test command: `npm run test:commerce`.
- Added Dockerfile and Compose services for PostgreSQL, one-shot `prisma migrate deploy`, and the API; created a local ignored `.env`.
- Implemented Telegram private-chat long polling with `/login`, `/verify`, `/cancel` and `/status` commands.
- Implemented BHX OTP session/verification, AES-256-GCM refresh-cookie storage, in-memory access-token caching and per-user serialized refresh with cookie rotation persistence.
- Updated the BHX auth adapter to preflight phone existence, send phone-only session creation requests, and verify OTP with `sessionId`, `otp` and `deviceId` (no ward ID).
- Verified Phase 2 with `npm run test:auth` (8 focused tests passing); tests use mocks and do not call Telegram or BHX.
- Completed a live OTP request and verification through `BhxAuthService` using a temporary synthetic identity; verified access-token context and encrypted refresh-cookie persistence, then removed the test records.
- Implemented the authenticated, read-only BHX full-profile GET adapter; validates profile and saved-address fields against `bhx-apicontract.md`.
- Added `npm run test:bhx-profile` coverage for profile headers, raw/enveloped responses, and contract-mismatched addresses.
- Added a Gemini system instruction, structured three-options-per-slot response, backend validation, and persisted meal suggestions awaiting user selection.
- Added selection validation and shopping-list generation from selected meals only, while preserving auth/commerce conversation context.
- Added focused agent tests for aggregation, partial meal selection, duplicate-slot rejection, context preservation, prompt/request shape, and missing API-key errors.

## Remaining Work / Next Actions

### Phase 2 — Telegram and BHX authentication

- [x] Configure local PostgreSQL and ignored `.env`; apply the initial migration with `docker compose up --build -d`.
- [x] Implement Telegram private-chat updates and replies; use Telegram user ID as the account/session key.
- [x] Implement OTP session creation and verification through the BHX adapter.
- [x] Capture BHX `Set-Cookie` on the backend, encrypt the refresh-cookie value with AES-256-GCM, and persist it.
- [x] Implement refresh-token rotation handling and serialize concurrent refreshes per Telegram user.
- [x] Add focused tests for phone preflight, OTP request shape, OTP state transitions, cookie persistence and refresh behavior.
- [x] Confirm live OTP session creation through the server adapter.
- [x] Verify a fresh OTP through `BhxAuthService`, validate encrypted credential persistence, and clean up temporary test records.
- [ ] Live-test refresh after clearing the in-memory access-token cache, then validate full profile and address fields.

### Later phases

- [x] Implement Gemini meal suggestions with a system instruction and generate shopping lists only after meal selection.
- [ ] Add Telegram interaction/buttons for requesting suggestions, choosing meals/items, and displaying the resulting shopping list.
- [ ] Verify a live Gemini request using a configured `GEMINI_API_KEY`.
- [x] Scaffold BHX product search and deterministic cart/checkout workflows against the API contract.
- [ ] Implement and configure the live BHX commerce adapter; resolve how an initial `cartId` is obtained.
- [ ] Live-test authenticated GET full-profile and compare saved-address fields with the BHX contract.
- [ ] Confirm BHX delivery method semantics and validate real responses against the contract.
- [x] Enforce short-lived explicit confirmations in the commerce workflow before order submission and cancellation.
- [ ] Keep confirmation/submission methods outside LLM control when the agent integration is added.
- [ ] Test the complete Telegram-to-payment flow and prepare deployment.

## Important Notes

- The initial migration is applied to the local Compose PostgreSQL database; the database volume is local development data.
- Telegram and BHX auth flows are implemented but need live credentials before end-to-end verification.
- The authenticated full-profile GET is implemented; other BHX commerce operations still return HTTP 503 until their adapters are configured.
- The contract requires `cartId` for location/cart operations but does not define the bootstrap flow; callers must currently provide it.
- Order submission and cancellation require short-lived confirmation tokens enforced by the workflow service; these methods must not be exposed directly to the LLM.
- The local `.env` contains a generated `CREDENTIAL_ENCRYPTION_KEY` and a configured `BHX_X_API_KEY`; it is ignored by Git. `TELEGRAM_BOT_TOKEN` is still empty, so this live request exercised the server adapter directly rather than Telegram polling.
- The access-token cache and refresh lock are process-local as designed for the current single-instance MVP; multi-instance deployment requires shared cache/locking.
- Meal planning currently exposes backend service methods, not an interactive Telegram flow; live Gemini behavior has not been verified because no API call was made.
- The first live OTP request was rejected. After adding the phone-existence preflight and confirmed request headers, the full server-side OTP authentication flow succeeded using a temporary synthetic identity; temporary account/session records were removed. Telegram linking remains untested because `TELEGRAM_BOT_TOKEN` is not configured.
- A combined refresh/profile attempt returned BHX 401 before profile validation; the stage was not identified. Two subsequent OTP-session attempts returned HTTP 200 with BHX code 500 at `/gw/bhx-api-identity/api/v1/auth/aio/sessions`. A non-SMS preflight GET confirmed the phone exists, and empty temporary sessions from failed attempts were removed. Auth adapter errors now include endpoint paths; do not retry OTP creation until the BHX 500 is diagnosed to avoid duplicate SMS.

## Project References

- [Project scope and phases](./Phase.md)
- [Technology stack](./techstack.md)
- [Architecture and database design](./arch.md)
- [BHX API contract](./bhx-apicontract.md)
- [BHX authentication flow](./bhx-authflow.md)
- [Local setup](./README.md)
