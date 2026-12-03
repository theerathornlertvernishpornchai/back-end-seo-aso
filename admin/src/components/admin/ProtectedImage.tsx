import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImageOff } from "lucide-react";
import { fetchProtectedBlob } from "../../lib/api";
import { Skeleton } from "../ui";

/** รูปที่ต้องมี API key: ดึงเป็น blob ด้วย header แล้วแสดงผ่าน object URL (ยกเลิกและ revoke เมื่อ unmount) */
export function ProtectedImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const { t } = useTranslation();
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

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
  return <img src={objectUrl} alt={alt} loading="lazy" className={`aspect-video w-full rounded-md object-cover ${className ?? ""}`} />;
}
