import { useTranslation } from "react-i18next";
import { PageHeader } from "../components/admin/PageHeader";
import { Card, CardHeader } from "../components/ui";

const SAMPLES = {
  ingest: `curl -X POST http://127.0.0.1:3000/v1/ingest \\
  -H "X-API-Key: <ingest key>" -H "Content-Type: application/json" \\
  -d '{"title":"ตัวอย่างหัวข้อข่าว","body":"เนื้อหาข่าว…","summary":"สรุปสั้น","image_urls":[],"source_name":"ชื่อสื่อ","source_url":"https://example.com/original","published_at":"2026-12-03T10:00:00+07:00","category":"technology","tags":["ตัวอย่าง"],"language":"th","agent_id":"moji","external_id":"example-001"}'`,
  feed: `curl http://127.0.0.1:3000/v1/feed -H "X-API-Key: <consumer key>"`,
  story: `curl http://127.0.0.1:3000/v1/stories/1 -H "X-API-Key: <consumer key>"`,
};

/** เอกสาร API อ่านอย่างเดียว (สเปก §6.4) — ตัวอย่างอ้างอิงจาก api/src/routes */
export function ApiDocsPage() {
  const { t } = useTranslation();
  const sections = [
    { id: "ingest", title: "POST /v1/ingest", desc: t("page.apiDocs.ingest"), code: SAMPLES.ingest },
    { id: "feed", title: "GET /v1/feed", desc: t("page.apiDocs.feed"), code: SAMPLES.feed },
    { id: "story", title: "GET /v1/stories/:id", desc: t("page.apiDocs.story"), code: SAMPLES.story },
  ];
  return (
    <>
      <PageHeader title={t("page.apiDocs.title")} description={t("page.apiDocs.description")} />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <nav aria-label={t("page.apiDocs.title")} className="hidden lg:block lg:sticky lg:top-24 lg:self-start">
          <ul className="flex flex-col gap-1 text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="block rounded-md px-3 py-2 text-muted hover:bg-surface-2 hover:text-text">
                  {s.title}
                </a>
              </li>
            ))}
            <li>
              <a href="#webhook" className="block rounded-md px-3 py-2 text-muted hover:bg-surface-2 hover:text-text">
                Webhook
              </a>
            </li>
          </ul>
        </nav>
        <div className="flex flex-col gap-6">
          {sections.map((s) => (
            <Card key={s.id} as="div" className="scroll-mt-24" >
              <div id={s.id} />
              <CardHeader title={<code className="font-mono text-base">{s.title}</code>} description={s.desc} />
              <div className="p-5">
                <pre className="overflow-x-auto rounded-md bg-surface-2 p-4 font-mono text-xs leading-5">{s.code}</pre>
              </div>
            </Card>
          ))}
          <Card as="div" className="scroll-mt-24">
            <div id="webhook" />
            <CardHeader title="Webhook" description={t("page.apiDocs.webhook")} />
          </Card>
        </div>
      </div>
    </>
  );
}
