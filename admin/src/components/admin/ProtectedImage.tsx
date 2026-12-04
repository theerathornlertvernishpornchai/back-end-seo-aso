import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImageOff, ZoomIn } from "lucide-react";
import { fetchProtectedBlob } from "../../lib/api";
import { Skeleton } from "../ui";
import { ImageLightbox } from "./ImageLightbox";

/**
 * รูปที่ต้องมี API key: ดึงเป็น blob ด้วย header แล้วแสดงผ่าน object URL (ยกเลิกและ revoke เมื่อ unmount)
 * คลิกรูปเพื่อขยายเต็มจอ (ใช้ object URL เดิม ไม่ดึงซ้ำ)
 */
export function ProtectedImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const { t } = useTranslation();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    setFailed(false);
    setObjectUrl(null);
    fetchProtectedBlob(src)
      .then((blob) => {
        if (cancelled) return;
        created = URL.createObjectURL(blob);
        setObjectUrl(created);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [src]);

  if (failed) {
    return (
      <div className={`flex aspect-video w-full items-center justify-center gap-2 rounded-md bg-surface-2 text-xs text-muted ${className ?? ""}`}>
        <ImageOff className="size-4" aria-hidden />
        {t("page.storiesReview.imageFailed")}
      </div>
    );
  }
  if (!objectUrl) return <Skeleton className={`aspect-video w-full ${className ?? ""}`} />;
  return (
    <>
      <button
        type="button"
        onClick={() => setZoomed(true)}
        aria-label={`${t("common.zoomImage")}${alt ? `: ${alt}` : ""}`}
        className="group relative block size-full cursor-zoom-in rounded-md focus-visible:ring-2 focus-visible:ring-primary"
      >
        <img src={objectUrl} alt={alt} loading="lazy" className={`aspect-video w-full rounded-md object-cover transition-[filter] group-hover:brightness-90 ${className ?? ""}`} />
        <span className="pointer-events-none absolute right-2 bottom-2 inline-flex size-7 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden>
          <ZoomIn className="size-4" />
        </span>
      </button>
      {zoomed && <ImageLightbox src={objectUrl} alt={alt} onClose={() => setZoomed(false)} />}
    </>
  );
}
