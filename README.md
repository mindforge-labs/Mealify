# BHX Meal Planning Agent

NestJS backend base for the Telegram meal-planning and BHX-shopping agent.

## Requirements

- Node.js 22+
- PostgreSQL 15+

## Local setup

```powershell
npm install
Copy-Item .env.example .env
```

Set `DATABASE_URL` in `.env` to a PostgreSQL database. Generate a 32-byte encryption key for `CREDENTIAL_ENCRYPTION_KEY` with:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

Keep the generated key private and do not commit `.env`. The credential encryption implementation will consume this key when the BHX authentication module is implemented.

Generate Prisma Client and create/apply the development migration:

```powershell
npm run prisma:generate
npm run prisma:migrate:dev -- --name init
```

Start the backend:

```powershell
npm run start:dev
```

The health endpoint is available at `http://localhost:3000/health`.

## Project layout

- `src/modules/auth`: BHX account and OTP authentication
- `src/modules/agent`: meal planning and shopping-list generation
- `src/modules/commerce`: deterministic cart and checkout workflow
- `src/modules/bhx`: BHX API adapter
- `src/modules/messaging`: Telegram bot integration
- `src/database`: Prisma service
- `prisma/schema.prisma`: PostgreSQL models for `bhx_account` and `conversation_session`

Prisma Client is generated from `prisma/schema.prisma` during build and development startup. The Prisma CLI and client are pinned to 6.12.0 to avoid currently audited vulnerable transitive versions in newer releases.

The commerce module includes a deterministic cart and checkout workflow with explicit order/cancellation confirmation guards. The BHX commerce adapter is currently unconfigured and returns a clear service-unavailable error; live BHX calls, Telegram handling, and authentication are not implemented yet.

Run the focused commerce state-machine tests with:

```powershell
npm run test:commerce
```
