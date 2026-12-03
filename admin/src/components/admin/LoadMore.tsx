import { useTranslation } from "react-i18next";
import { Button } from "../ui";

/** ปุ่มโหลดหน้าถัดไปของ cursor pagination */
export function LoadMore({
  hasNext,
  loading,
  onLoad,
  count,
}: {
  hasNext: boolean;
  loading: boolean;
  onLoad: () => void;
  count: number;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs text-muted">
      <span className="tabular-nums">{t("common.count", { count })}</span>
      {hasNext ? (
        <Button variant="secondary" className="h-8 px-3 text-xs" loading={loading} onClick={onLoad}>
          {t("common.loadMore")}
        </Button>
      ) : (
        <span>{t("common.endOfList")}</span>
      )}
    </div>
  );
}
