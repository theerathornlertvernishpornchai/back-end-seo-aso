# news-intake-backend

ระบบหลังบ้านสำหรับรับข่าวจากแหล่งภายนอกผ่าน API แล้วส่งต่อไปยังผู้ใช้ภายนอก ทั้งแบบให้ดึงเอง (pull) และแบบผลักออกไป (webhook)

ข่าวจะถูกส่งเข้ามาโดย AI agents ผ่าน `POST /v1/ingest` ในช่วงพัฒนา โมจิ (Moji) ซึ่งเป็นผู้ช่วยบน Grok Bot จะทำหน้าที่รวมข่าวจากหลายแหล่งให้เหลือเรื่องเดียว แล้วส่งเข้า ingest เอง ตัวแบ็กเอนด์ไม่เก็บ AI key

รายละเอียดสเปกเฟส 1 ทั้งหมดอยู่ใน [docs/SPEC.md](docs/SPEC.md) และสถานะการทำงานจริงของหน้าแอดมินอยู่ใน [admin/README.md](admin/README.md)

## ขอบเขตเฟส 1

- **รับเข้า:** `POST /v1/ingest` ให้บอทส่งข่าวเข้ามา
- **ส่งออก:** pull API แยกตามหมวด (`GET /v1/feed`, `GET /v1/stories/:id`, `GET /v1/game-news`) พร้อม consumer API key ที่จำกัดหมวด และ webhook ที่ push ไปเฉพาะโดเมนใน allowlist
- **อนุมัติข่าว:** ผ่าน API ของแอดมิน (`/v1/admin/...`) และหน้าหลังบ้านใน `admin/`
- **หน้าแอดมิน (React + Vite ใน `admin/`):** มี UI และหน้าหลัก login ด้วยอีเมลรหัสผ่าน (บทบาท owner/admin/editor/viewer) หรือใช้ admin API key ก็ได้

## โครงสร้าง

- `api/` — แบ็กเอนด์ Node.js + TypeScript + Fastify + Zod + Prisma (MySQL) + sharp
- `admin/` — หน้าหลังบ้านแอดมิน React + Vite + Tailwind (ดู `admin/README.md`)
- `docs/SPEC.md` — สเปกเฟส 1

## รันในเครื่อง

ไม่ใช้ Docker และไม่ใช้ cloud ฐานข้อมูลใช้ MySQL ที่รันในเครื่อง (เช่น Laragon; ทดสอบแล้วบน MySQL 5.7)

1. ติดตั้ง Node.js 20 ขึ้นไป
2. เปิด MySQL ในเครื่อง (Laragon: กด Start All) แล้วสร้างฐานข้อมูล `news_intake`
   ```sql
   CREATE DATABASE IF NOT EXISTS news_intake CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
   ```
3. คัดลอก `api/.env.example` เป็น `api/.env` แล้วใส่ `DATABASE_URL` ของเครื่องเอง (ถ้ารหัสผ่านมีอักขระพิเศษ ให้ percent-encode) ห้าม commit ไฟล์ `.env`
4. ติดตั้ง dependency และสร้าง Prisma client
   ```bash
   cd api
   npm install
   npm run prisma:generate
   ```
5. ใช้ migration ที่มีอยู่แล้ว (`prisma/migrations/20261202080533_init`)
   ```bash
   npm run prisma:deploy
   ```
   ตอนพัฒนาและต้องการสร้าง migration ใหม่ ใช้ `npm run prisma:migrate -- --name <ชื่อ>`
6. สร้างบัญชี owner คนแรก (ตั้งรหัสผ่านเอง อย่างน้อย 12 ตัวอักษร ระบบถามแบบไม่แสดงตัวอักษร)
   ```bash
   npm run admin:create -- --email owner@example.com --name "เจ้าของระบบ" --role owner
   ```
   ถ้าต้องการ admin API key ด้วย (แสดงครั้งเดียว เก็บไว้ให้ดี)
   ```bash
   npm run key:create -- --name "Local Admin" --email admin@local.test
   ```
7. สตาร์ท API
   ```bash
   npm run dev
   ```
   ทดสอบว่าทำงาน: `GET http://127.0.0.1:3000/health`
8. (ไม่บังคับ) รันหน้าแอดมิน ในอีกเทอร์มินัล
   ```bash
   cd admin
   npm install
   npm run dev
   ```
   เปิด `http://localhost:5173/admin` แล้วตั้ง admin key จากเมนูผู้ใช้ (เก็บใน sessionStorage ของแท็บ)

### คำสั่งอื่น

- `npm test` — unit tests (ใน `api/`)
- `npm run typecheck` — ตรวจ type (ใน `api/`)
- `npm run build && npm start` — รันจาก `dist/` (ใน `api/`)

### ขั้นตอนเริ่มต้นใช้งานผ่าน API (ตัวอย่าง)

ทุกคำขอของแอดมินใช้ header `X-API-Key: <admin key>`

1. สร้างหมวด: `POST /v1/admin/categories` `{"code":"technology","name":"เทคโนโลยี"}`
2. สร้างบอท: `POST /v1/admin/agents` `{"code":"moji","name":"Moji"}`
3. สร้าง API key ของบอท: `POST /v1/admin/api-keys` `{"name":"moji ingest","role":"ingest","agent_code":"moji"}`
4. สร้าง consumer และกำหนดหมวด: `POST /v1/admin/consumers` แล้ว `PUT /v1/admin/consumers/:id/categories` `{"category_codes":["technology"]}`
5. สร้าง API key ของ consumer: `POST /v1/admin/api-keys` `{"name":"web A","role":"consumer","consumer_id":1}`

หน้าแอดมินทำขั้นตอนเหล่านี้ได้เช่นกัน (หมวด, บอท, consumer, API key, webhook subscription)

## ตัวอย่าง JSON ของข่าว 1 ชิ้นที่ส่งเข้า ingest

นี่เป็น**ข้อเสนอ** ยังไม่ใช่สคีมาสุดท้าย อาจปรับได้อีกเมื่อลงมือทำ API

```json
{
  "title": "ตัวอย่างหัวข้อข่าว",
  "body": "เนื้อหาข่าวฉบับเต็ม...",
  "summary": "สรุปสั้น ๆ ของข่าว",
  "image_urls": [
    "https://example.com/photo-1.jpg"
  ],
  "source_name": "ชื่อสื่อต้นทาง",
  "source_url": "https://example.com/original-article",
  "published_at": "2026-12-02T10:00:00+07:00",
  "category": "technology",
  "tags": ["ai", "startup"],
  "language": "th",
  "agent_id": "moji",
  "external_id": "moji:abc123"
}
```

## คำถามที่ยังรอคำตอบ

1. ระบบนี้จะส่งข่าวไปให้เว็บหรือผู้ใช้รายใดบ้าง (รายชื่อเว็บ / consumer) เช่น Stock Comic หรือเว็บข่าวที่จะทำใหม่
