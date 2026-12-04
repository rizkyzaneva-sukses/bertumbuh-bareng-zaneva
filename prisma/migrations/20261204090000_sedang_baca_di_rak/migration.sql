ALTER TABLE "ReadingProgress" ADD COLUMN "readingSince" TIMESTAMP(3);
CREATE INDEX "ReadingProgress_readingSince_idx" ON "ReadingProgress"("readingSince");
