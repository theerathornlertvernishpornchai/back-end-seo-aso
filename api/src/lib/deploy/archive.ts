import type { Readable } from "node:stream";
import yauzl from "yauzl";
import { ArchiveError, type ArchiveEntryInfo, type PlannedFile } from "./validate.js";

const OPEN_OPTIONS = { lazyEntries: true, validateEntrySizes: true, decodeStrings: true } as const;

function isSymlinkEntry(entry: yauzl.Entry): boolean {
  // ใช้ได้เมื่อสร้างบนระบบ unix (versionMadeBy สูง 8 บิต = 3)
  const unix = entry.versionMadeBy >> 8 === 3;
  return unix && ((entry.externalFileAttributes >>> 16) & 0xf000) === 0xa000;
}

/** อ่านรายการไฟล์ทั้งหมดของ zip (ไม่แตกไฟล์) พร้อมตรวจ entry ที่เข้ารหัส/จำนวนมากผิดปกติ */
export function listZip(path: string, maxEntries: number): Promise<ArchiveEntryInfo[]> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { ...OPEN_OPTIONS, autoClose: true }, (err, zip) => {
      if (err) return reject(new ArchiveError("invalid_zip", `not a valid zip file: ${err.message}`));
      if (zip.entryCount > maxEntries * 2) {
        zip.close();
        return reject(new ArchiveError("too_many_files", "archive has too many entries"));
      }
      const entries: ArchiveEntryInfo[] = [];
      zip.on("error", (e) => reject(new ArchiveError("invalid_zip", `zip is corrupt: ${e.message}`)));
      zip.on("end", () => resolve(entries));
      zip.on("entry", (entry: yauzl.Entry) => {
        if (entry.isEncrypted()) {
          zip.close();
          return reject(new ArchiveError("encrypted_zip", "encrypted zip files are not supported"));
        }
        entries.push({
          name: entry.fileName,
          size: entry.uncompressedSize,
          isDirectory: entry.fileName.endsWith("/"),
          isSymlink: isSymlinkEntry(entry),
        });
        zip.readEntry();
      });
      zip.readEntry();
    });
  });
}

/**
 * เดินอ่าน zip อีกรอบ แล้วเรียก onFile กับไฟล์ที่อยู่ในแผน (ทีละไฟล์ตามลำดับ)
 * onFile ต้องอ่าน stream ให้หมดก่อนจะ resolve
 */
export function extractPlanned(
  path: string,
  wanted: Map<string, PlannedFile>,
  onFile: (file: PlannedFile, stream: Readable) => Promise<void>,
): Promise<void> {
  return new Promise((resolve, reject) => {
    yauzl.open(path, { ...OPEN_OPTIONS, autoClose: true }, (err, zip) => {
      if (err) return reject(new ArchiveError("invalid_zip", `not a valid zip file: ${err.message}`));
      zip.on("error", (e) => reject(new ArchiveError("invalid_zip", `zip is corrupt: ${e.message}`)));
      zip.on("end", () => resolve());
      zip.on("entry", (entry: yauzl.Entry) => {
        const file = wanted.get(entry.fileName);
        if (!file) return zip.readEntry();
        zip.openReadStream(entry, (openErr, stream) => {
          if (openErr) {
            zip.close();
            return reject(new ArchiveError("invalid_zip", `cannot read ${entry.fileName}: ${openErr.message}`));
          }
          onFile(file, stream).then(
            () => zip.readEntry(),
            (e) => {
              stream.destroy();
              zip.close();
              reject(e);
            },
          );
        });
      });
      zip.readEntry();
    });
  });
}
