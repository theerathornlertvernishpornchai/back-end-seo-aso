-- AlterTable: เพิ่มวิธี login ของเซิร์ฟเวอร์ปลายทาง (แถวเดิมถือเป็น key ตามค่าเริ่มต้น)
ALTER TABLE `DeployTarget` ADD COLUMN `authMethod` VARCHAR(16) NOT NULL DEFAULT 'key';
