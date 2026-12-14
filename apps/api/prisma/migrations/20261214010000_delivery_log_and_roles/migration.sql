-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('STUDENT', 'CURATOR', 'ADMIN');

-- AlterTable
ALTER TABLE "User" ADD COLUMN "role" "UserRole" NOT NULL DEFAULT 'STUDENT';

-- CreateTable
CREATE TABLE "TelegramDeliveryLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "chatId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "referenceId" TEXT,
    "payload" TEXT NOT NULL,
    "optionsJson" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextRetryAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TelegramDeliveryLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TelegramDeliveryLog_status_nextRetryAt_idx" ON "TelegramDeliveryLog"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "TelegramDeliveryLog_kind_referenceId_idx" ON "TelegramDeliveryLog"("kind", "referenceId");

-- CreateIndex
CREATE INDEX "TelegramDeliveryLog_userId_idx" ON "TelegramDeliveryLog"("userId");

-- AddForeignKey
ALTER TABLE "TelegramDeliveryLog" ADD CONSTRAINT "TelegramDeliveryLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
