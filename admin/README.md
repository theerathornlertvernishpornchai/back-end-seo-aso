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
   - ต้องเป็น admin key ซึ่งสร้างด้วย `npm run key:create` ใน `api/` (API สร้าง admin key ผ่าน HTTP ไม่ได้)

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
| Dashboard | บางส่วน | draft count และ webhook failed จาก list endpoint, KPI อื่นเป็น "—" |
| คิวตรวจ Stories | ใช้งานได้ | `GET/PATCH /v1/admin/stories…`, approve, reject, publish |
| Stories ทั้งหมด | ใช้งานได้ | `GET /v1/admin/stories` (กรองสถานะจาก URL) |
| หมวดข่าว | ใช้งานได้ | `GET/POST /v1/admin/categories` |
| Webhooks | บางส่วน | `GET /v1/admin/webhook-deliveries`, retry; แท็บ subscriptions ยังไม่มี list |
| Failed & Retry | บางส่วน | แท็บ webhook ใช้ได้; แท็บ ingest และรูปยังไม่มี API |
| Consumers | บางส่วน | สร้าง consumer และกำหนดหมวด; ยังไม่มี list |
| API keys | บางส่วน | สร้าง (แสดงครั้งเดียว) และเพิกถอน; ยังไม่มี list |
| สุขภาพระบบ | ใช้งานได้ | `GET /health` (ไม่ใช่ `/v1/admin/health` ตามสเปก) |
| เอกสาร API | ใช้งานได้ | หน้าอ่านอย่างเดียว |
| Raw items, Ingestion, แหล่งข่าว, รูปภาพ, ผู้ใช้, Audit log, ตั้งค่า | ยังไม่มี API | แสดง empty state |

badge บน sidebar คำนวณจาก list ที่มีอยู่แทน `nav-counts`: จำนวน draft และ webhook ที่ล้มเหลว

## ยังไม่ได้ทำ / ข้อจำกัด
- Diff tab ในคิวตรวจ: เป็น placeholder เพราะ API ไม่มี snapshot ฉบับต้นฉบับ
- ค้นหา ⌘K ค้นได้เฉพาะเมนู ยังไม่รวม story และ raw item
- ยังไม่มีระบบ login และ role จริง (`lib/admin/role.ts`) ทุกเมนูและปุ่มจึงแสดงอยู่
- ฟอนต์ IBM Plex Sans Thai ยังไม่ได้โหลด ใช้ฟอนต์ระบบแทน
- ยังไม่ได้ตั้ง ESLint
- ยังไม่ได้ทดสอบกับข้อมูลจริง ต้องให้ MySQL ทำงานก่อน (ผ่าน `/health` ตอบ `ok`)

## ข้อตัดสินใจที่ต่างจากสเปก
- ไม่ใช้ shadcn/Radix, react-hook-form, zod และ Recharts ทำ UI primitives เองด้วย Tailwind
- ใช้ `react-i18next` แทน `next-intl` เพราะโปรเจกต์เป็น Vite
- ค่า API key ของแอดมินเก็บใน `sessionStorage` (สเปกไม่ได้ระบุวิธี ยังรอการยืนยัน)
- ยังไม่มี auth guard ใดๆ ตามกฎในสเปก การตรวจสิทธิ์จริงอยู่ที่ API
