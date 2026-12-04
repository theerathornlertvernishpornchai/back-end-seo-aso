import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Inbox, KeyRound, LockKeyhole, RefreshCw, TriangleAlert } from "lucide-react";
import { ApiError } from "../../lib/api";
import { Button } from "../ui";
import { requestApiKeyDialog } from "./ApiKeyDialog";

/** Empty state: icon + หัวข้อ + คำอธิบาย + ปุ่มนำไปทำต่อ (สเปก §7) */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
}: {
  icon?: typeof Inbox;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <div className="mb-1 inline-flex size-12 items-center justify-center rounded-full bg-surface-2 text-muted">
        <Icon className="size-5" aria-hidden />
      </div>
      <p className="font-medium">{title}</p>
      {description && <p className="max-w-md text-sm text-muted">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** หน้าที่ยังไม่มี endpoint ใน backend */
export function PendingApi({ message }: { message: string }) {
  const { t } = useTranslation();
  return <EmptyState icon={Inbox} title={message} description={t("common.notAvailableHint")} />;
}

/** ยังไม่ได้ login และไม่มี API key — ทุกหน้าที่เรียก API แอดมินใช้ร่วมกัน */
export function NeedApiKey() {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon={KeyRound}
      title={t("common.signInRequired")}
      action={
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Link to="/admin/login" className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-fg hover:brightness-110">
            {t("common.signIn")}
          </Link>
          <Button variant="secondary" onClick={requestApiKeyDialog}>
            {t("common.setApiKey")}
          </Button>
        </div>
      }
    />
  );
}

/** แถบ error ในการ์ด (ไม่ใช่หน้าเต็ม) + request ID คัดลอกได้ (สเปก §7) */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const { t } = useTranslation();
  const apiErr = error instanceof ApiError ? error : null;
  const message = apiErr?.message && apiErr.status !== 500 ? apiErr.message : t("common.unknownError");
  return (
    <div role="alert" className="flex flex-col items-center gap-3 px-6 py-10 text-center">
      <TriangleAlert className="size-6 text-danger" aria-hidden />
      <p className="font-medium text-danger">{t("state.error.title")}</p>
      <p className="max-w-md text-sm text-muted">{message}</p>
      {apiErr?.requestId && (
        <p className="text-xs text-muted">
          {t("state.error.requestId")}: <code className="font-mono">{apiErr.requestId}</code>
        </p>
      )}
      {onRetry && (
        <Button onClick={onRetry} variant="secondary">
          <RefreshCw className="size-4" aria-hidden />
          {t("common.retry")}
        </Button>
      )}
    </div>
  );
}

/** 403 — แสดงผลเท่านั้น การตัดสินสิทธิ์จริงมาจาก API (สเปก §7) */
export function ForbiddenState({ roles }: { roles: string }) {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon={LockKeyhole}
      title={t("state.forbidden.title", { roles })}
      action={
        <Link to="/admin" className="text-sm font-medium text-primary hover:underline">
          {t("state.forbidden.back")}
        </Link>
      }
    />
  );
}

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">{children}</div>;
}
