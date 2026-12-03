import { useTranslation } from "react-i18next";
import { CircleCheck, CircleX, Globe, PenLine, TriangleAlert, Clock } from "lucide-react";
import { Badge, type Tone } from "../ui";
import { formatThaiTime, type TimeMode } from "../../lib/time";
import type { DeliveryStatus, StoryStatus } from "../../lib/types";

const STORY: Record<StoryStatus, { tone: Tone; icon: typeof PenLine }> = {
  draft: { tone: "warning", icon: PenLine },
  approved: { tone: "info", icon: CircleCheck },
  published: { tone: "success", icon: Globe },
  rejected: { tone: "muted", icon: CircleX },
};

/** สถานะ story: สี + ไอคอน + ข้อความ (สเปก §2.7 ห้ามพึ่งสีอย่างเดียว) */
export function StoryStatusBadge({ status }: { status: StoryStatus }) {
  const { t } = useTranslation();
  const cfg = STORY[status];
  const Icon = cfg.icon;
  return (
    <Badge tone={cfg.tone} icon={<Icon className="size-3.5" aria-hidden />}>
      {t(`status.story.${status}`)}
    </Badge>
  );
}

const DELIVERY: Record<DeliveryStatus, { tone: Tone; icon: typeof Clock }> = {
  pending: { tone: "info", icon: Clock },
  delivered: { tone: "success", icon: CircleCheck },
  failed: { tone: "danger", icon: TriangleAlert },
};

export function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  const { t } = useTranslation();
  const cfg = DELIVERY[status];
  const Icon = cfg.icon;
  return (
    <Badge tone={cfg.tone} icon={<Icon className="size-3.5" aria-hidden />}>
      {t(`status.delivery.${status}`)}
    </Badge>
  );
}

/** เวลาไทย + <time dateTime> + tooltip เวลาเต็ม (สเปก §2.6) */
export function ThaiTime({ iso, mode = "absolute" }: { iso: string | null | undefined; mode?: TimeMode }) {
  if (!iso) return <span className="text-muted">—</span>;
  return (
    <time dateTime={iso} title={formatThaiTime(iso, "full")} className="whitespace-nowrap">
      {formatThaiTime(iso, mode)}
    </time>
  );
}
