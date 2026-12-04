import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { FileArchive, UploadCloud } from "lucide-react";
import { cx } from "../../ui";
import { formatBytes } from "../../../lib/format";

/**
 * พื้นที่ลากไฟล์ .zip มาวาง (หรือคลิก/กด Enter เพื่อเลือกไฟล์)
 * ตรวจชนิดและขนาดฝั่งหน้าเว็บเพื่อบอกผู้ใช้เร็ว — API ตรวจซ้ำทั้งหมดอีกชั้น
 */
export function DropZone({
  file,
  onFile,
  disabled = false,
  maxBytes,
}: {
  file: File | null;
  onFile: (file: File | null) => void;
  disabled?: boolean;
  maxBytes: number;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accept = (files: FileList | File[] | null) => {
    setError(null);
    if (!files || files.length === 0) return;
    if (files.length > 1) {
      setError(t("page.deploy.drop.errors.one"));
      return;
    }
    const f = files[0]!;
    if (!f.name.toLowerCase().endsWith(".zip")) {
      setError(t("page.deploy.drop.errors.notZip"));
      return;
    }
    if (f.size === 0) {
      setError(t("page.deploy.drop.errors.empty"));
      return;
    }
    if (f.size > maxBytes) {
      setError(t("page.deploy.drop.errors.tooLarge", { max: formatBytes(maxBytes) }));
      return;
    }
    onFile(f);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    if (disabled) return;
    accept(e.dataTransfer.files);
  };

  const open = () => {
    if (!disabled) inputRef.current?.click();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      open();
    }
  };

  return (
    <div>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label={t("page.deploy.drop.aria")}
        onClick={open}
        onKeyDown={onKeyDown}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        className={cx(
          "flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-6 py-10 text-center transition-colors",
          over ? "border-primary bg-surface-2" : "border-border",
          disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-surface-2",
        )}
      >
        {file ? (
          <>
            <FileArchive className="size-8 text-primary" aria-hidden />
            <p className="font-medium break-all">{file.name}</p>
            <p className="text-sm text-muted">{formatBytes(file.size)}</p>
            <p className="text-xs text-muted">{t("page.deploy.drop.replace")}</p>
          </>
        ) : (
          <>
            <UploadCloud className="size-8 text-muted" aria-hidden />
            <p className="font-medium">{t("page.deploy.drop.title")}</p>
            <p className="text-sm text-muted">{t("page.deploy.drop.hint", { max: formatBytes(maxBytes) })}</p>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept=".zip,application/zip,application/x-zip-compressed"
          className="sr-only"
          tabIndex={-1}
          disabled={disabled}
          onChange={(e) => {
            accept(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
