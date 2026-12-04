import ingestTemplate from "../content/agent-guide-ingest.md?raw";
import consumerTemplate from "../content/agent-guide-consumer.md?raw";

export type GuideRole = "ingest" | "consumer";

/** ข้อความที่ใส่แทน key จริงเมื่อไม่ได้เลือกใส่ key ลงในไฟล์ */
export const KEY_PLACEHOLDER = "<ใส่ API key ที่ได้รับตรงนี้>";

export interface GuideParams {
  role: GuideRole;
  /** ที่อยู่ API ที่ agent ต้องเรียก (ปกติคือ origin ของหน้าแอดมิน) */
  baseUrl: string;
  keyName: string;
  agentCode?: string | null;
  /** ใส่เมื่อต้องการให้ไฟล์มี key จริง — ไม่ใส่ = ใช้ข้อความแทน */
  apiKey?: string | null;
}

/** ค่าที่มาจากผู้ใช้ต้องไม่ทำให้ตาราง markdown พัง */
function cell(value: string): string {
  return value.replace(/\r?\n/g, " ").replace(/\|/g, "\\|");
}

/**
 * สร้างคู่มือ markdown จากเทมเพลต — แทนค่าในรอบเดียว
 * (ค่าที่ใส่เข้าไปจะไม่ถูกตีความเป็นตัวแปรซ้ำ เช่นชื่อ key ที่เป็น {{API_KEY}})
 */
export function buildAgentGuide(p: GuideParams): string {
  const template = p.role === "ingest" ? ingestTemplate : consumerTemplate;
  const values: Record<string, string> = {
    BASE_URL: p.baseUrl.replace(/\/+$/, ""),
    KEY_NAME: cell(p.keyName),
    AGENT_CODE: p.agentCode ?? "<agent_code>",
    API_KEY: p.apiKey ? p.apiKey : KEY_PLACEHOLDER,
  };
  return template.replace(/\{\{(BASE_URL|KEY_NAME|AGENT_CODE|API_KEY)\}\}/g, (_m, name: string) => values[name] ?? "");
}

export function guideFileName(role: GuideRole, slug: string): string {
  const safe = slug.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || "key";
  return `news-intake-${role === "ingest" ? "bot" : "consumer"}-guide-${safe}.md`;
}

export function downloadTextFile(filename: string, content: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
