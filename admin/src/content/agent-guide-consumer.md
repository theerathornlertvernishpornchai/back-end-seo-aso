# คู่มือเชื่อมต่อ News Intake — ดึงข่าว (Consumer)

ไฟล์นี้สร้างจากหน้า **API keys** ของระบบ News Intake ให้ส่งไฟล์นี้ให้ agent/ระบบที่จะดึงข่าวอ่าน แล้วสั่งให้เชื่อมต่อได้เลย

> **เรื่องรอบการดึง/ความถี่:** คู่มือนี้ไม่กำหนดรอบหรือความถี่ในการดึงข่าว ให้ตั้งตามการตั้งค่าของ agent เอง

## ข้อมูลเชื่อมต่อ

| รายการ | ค่า |
| --- | --- |
| Base URL | `{{BASE_URL}}` |
| ชื่อ key | {{KEY_NAME}} |
| Header ยืนยันตัวตน | `X-API-Key: <API key>` |
| API key | `{{API_KEY}}` |

ข้อควรปฏิบัติกับ API key
- เก็บใน secret/ตัวแปรสภาพแวดล้อมของ agent เช่น `NEWS_INTAKE_API_KEY` ห้ามใส่ในโค้ด, git หรือ log
- key นี้อ่านข่าวได้เท่านั้น และเห็นเฉพาะข่าวที่ **เผยแพร่แล้ว (`published`)** ในหมวดที่ผู้ดูแลอนุญาต
- ถ้า key หลุด ให้แจ้งผู้ดูแลเพิกถอนที่หน้า API keys แล้วออก key ใหม่

## คำสั่งตั้งต้นสำหรับ agent

> คุณเชื่อมต่อกับระบบ News Intake ที่ `{{BASE_URL}}` เพื่ออ่านข่าวที่เผยแพร่แล้ว
> ใช้ `GET /v1/feed` ดึงรายการข่าวแบบแบ่งหน้า และ `GET /v1/stories/:id` ดูข่าวเดียว
> ถ้าเป็นเว็บเกม ให้ดึงข่าวที่ผูกเกมด้วย `GET /v1/game-news` (หรือ `?game=<slug>`) และดึงรายการเกมด้วย `GET /v1/games`
> ใช้ header `X-API-Key` เสมอ เก็บ `next_cursor` และ `ETag` เพื่อดึงเฉพาะส่วนที่เปลี่ยน

## 1) รายการข่าว — `GET /v1/feed`

| พารามิเตอร์ | ข้อกำหนด |
| --- | --- |
| `category` | รหัสหมวด (ต้องเป็นหมวดที่ key นี้อ่านได้ ไม่เช่นนั้นได้ `403`) ไม่ใส่ = ทุกหมวดที่อ่านได้ |
| `since` | ISO 8601 พร้อม offset — เฉพาะข่าวที่เผยแพร่ตั้งแต่เวลานี้ |
| `cursor` | ค่า `next_cursor` จากหน้าก่อนหน้า |
| `limit` | 1–100 (ค่าเริ่มต้น 20) |

```bash
curl "{{BASE_URL}}/v1/feed?limit=20" -H "X-API-Key: $NEWS_INTAKE_API_KEY"
```

ผลสำเร็จ `200` เรียงจากเผยแพร่ล่าสุดก่อน
```json
{
  "items": [
    {
      "id": 45,
      "title": "หัวข้อข่าว",
      "summary": "สรุปสั้น",
      "body": "เนื้อหาเต็ม",
      "category": "technology",
      "tags": ["ai"],
      "language": "th",
      "status": "published",
      "published_at": "2026-12-02T03:00:00.000Z",
      "updated_at": "2026-12-02T03:05:00.000Z",
      "sources": [{ "source_name": "ชื่อสื่อ", "source_url": "https://example.com/a" }],
      "images": [{ "url": "{{BASE_URL}}/storage/images/<key>.webp", "mime": "image/webp", "width": 1200, "height": 800 }],
      "related_game": null
    }
  ],
  "next_cursor": "MTc2NDY0...."
}
```

`related_game` จะมีค่าเมื่อข่าวนั้นผูกกับเกม เช่น `{ "slug", "title", "description", "bundle_url" }` (`bundle_url` เป็น `null` ถ้าเกมยังไม่เผยแพร่)

การแบ่งหน้า: ถ้า `next_cursor` ไม่ใช่ `null` ให้เรียกซ้ำพร้อม `cursor=<next_cursor>` จนกว่าจะเป็น `null`

การประหยัดการดึง: ตอบกลับมี `ETag` ส่งค่านั้นใน header `If-None-Match` ครั้งถัดไป ถ้าไม่มีการเปลี่ยนแปลงจะได้ `304` (ไม่มี body)

## 2) ข่าวเดียว — `GET /v1/stories/:id`

```bash
curl "{{BASE_URL}}/v1/stories/45" -H "X-API-Key: $NEWS_INTAKE_API_KEY"
```
- ได้ข่าวรูปแบบเดียวกับใน `items`
- ได้ `404` เสมอถ้าไม่มีข่าว ยังไม่เผยแพร่ หรือหมวดนั้น key นี้อ่านไม่ได้ (ไม่แยกสาเหตุ)

## 3) รูปภาพ

- ที่อยู่รูปคือค่า `images[].url` (รูป `webp` ที่ระบบเก็บไว้) เปิดได้โดยไม่ต้องใช้ key เมื่อข่าวนั้นเผยแพร่แล้ว
- ใช้ URL นี้โดยตรง ไม่ต้องไปดึงจากเว็บต้นทาง

## 4) รหัสผิดพลาดและวิธีรับมือ

รูปแบบผิดพลาด: `{ "error": "<code>", "message": "...", "details": ... }`

| สถานะ | ความหมาย | วิธีรับมือ |
| --- | --- | --- |
| `400` | พารามิเตอร์/`cursor` ไม่ถูกต้อง | แก้ค่าแล้วส่งใหม่ |
| `401` | key ไม่ถูกต้องหรือถูกเพิกถอน | หยุด แจ้งผู้ดูแล ไม่ต้อง retry |
| `403` | `category` นี้ key อ่านไม่ได้ หรือ key ไม่ใช่ชนิด consumer | ขอสิทธิ์หมวดจากผู้ดูแล |
| `404` | ไม่พบข่าว | ข้ามข่าวนั้น |
| `5xx` / เครือข่ายล้มเหลว | ปัญหาชั่วคราว | retry พร้อมหน่วงเวลาเพิ่มขึ้นเรื่อย ๆ |

## 5) ทดสอบว่าเชื่อมต่อได้

```bash
curl -i "{{BASE_URL}}/v1/feed?limit=1" -H "X-API-Key: $NEWS_INTAKE_API_KEY"
```
- `200` = ใช้งานได้ (ถ้า `items` ว่างแปลว่ายังไม่มีข่าวเผยแพร่ในหมวดที่อ่านได้)
- `401` = key ไม่ถูกต้อง

## ภาคผนวก: ข่าวเกม (Game news)

ข่าวที่บอท/AI ส่งเข้าพร้อม `related_game_slug` และถูกเผยแพร่แล้ว ดึงแยกจาก feed ปกติ:

| endpoint | หน้าที่ |
| --- | --- |
| `GET /v1/game-news?game=&category=&since=&cursor=&limit=` | รายการข่าวที่ผูกเกม (`game` = slug เกม) |

```bash
curl "{{BASE_URL}}/v1/game-news?game=chicken-market-run&limit=20" -H "X-API-Key: $NEWS_INTAKE_API_KEY"
```

- รูปแบบ `items[]` เหมือน `/v1/feed` แต่ทุกแถวมี `related_game` ของเกมที่เผยแพร่แล้ว
- ใช้โชว์หัวข้อ รูป สรุป/เนื้อหา SEO บนหน้าเกม โดยไม่ต้องเขียนคอนเทนต์เองในเว็บ
- สิทธิ์หมวดเดียวกับ feed: ต้องอ่านได้ทั้งหมวดของข่าวและหมวดของเกม

## ภาคผนวก: ดึงเกม (Games)

ระบบเก็บเกมเว็บที่ build แล้ว (zip) และให้ดึงด้วย key เดิม เห็นเฉพาะเกมที่ **เผยแพร่แล้ว** ในหมวดที่ key นี้อ่านได้ (หมวดเดียวกับข่าว) เว็บปลายทางดาวน์โหลด zip ไปแตกและโฮสต์เองแล้วเปิดเล่นผ่าน `index.html`

| endpoint | หน้าที่ |
| --- | --- |
| `GET /v1/games?category=&limit=` | รายการเกม (`limit` 1–100, ค่าเริ่มต้น 50) |
| `GET /v1/games/:slug` | รายละเอียดเกมเดียว |
| `GET /v1/games/:slug/bundle` | ดาวน์โหลด zip ของเวอร์ชันที่ผู้ดูแลเลือกไว้ |

```bash
curl "{{BASE_URL}}/v1/games" -H "X-API-Key: $NEWS_INTAKE_API_KEY"
curl -o game.zip "{{BASE_URL}}/v1/games/chicken-market-run/bundle" -H "X-API-Key: $NEWS_INTAKE_API_KEY"
```

ตัวอย่างรายการใน `items`
```json
{
  "slug": "chicken-market-run",
  "title": "ไก่ข้ามถนนหน้าตลาด",
  "description": null,
  "category": { "code": "games", "name": "เกม" },
  "tags": ["arcade"],
  "version": { "version": 2, "sha256": "<hex>", "bytes": 5740928, "file_count": 20, "root_prefix": "", "entry": "index.html" },
  "bundle_url": "{{BASE_URL}}/v1/games/chicken-market-run/bundle"
}
```

- `bundle_url` ต้องส่ง `X-API-Key` เหมือน endpoint อื่น (ห้ามใส่ key ในโค้ดฝั่งเบราว์เซอร์ ให้ดาวน์โหลดจากเซิร์ฟเวอร์ของคุณ)
- ตรวจไฟล์ได้จาก header `x-content-sha256` หรือ `version.sha256` เทียบกับ SHA-256 ของ zip ที่ได้
- ถ้า `root_prefix` ไม่ว่าง (เช่น `dist/`) แปลว่า `index.html` อยู่ในโฟลเดอร์นั้นใน zip
- รองรับ `ETag` / `If-None-Match` (ได้ `304` ถ้าเวอร์ชันไม่เปลี่ยน) จึงเช็ก `sha256` เพื่ออัปเดตเฉพาะเมื่อมีเวอร์ชันใหม่
- ได้ `404` เสมอถ้าไม่มีเกม ยังไม่เผยแพร่ หรือหมวดนั้นอ่านไม่ได้

## ภาคผนวก: รับข่าวแบบ push (Webhook)

ถ้าไม่อยากดึงเอง ผู้ดูแล (owner/admin) สามารถตั้ง webhook ให้ระบบส่งข่าวมายัง URL ของคุณเมื่อมีข่าวเผยแพร่ (ตั้งค่าที่หน้า Webhooks ไม่ใช่ที่ agent)

- ระบบ `POST` ไปที่ URL ที่ตั้งไว้ เนื้อหา: `{ "event": "story.published", "delivered_at": "...", "story": { ...ข่าวรูปแบบเดียวกับ feed } }`
- header ที่ส่งมา: `x-event-id` (รหัสการส่ง ใช้กันประมวลผลซ้ำ) และ `x-signature` รูปแบบ `t=<unix วินาที>,v1=<hex>`
- ลายเซ็น: `v1 = HMAC_SHA256(secret, "<t>.<raw body>")` — ต้องคำนวณจาก **raw body** ที่ได้รับ ก่อนแปลง JSON
- ตอบ `2xx` เมื่อรับสำเร็จ ถ้าไม่ใช่ 2xx ระบบจะลองส่งใหม่
- แนะนำให้ตรวจว่า `t` ไม่เก่าเกินไป (เช่นภายใน 5 นาที) และใช้ `x-event-id` กันรับซ้ำ

ตัวอย่างตรวจลายเซ็น (Node.js)
```js
import { createHmac, timingSafeEqual } from "node:crypto";

export function verifySignature(secret, header, rawBody) {
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header ?? "");
  if (!m) return false;
  const expected = createHmac("sha256", secret).update(`${m[1]}.${rawBody}`).digest();
  const given = Buffer.from(m[2], "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
```
