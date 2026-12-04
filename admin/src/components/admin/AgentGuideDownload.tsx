import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { Button } from "../ui";
import { buildAgentGuide, downloadTextFile, guideFileName, type GuideRole } from "../../lib/agentGuide";

interface Props {
  role: GuideRole;
  keyName: string;
  agentCode?: string | null;
  /** มีเฉพาะตอนเพิ่งสร้าง key (แสดงครั้งเดียว) — ถ้ามีจะมีตัวเลือกใส่ key ลงไฟล์ */
  apiKey?: string;
  /** ใช้ตั้งชื่อไฟล์ */
  slug: string;
  /** ปุ่มเล็กสำหรับใส่ในตาราง (ไม่มี key) */
  compact?: boolean;
}

/** ดาวน์โหลดคู่มือ .md ให้ agent อ่านแล้วเชื่อมต่อได้เอง */
export function AgentGuideDownload({ role, keyName, agentCode, apiKey, slug, compact }: Props) {
  const { t } = useTranslation();
  const [withKey, setWithKey] = useState(false);

  const download = () => {
    const md = buildAgentGuide({
      role,
      baseUrl: window.location.origin,
      keyName,
      agentCode,
      apiKey: withKey ? apiKey : null,
    });
    downloadTextFile(guideFileName(role, slug), md);
  };

  if (compact) {
    return (
      <Button variant="secondary" className="h-8 px-3 text-xs" onClick={download} aria-label={`${t("page.apiKeys.guide.button")} ${keyName}`}>
        <Download className="size-3.5" aria-hidden />
        {t("page.apiKeys.guide.compact")}
      </Button>
    );
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border border-border p-3 text-sm">
      <p className="font-medium">{t("page.apiKeys.guide.title")}</p>
      <p className="text-muted">{t("page.apiKeys.guide.hint")}</p>
      {apiKey && (
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1 size-4 accent-[var(--primary)]" checked={withKey} onChange={(e) => setWithKey(e.target.checked)} />
          <span>{t("page.apiKeys.guide.includeKey")}</span>
        </label>
      )}
      {apiKey && withKey && <p className="text-warning">{t("page.apiKeys.guide.includeKeyWarning")}</p>}
      <Button variant="secondary" className="self-start" onClick={download}>
        <Download className="size-4" aria-hidden />
        {t("page.apiKeys.guide.button")}
      </Button>
    </div>
  );
}
