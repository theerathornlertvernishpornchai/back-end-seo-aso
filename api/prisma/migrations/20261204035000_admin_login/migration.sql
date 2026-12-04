-- AlterTable
ALTER TABLE `Admin` ADD COLUMN `disabledAt` DATETIME(3) NULL,
    ADD COLUMN `lastLoginAt` DATETIME(3) NULL,
    ADD COLUMN `passwordHash` VARCHAR(255) NULL,
    ADD COLUMN `role` ENUM('owner', 'admin', 'editor', 'viewer') NOT NULL DEFAULT 'viewer';

-- AlterTable
ALTER TABLE `Story` ADD COLUMN `approvedByAdminId` INTEGER NULL;

-- AlterTable
ALTER TABLE `AuditLog` ADD COLUMN `actorAdminId` INTEGER NULL;

-- CreateTable
CREATE TABLE `AdminSession` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `adminId` INTEGER NOT NULL,
    `tokenHash` CHAR(64) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `expiresAt` DATETIME(3) NOT NULL,
    `revokedAt` DATETIME(3) NULL,

    UNIQUE INDEX `AdminSession_tokenHash_key`(`tokenHash`),
    INDEX `AdminSession_adminId_idx`(`adminId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `AdminSession` ADD CONSTRAINT `AdminSession_adminId_fkey` FOREIGN KEY (`adminId`) REFERENCES `Admin`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Story` ADD CONSTRAINT `Story_approvedByAdminId_fkey` FOREIGN KEY (`approvedByAdminId`) REFERENCES `Admin`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `AuditLog` ADD CONSTRAINT `AuditLog_actorAdminId_fkey` FOREIGN KEY (`actorAdminId`) REFERENCES `Admin`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill: แอดมินเดิมที่สร้างด้วย key:create มีสิทธิ์เท่ากับ key (owner) จึงตั้งเป็น owner ทุกคนที่ยังไม่มีรหัสผ่าน
UPDATE `Admin` SET `role` = 'owner' WHERE `passwordHash` IS NULL;
