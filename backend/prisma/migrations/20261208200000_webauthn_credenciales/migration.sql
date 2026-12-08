-- CreateTable
CREATE TABLE "webauthn_credenciales" (
    "id" TEXT NOT NULL,
    "credentialId" TEXT NOT NULL,
    "publicKey" BYTEA NOT NULL,
    "counter" INTEGER NOT NULL DEFAULT 0,
    "transports" TEXT,
    "deviceType" TEXT,
    "backedUp" BOOLEAN NOT NULL DEFAULT false,
    "nombreDispositivo" TEXT,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),

    CONSTRAINT "webauthn_credenciales_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "webauthn_credenciales_credentialId_key" ON "webauthn_credenciales"("credentialId");

-- CreateIndex
CREATE INDEX "webauthn_credenciales_userId_idx" ON "webauthn_credenciales"("userId");

-- AddForeignKey
ALTER TABLE "webauthn_credenciales" ADD CONSTRAINT "webauthn_credenciales_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
