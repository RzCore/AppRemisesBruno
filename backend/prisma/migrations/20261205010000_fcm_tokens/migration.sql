-- Tokens de Firebase Cloud Messaging de la APK del chofer (push nativo).
CREATE TABLE IF NOT EXISTS "fcm_tokens" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "plataforma" TEXT NOT NULL DEFAULT 'android',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "choferId" TEXT,
    "userId" TEXT,
    CONSTRAINT "fcm_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "fcm_tokens_choferId_fkey" FOREIGN KEY ("choferId") REFERENCES "choferes"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "fcm_tokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS "fcm_tokens_token_key" ON "fcm_tokens"("token");
CREATE INDEX IF NOT EXISTS "fcm_tokens_choferId_idx" ON "fcm_tokens"("choferId");
CREATE INDEX IF NOT EXISTS "fcm_tokens_userId_idx" ON "fcm_tokens"("userId");
