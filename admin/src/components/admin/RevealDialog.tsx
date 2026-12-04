import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "lucide-react";
import { Button, Dialog, cx } from "../ui";

/**
 * ค่าลับที่แสดงครั้งเดียว (API key, webhook secret)
 * ปิดด้วย Esc/overlay ไม่ได้ จนกว่าจะติ๊กว่าเก็บแล้ว — ค่าไม่ถูกเก็บใน store/URL/cache และถูกล้างเมื่อปิด
 */
export function RevealDialog({
  title,
  value,
  warning,
  meta,
  extra,
  onClose,
}: {
  title: ReactNode;
  value: string;
  warning: ReactNode;
  meta?: ReactNode;
  /** ส่วนเสริมใต้คำเตือน (เช่น ปุ่มดาวน์โหลดคู่มือ) */
  extra?: ReactNode;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [ack, setAck] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard ไม่พร้อม (เช่น http ที่ไม่ใช่ localhost) — ผู้ใช้คัดลอกเองจากกล่องได้
    }
  };

  return (
    <Dialog
      open
      dismissible={false}
      onClose={() => undefined}
      title={title}
      footer={
        <Button
          variant="primary"
          disabled={!ack}
          onClick={() => {
            setAck(false);
            onClose();
          }}
        >
          {t("page.apiKeys.reveal.done")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {meta && <div className="text-sm text-muted">{meta}</div>}
        <div className="flex items-stretch gap-2">
          <code className="min-w-0 flex-1 break-all rounded-md border border-border bg-surface-2 px-3 py-2.5 font-mono text-sm select-all">
            {value}
          </code>
          <Button variant="secondary" onClick={() => void copy()} className="h-auto px-3" aria-label={t("common.copy")}>
            {copied ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />}
            {copied ? t("common.copied") : t("common.copy")}
          </Button>
        </div>
        <p className={cx("rounded-md border border-warning/40 bg-[color-mix(in_srgb,var(--warning)_10%,transparent)] px-3 py-2 text-sm text-warning")}>
          {warning}
        </p>
        {extra}
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[var(--primary)]"
            checked={ack}
            onChange={(e) => setAck(e.target.checked)}
          />
          {t("page.apiKeys.reveal.acknowledge")}
        </label>
      </div>
    </Dialog>
  );
}
