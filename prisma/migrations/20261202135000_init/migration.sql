-- CreateTable
CREATE TABLE "bhx_account" (
    "telegram_user_id" VARCHAR(32) NOT NULL,
    "phone_number" VARCHAR(20),
    "customer_id" VARCHAR(50),
    "device_id" VARCHAR(100),
    "refresh_token_ciphertext" TEXT,
    "identity_key" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bhx_account_pkey" PRIMARY KEY ("telegram_user_id")
);

-- CreateTable
CREATE TABLE "conversation_session" (
    "telegram_user_id" VARCHAR(32) NOT NULL,
    "state" VARCHAR(50) NOT NULL DEFAULT 'NOT_LOGGED_IN',
    "context_json" JSONB NOT NULL DEFAULT '{}',
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_session_pkey" PRIMARY KEY ("telegram_user_id")
);
