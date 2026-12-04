import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";

/**
 * ดูรูปขนาดเต็มในหน้าต่างเต็มจอ — ปิดด้วย Esc, ปุ่มปิด, หรือคลิกพื้นหลัง
 * รับ object URL ที่โหลดมาแล้ว จึงไม่ดึงรูปซ้ำ
 */
export function ImageLightbox({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const { t } = useTranslation();
  const closeRef = useRef<HTMLButtonElement>(null);
  // เก็บ onClose ใน ref กัน effect รันซ้ำทุกครั้งที่ parent render
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, []);

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={alt || t("common.zoomImage")} className="fixed inset-0 z-[70] flex items-center justify-center p-4 sm:p-8">
      <div className="absolute inset-0 bg-black/80" onClick={onClose} aria-hidden />
      <button
        ref={closeRef}
        type="button"
        onClick={onClose}
        aria-label={t("common.close")}
        className="absolute top-4 right-4 z-10 inline-flex size-10 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 focus-visible:ring-2 focus-visible:ring-white"
      >
        <X className="size-5" aria-hidden />
      </button>
      <img
        src={src}
        alt={alt}
        className="relative h-auto max-h-[90vh] w-[min(92vw,1600px)] rounded-md object-contain shadow-pop"
        onClick={onClose}
      />
    </div>,
    document.body,
  );
}
