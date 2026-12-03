# Project Phase Tracking

Last updated: 2026-12-03

## Current Status

- **Current phase:** Phase 2 authentication and profile have been live-verified through Telegram; Phase 3 `/meal` works, with selection and live Gemini grounding verification remaining. Phase 4 commerce commands and mock-tested adapters exist. BHX `LocationV3/GetFull` has now been observed in the browser; its location catalog is not yet integrated into the bot.
- **Next phase:** Implement chat-based location selection using the BHX location catalog and saved profile addresses. Keep a preferred `addressId` with the BHX account; keep the resolved province/ward/store and cart-bound location in commerce session context. Reconcile the newly observed SetCart fields, confirm how to obtain `OldStore`, and capture the address-creation request before supporting new addresses. Then live-test location → Search → Add.
- **MVP status:** Backend foundation, Telegram bot, BHX OTP login, meal-planning core, and commerce workflow scaffold are in place. The complete Telegram-to-meal-selection-to-BHX-order flow is not yet verified end-to-end.

## Phase Overview

| Phase | Scope | Status |
| --- | --- | --- |
| 0. Product and API definition | MVP scope, architecture, Telegram decision, BHX API/auth contracts | Complete |
| 1. Backend base and schema | NestJS project, feature-module skeletons, Prisma models and initial migration | Complete |
| 2. Telegram and BHX authentication | Private-chat bot, Telegram user/session mapping, OTP, secure refresh-cookie handling | Telegram login, BHX refresh and `/profile` retrieval live-tested successfully |
| 3. Meal planning | Gemini meal suggestions, validated user selection and deterministic shopping-list generation | Core and `/meal` command implemented, including Search grounding request; live grounding and selection interaction pending |
| 4. BHX commerce | Product matching, cart operations, delivery, checkout, QR payment and cancellation | Telegram location/search/add commands and adapters implemented; live verification pending |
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
- Implemented Telegram private-chat long polling with `/login`, `/verify`, `/cancel`, `/status` and `/profile` commands.
- Connected `/profile` to the authenticated BHX profile workflow; live-tested successful retrieval of the BHX profile through Telegram.
- Live-tested BHX refresh successfully after aligning the session cookies and identity headers with the browser request.
- Live-tested BHX login through the Telegram bot; the Telegram user completed the OTP flow and linked a BHX account.
- Connected `/meal <request>` to the meal-planning service; it extracts the requested serving count or assumes a family of four, then displays dinner suggestions with descriptions and ingredients.
- Enabled Gemini Google Search grounding for meal-image source URLs and added Telegram link previews for those sources; live Gemini/source-preview behavior is not yet verified.
- Added focused Telegram meal-command tests covering request parameters, formatted suggestions and missing-request handling.
- Implemented BHX OTP session/verification, AES-256-GCM refresh-cookie storage, in-memory access-token caching and per-user serialized refresh with cookie rotation persistence.
- Updated the BHX auth adapter to preflight phone existence, send phone-only session creation requests, and verify OTP with `sessionId`, `otp` and `deviceId` (no ward ID).
- Updated refresh requests to include the persisted `kc_device_id`, `kc_customer_id` and `kc_refresh_token` cookies plus matching identity headers; added sanitized diagnostics for BHX refresh rejections.
- Fixed refresh response validation to allow BHX's `identityKey: null`; invalid response shapes now log field names and types without values.
- Verified Phase 2 with `npm run test:auth` (8 focused tests passing); tests use mocks and do not call Telegram or BHX.
- Completed a live OTP request and verification through `BhxAuthService` using a temporary synthetic identity; verified access-token context and encrypted refresh-cookie persistence, then removed the test records.
- Implemented the authenticated, read-only BHX full-profile GET adapter; validates profile and saved-address fields against `bhx-apicontract.md`.
- Added `npm run test:bhx-profile` coverage for profile headers, raw/enveloped responses, and contract-mismatched addresses.
- Implemented authenticated BHX product search, Add, and Validate HTTP requests; mapped Add/Validate response envelopes and added request fields observed in the browser capture.
- Added `npm run test:bhx-commerce` coverage for Search/Add/Validate request contracts, response mapping, and BHX error envelopes; tests use mocked responses only.
- Implemented recommended-store lookup and cart-location binding; exposed `/location`, `/search`, and `/add` Telegram commands for a manual cart test.
- Observed `GET /gw/LocationV3/GetFull`: its response contains province IDs, ward IDs, ward-associated store IDs, and merged-name aliases. The endpoint and response shape are documented, but no HTTP adapter or chat selector exists yet.
- Added encrypted persistence for the `bhxcid` cart cookie and made location preparation use it as the initial cart ID instead of accepting a manually supplied ID.
- Reset unsubmitted cart/location context after successful OTP reauthentication, while preserving created and payment-pending order state.
- User confirmed that each OTP login issues a new cart ID and clears products that were not checked out.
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
- [x] Live-test the Telegram `/login` and `/verify` flow and confirm BHX account linking.
- [x] Live-test refresh after clearing the in-memory access-token cache and retrieve the authenticated BHX profile and saved addresses.

### Later phases

- [x] Implement Gemini meal suggestions with a system instruction and generate shopping lists only after meal selection.
- [x] Connect `/meal <request>` in Telegram to generate and display dinner suggestions using the requested serving count, defaulting to four.
- [x] Enable Gemini Google Search grounding and include the returned image-source link in Telegram meal responses.
- [ ] Live-test Gemini Search grounding and confirm returned source links produce useful Telegram previews.
- [ ] Add Telegram interaction/buttons for selecting meals/items and displaying the resulting shopping list.
- [x] Scaffold BHX product search and deterministic cart/checkout workflows against the API contract.
- [x] Implement authenticated Search/Add/Validate adapter methods and verify the captured Add/Validate envelope shapes with mocked tests.
- [x] Identify the initial cart ID source as the user's `bhxcid` cookie and wire encrypted storage/use in the workflow.
- [x] Confirm from the BHX web flow that OTP creates a new cart ID and clears unsubmitted cart items.
- [x] Add Telegram `/location`, `/search`, and `/add` commands with tests.
- [x] Rebuild the app after the search prerequisite error fix; verify the container health endpoint.
- [x] Capture the `LocationV3/GetFull` request and document its province/ward/store response structure.
- [ ] Implement and test a cached BHX location-catalog adapter and chat-friendly province/ward selection.
- [ ] Decide and implement persistence for the preferred saved address; keep cart-specific resolved location in commerce session context.
- [ ] Reconcile `districtId` and `isNewModel` from the latest SetCart browser capture with the TypeScript request contract.
- [ ] Confirm `OldStore` source and capture the BHX create-address request before exposing new-address creation in chat.
- [ ] Live-test location → Search → Add with one product; verify real response shapes and server-side `bhxcid` capture.
- [x] Live-test authenticated GET full-profile and confirm saved-address fields are returned.
- [ ] Confirm BHX delivery method semantics and validate real responses against the contract.
- [x] Enforce short-lived explicit confirmations in the commerce workflow before order submission and cancellation.
- [ ] Keep confirmation/submission methods outside LLM control when the agent integration is added.
- [ ] Test the complete Telegram-to-payment flow and prepare deployment.

## Important Notes

- The initial migration is applied to the local Compose PostgreSQL database; the database volume is local development data.
- Telegram `/login`, `/verify`, BHX token refresh and authenticated profile/address retrieval have been live-tested successfully.
- The authenticated full-profile, recommended-store, cart-location, Search/Add/Validate adapters are implemented, but commerce APIs have only mock-based verification so far. `LocationV3/GetFull` is observed but not integrated. Address creation, cart retrieval/update/removal, delivery, checkout, payment, and cancellation still return HTTP 503 until configured.
- The user's `bhxcid` cookie is the initial cart ID. The backend captures it from auth/refresh `Set-Cookie` when returned, stores it encrypted, and uses it for delivery-location setup; whether BHX returns it on those responses still needs live verification.
- The latest Telegram `/search` attempt was rejected locally with commerce state `NOT_STARTED`; it did not reach BHX Search. After OTP, location must be prepared for the new cart. The bot now returns a location-setup instruction for this state.
- `LocationV3/GetFull` is a region catalog, not an address geocoder or address-creation API. `provinces[].id` maps to `provinceId`, `wards[].id` to `wardId`, and `storeInfos[].id` lists ward-associated store candidates. Continue using `GetRecommandStores` with the selected address coordinates to resolve the delivery store.
- Recommended persistence: store a selected/default BHX `addressId` on the linked BHX account if the preference should survive sessions; keep `provinceId`, `wardId`, `storeId`, coordinates, and active `addressId` in the commerce session as cart/location context. Re-resolve and rebind that context after OTP creates a new cart. No schema migration has been made for this proposal.
- Order submission and cancellation require short-lived confirmation tokens enforced by the workflow service; these methods must not be exposed directly to the LLM.
- Local `.env` credentials are ignored by Git; do not copy tokens or keys into project documentation or chat.
- The access-token cache and refresh lock are process-local as designed for the current single-instance MVP; multi-instance deployment requires shared cache/locking.
- `/meal` is callable in Telegram, but meal selection and shopping-list confirmation are not yet interactive. Gemini Search grounding is configured in code but has not been live-tested.
- Earlier BHX auth attempts encountered 401/500 errors. Refresh initially failed because the request omitted session cookies/identity headers; the request was aligned with the working browser cURL, refresh response validation was corrected for `identityKey: null`, and refresh plus profile retrieval now work.

## Project References

- [Project scope and phases](./Phase.md)
- [Technology stack](./techstack.md)
- [Architecture and database design](./arch.md)
- [BHX API contract](./bhx-apicontract.md)
- [BHX authentication flow](./bhx-authflow.md)
- [Local setup](./README.md)
