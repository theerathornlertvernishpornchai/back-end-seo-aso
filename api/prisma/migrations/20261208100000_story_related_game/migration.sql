-- AlterTable
ALTER TABLE `Story` ADD COLUMN `relatedGameId` INTEGER NULL;

-- CreateIndex
CREATE INDEX `Story_relatedGameId_status_publishedAt_idx` ON `Story`(`relatedGameId`, `status`, `publishedAt`);

-- AddForeignKey
ALTER TABLE `Story` ADD CONSTRAINT `Story_relatedGameId_fkey` FOREIGN KEY (`relatedGameId`) REFERENCES `Game`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
