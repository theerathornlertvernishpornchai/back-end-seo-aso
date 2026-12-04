# admin — หลังบ้านแอดมิน (news-intake-backend)

UI shell และ page templates ตาม `admin-shell-spec.md` (v0.2) ทำด้วย Vite + React + TypeScript + Tailwind v4
แยกจาก `api/` และไม่แก้ ingest, dedup, webhook, DB schema หรือ API contract

## รันในเครื่อง

1. รัน API ก่อน (ดูขั้นตอนใน README หลักของโปรเจกต์) ให้ `http://127.0.0.1:3000/health` ตอบได้
2. ติดตั้งและรัน admin
   ```bash
   cd admin
   npm install
   npm run dev
   ```
3. เปิด `http://localhost:5173/admin`
4. กดเมนูผู้ใช้ (ไอคอนขวาบน) แล้ว "ตั้งค่า API key" กรอก admin key
   - key เก็บใน `sessionStorage` ของแท็บนั้นเท่านั้น หายเมื่อปิดแท็บ
   - ล็อกอินด้วยอีเมลและรหัสผ่านของแอดมิน หรือใช้ admin key (`npm run key:create` ใน `api/`; API สร้าง admin key ผ่าน HTTP ไม่ได้)

Vite proxy `/v1`, `/health`, `/storage` ไปที่ `API_ORIGIN` (ค่าเริ่มต้น `http://127.0.0.1:3000`) จึงไม่ต้องเปิด CORS ฝั่ง API

### คำสั่งอื่น
- `npm run typecheck` — ตรวจ type
- `npm run build` — typecheck + build ไป `dist/`
- `npm run preview` — ดู build

## โครงสร้าง

```
src/
  App.tsx                 เส้นทาง 17 หน้า ภายใต้ /admin
  main.tsx                QueryClient, Toast, Router, ธีม
  i18n.ts                 react-i18next (ภาษาเริ่มต้น th)
  locales/th.json         ข้อความทั้งหมดของ UI (ห้ามเขียนไทยตรงๆ ใน JSX)
  index.css               design tokens Light/Dark (สเปก §2)
  components/ui.tsx       Button, Badge, Card, Field, Dialog ฯลฯ
  components/admin/       Layout, Sidebar, Topbar, states, toast, status badge
  lib/admin/nav.ts        เมนู 5 กลุ่ม 17 หน้า + NAV_VISIBILITY (UI-only)
  lib/admin/permissions.ts can() (UI-only)
  lib/admin/role.ts       แหล่งเดียวของ role ปัจจุบัน (ยังคืน undefined = แสดงทุกอย่าง)
  lib/api.ts              fetch wrapper, X-API-Key จาก sessionStorage
  lib/queries.ts          React Query hooks ของ endpoint ที่มีอยู่จริง
  lib/types.ts            DTO ตามที่ api/ ส่งจริง
  pages/                  หน้าแต่ละหน้า
```

## สถานะหน้า

| หน้า | สถานะ | แหล่งข้อมูล |
|---|---|---|
| Dashboard | ใช้งานได้ | `GET /v1/admin/dashboard?range=today\|7d` (KPI 5 ตัว + Stories ล่าสุด); ingest ล้มเหลวเป็น "—" |
| Raw items | ใช้งานได้ | `GET /v1/admin/raw-items` (กรองบอท/สถานะ/หมวด/ค้นหาหัวข้อ, cursor), `GET /v1/admin/raw-items/:id` |
| Ingestion log | ใช้งานได้ | `GET /v1/admin/audit-logs?action_prefix=ingest.` (ไม่มีรายการที่ถูกปฏิเสธ เพราะไม่ได้บันทึกไว้) |
| แหล่งข่าว & บอท | ใช้งานได้ | `GET/POST /v1/admin/agents`, ingest ล่าสุดจาก `GET /v1/admin/health` |
| คิวตรวจ Stories | ใช้งานได้ | `GET/PATCH /v1/admin/stories…`, approve, reject, publish; แท็บ Diff เทียบกับ `original` |
| Stories ทั้งหมด | ใช้งานได้ | `GET /v1/admin/stories` (กรองสถานะจาก URL) |
| หมวดข่าว | ใช้งานได้ | `GET/POST /v1/admin/categories`, `PATCH` (แก้ชื่อ), `DELETE` (409 `category_in_use` เมื่อยังถูกใช้) |
| รูปภาพ | ใช้งานได้ | `GET /v1/admin/images` (cursor) |
| Webhooks | ใช้งานได้ | แท็บ deliveries: `GET …/webhook-deliveries`, retry; แท็บ subscriptions: list + สร้าง (secret แสดงครั้งเดียว) |
| Failed & Retry | บางส่วน | แท็บ webhook ใช้ได้; แท็บ ingest และรูปที่ล้มเหลวยังไม่มีข้อมูลที่เก็บไว้ |
| Consumers | ใช้งานได้ | `GET/POST /v1/admin/consumers`, `PUT …/categories` |
| API keys | ใช้งานได้ | `GET /v1/admin/api-keys` (ไม่มี key จริงและ hash), สร้าง (แสดงครั้งเดียว), เพิกถอน (ยืนยันก่อน) |
| สุขภาพระบบ | ใช้งานได้ | `GET /v1/admin/health` เมื่อมี API key (backend คิด status); ไม่มี key แสดงแค่ `GET /health` |
| เอกสาร API | ใช้งานได้ | หน้าอ่านอย่างเดียว |
| Audit log | ใช้งานได้ | `GET /v1/admin/audit-logs` (กรอง entity/action, cursor) |
| ตั้งค่า, ผู้ใช้ & บทบาท | ยังไม่มี API | แสดง empty state (ไม่มีตารางหรือระบบ role) |

badge บน sidebar และ topbar ใช้ `GET /v1/admin/nav-counts`: `reviewQueue` = story draft, `webhookFailures` = delivery failed, `rawPending` = raw item ของ story ที่ยัง draft

## ค่าเริ่มต้นที่เลือกเอง (⚑ OPEN ในสเปก ยังไม่ได้ยืนยัน)
- ต้นฉบับสำหรับ Diff = raw item แรกที่สร้างข่าว (ไม่มี migration)
- API key "ต้องดู" = ยังไม่ถูกเพิกถอน และไม่ได้ใช้เกิน 30 วัน หรือไม่เคยใช้
- สุขภาพระบบ: webhook สำเร็จ ≥ 90% (ตัวอย่างอย่างน้อย 10 รายการใน 24 ชม.), คิว retry ≤ 100, บอทไม่ ingest เกิน 24 ชม. ถือว่า degraded
- "วันนี้" ตามเวลาไทย (UTC+7)

## ยังไม่ได้ทำ / ข้อจำกัด
- ค้นหา ⌘K ค้นได้เฉพาะเมนู ยังไม่รวม story และ raw item
- บทบาทมาจาก `GET /v1/auth/me` (`lib/admin/role.ts`) ระหว่างยังโหลดทุกเมนูแสดงอยู่ชั่วคราว การตรวจสิทธิ์จริงอยู่ที่ API
- ไม่มี endpoint ลบ webhook subscription (ไม่อยู่ในขอบเขตที่สั่ง)
- ข่าวที่รวมเข้า story ที่ approved/published ไม่แก้ body และไม่ผูกรูปใหม่แล้ว (ดู SPEC ข้อ 5) story ที่ถูกรวมก่อนหน้านี้ยังมีเนื้อหาที่ต่อท้ายไว้และรูปที่ผูกไว้
- รายการ admin ส่วนใหญ่ใช้ `limit` ไม่ใช่ cursor (ยกเว้น raw items, ingestion, รูป, audit)
- ฟอนต์ IBM Plex Sans Thai ยังไม่ได้โหลด ใช้ฟอนต์ระบบแทน
- ยังไม่ได้ตั้ง ESLint

## ข้อตัดสินใจที่ต่างจากสเปก
- ไม่ใช้ shadcn/Radix, react-hook-form, zod และ Recharts ทำ UI primitives เองด้วย Tailwind
- ใช้ `react-i18next` แทน `next-intl` เพราะโปรเจกต์เป็น Vite
- ค่า API key ของแอดมินเก็บใน `sessionStorage` (สเปกไม่ได้ระบุวิธี ยังรอการยืนยัน)
- ยังไม่มี auth guard ใดๆ ตามกฎในสเปก การตรวจสิทธิ์จริงอยู่ที่ API
