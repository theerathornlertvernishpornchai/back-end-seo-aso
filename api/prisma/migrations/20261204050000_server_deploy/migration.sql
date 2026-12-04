-- CreateTable
CREATE TABLE `DeployTarget` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(64) NOT NULL,
    `host` VARCHAR(255) NOT NULL,
    `sshPort` INTEGER NOT NULL DEFAULT 22,
    `sshUser` VARCHAR(32) NOT NULL DEFAULT 'deploy',
    `publicIp` VARCHAR(64) NULL,
    `sshKeyEnc` TEXT NOT NULL,
    `hostFingerprint` VARCHAR(128) NULL,
    `portRangeStart` INTEGER NOT NULL DEFAULT 4000,
    `portRangeEnd` INTEGER NOT NULL DEFAULT 4999,
    `disabledAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `DeployTarget_name_key`(`name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `DeploySite` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `targetId` INTEGER NOT NULL,
    `name` VARCHAR(48) NOT NULL,
    `kind` ENUM('static', 'spa', 'nextjs') NOT NULL,
    `domain` VARCHAR(253) NULL,
    `port` INTEGER NULL,
    `zoneId` VARCHAR(64) NULL,
    `dnsRecordId` VARCHAR(64) NULL,
    `currentRelease` VARCHAR(32) NULL,
    `createdByAdminId` INTEGER NULL,
    `createdByKeyId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `DeploySite_domain_key`(`domain`),
    UNIQUE INDEX `DeploySite_targetId_name_key`(`targetId`, `name`),
    UNIQUE INDEX `DeploySite_targetId_port_key`(`targetId`, `port`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `Deployment` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `siteId` INTEGER NOT NULL,
    `release` VARCHAR(32) NOT NULL,
    `status` ENUM('running', 'succeeded', 'failed') NOT NULL DEFAULT 'running',
    `kind` VARCHAR(16) NOT NULL DEFAULT 'deploy',
    `sizeBytes` INTEGER NOT NULL DEFAULT 0,
    `fileCount` INTEGER NOT NULL DEFAULT 0,
    `log` TEXT NOT NULL,
    `actorKeyId` INTEGER NULL,
    `actorAdminId` INTEGER NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,

    INDEX `Deployment_siteId_createdAt_idx`(`siteId`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `DeploySite` ADD CONSTRAINT `DeploySite_targetId_fkey` FOREIGN KEY (`targetId`) REFERENCES `DeployTarget`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `Deployment` ADD CONSTRAINT `Deployment_siteId_fkey` FOREIGN KEY (`siteId`) REFERENCES `DeploySite`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
