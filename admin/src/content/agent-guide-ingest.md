# คู่มือเชื่อมต่อ News Intake — บอทส่งข่าว (Ingest)

ไฟล์นี้สร้างจากหน้า **API keys** ของระบบ News Intake ให้ส่งไฟล์นี้ให้ agent/บอทอ่าน แล้วสั่งให้เชื่อมต่อได้เลย

> **เรื่องรอบการส่ง/ความถี่:** คู่มือนี้ไม่กำหนดรอบหรือความถี่ในการส่งข่าว ให้ตั้งตามการตั้งค่าของ agent เอง
> ระบบตัดข่าวซ้ำให้ ส่งซ้ำด้วย `external_id` เดิมได้อย่างปลอดภัย (จะได้ `409` ไม่สร้างข่าวซ้ำ)

## ข้อมูลเชื่อมต่อ

| รายการ | ค่า |
| --- | --- |
| Base URL | `{{BASE_URL}}` |
| ชื่อ key | {{KEY_NAME}} |
| Agent code (ใช้เป็น `agent_id`) | `{{AGENT_CODE}}` |
| Header ยืนยันตัวตน | `X-API-Key: <API key>` |
| API key | `{{API_KEY}}` |

ข้อควรปฏิบัติกับ API key
- เก็บใน secret/ตัวแปรสภาพแวดล้อมของ agent เช่น `NEWS_INTAKE_API_KEY` ห้ามใส่ในโค้ด, git หรือ log
- key นี้ใช้ได้เฉพาะ `POST /v1/ingest`, `POST /v1/ingest/images` และ `POST /v1/ingest/metadata` เท่านั้น เรียก `/v1/admin/...` ไม่ได้
- ถ้า key หลุด ให้แจ้งผู้ดูแลเพิกถอนที่หน้า API keys แล้วออก key ใหม่

## คำสั่งตั้งต้นสำหรับ agent

> คุณเชื่อมต่อกับระบบ News Intake ที่ `{{BASE_URL}}` ในฐานะบอท `{{AGENT_CODE}}`
> ส่งข่าวด้วย `POST /v1/ingest` และเพิ่มรูปให้ข่าวที่ยังเป็น draft ด้วย `POST /v1/ingest/images` และเติมสรุป/แท็กที่ยังว่างด้วย `POST /v1/ingest/metadata`
> ใช้ header `X-API-Key` เสมอ ใส่ `agent_id` เป็น `{{AGENT_CODE}}` และสร้าง `external_id` ที่ไม่ซ้ำสำหรับทุกข่าว
> อ่านรายละเอียดฟิลด์และการจัดการข้อผิดพลาดจากเอกสารนี้ รอบการส่งให้ตั้งตามที่คุณถนัด

## 1) ส่งข่าว — `POST /v1/ingest`

Headers
```
X-API-Key: <API key>
Content-Type: application/json
```
ขนาด body ไม่เกิน 2 MB

| ฟิลด์ | จำเป็น | ชนิด | ข้อกำหนด |
| --- | --- | --- | --- |
| `title` | ใช่ | string | 1–512 ตัวอักษร |
| `body` | ใช่ | string | 1–100,000 ตัวอักษร |
| `summary` | ไม่ | string | ไม่เกิน 2,000 ตัวอักษร |
| `image_urls` | ไม่ | string[] | URL รูปต้นทาง ไม่เกิน 10 รายการ (ค่าเริ่มต้น `[]`) ระบบดาวน์โหลดและเก็บให้เอง |
| `source_name` | ใช่ | string | ชื่อสื่อต้นทาง |
| `source_url` | ใช่ | string | URL ต้นฉบับ (http/https) |
| `published_at` | ใช่ | string | วันเวลา ISO 8601 **ต้องมี offset** เช่น `2026-12-02T10:00:00+07:00` |
| `category` | ใช่ | string | รหัสหมวดที่มีอยู่ในระบบแล้ว (ถ้าไม่มีจะได้ `422`) |
| `tags` | ไม่ | string[] | ไม่เกิน 20 รายการ (ค่าเริ่มต้น `[]`) |
| `language` | ไม่ | string | ค่าเริ่มต้น `th` |
| `agent_id` | ใช่ | string | ต้องเป็น `{{AGENT_CODE}}` (ตรงกับ key) ไม่ตรงจะได้ `403` |
| `external_id` | ใช่ | string | รหัสของข่าวจากฝั่งบอท **ต้องไม่ซ้ำ** ในบอทเดียวกัน (ไม่เกิน 191 ตัวอักษร) |
| `related_game_slug` | ไม่ | string | slug เกมที่มีในระบบแล้ว (เช่น `chicken-market-run`) — ใช้ทำ**ข่าวเกม** ให้เว็บดึงผ่าน `GET /v1/game-news` |

ตัวอย่าง
```bash
curl -X POST "{{BASE_URL}}/v1/ingest" \
  -H "X-API-Key: $NEWS_INTAKE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "ตัวอย่างหัวข้อข่าว",
    "body": "เนื้อหาข่าวฉบับเต็ม...",
    "summary": "สรุปสั้น ๆ",
    "image_urls": ["https://example.com/photo-1.jpg"],
    "source_name": "ชื่อสื่อต้นทาง",
    "source_url": "https://example.com/original-article",
    "published_at": "2026-12-02T10:00:00+07:00",
    "category": "technology",
    "tags": ["ai", "startup"],
    "language": "th",
    "agent_id": "{{AGENT_CODE}}",
    "external_id": "{{AGENT_CODE}}:abc123",
    "related_game_slug": "chicken-market-run"
  }'
```

> **ข่าวเกม / SEO สำหรับเว็บเกม:** ให้ AI สร้าง `title` / `summary` / `body` / `image_urls` เอง แล้วส่ง `related_game_slug` ของเกมที่มีอยู่แล้ว — ไม่ต้องเขียนหน้าเว็บเอง หลังแอดมินอนุมัติ+เผยแพร่ เว็บเกมดึงได้ที่ `GET /v1/game-news?game=<slug>`

ผลสำเร็จ `201`
```json
{
  "raw_item_id": 123,
  "story_id": 45,
  "outcome": "created",
  "match_reason": null,
  "story_status": "draft",
  "images_stored": 1,
  "images_locked": false,
  "images_failed": []
}
```
- `outcome`: `created` = สร้างข่าวใหม่, `merged` = รวมเข้ากับข่าวเดิมที่ซ้ำ (ตรวจจาก URL, เนื้อหา และหัวข้อ)
- ข่าวที่ส่งเข้าจะเป็น `draft` เสมอ ต้องมีคนตรวจและอนุมัติก่อนเผยแพร่
- `images_failed`: รูปที่ดาวน์โหลดไม่สำเร็จ (`[{ "source_url", "reason" }]`) ไม่ทำให้ทั้งคำขอล้มเหลว
- `images_locked: true` = ข่าวที่รวมเข้าไปถูกอนุมัติ/เผยแพร่แล้ว ระบบจึงไม่เพิ่มรูป

## 2) เพิ่มรูปให้ข่าวที่ส่งไปแล้ว — `POST /v1/ingest/images`

ใช้เมื่อส่งข่าวไปแล้วแต่ต้องการเพิ่มรูปทีหลัง **อย่าส่ง `POST /v1/ingest` ซ้ำเพื่อเพิ่มรูป** (จะได้ `409`)

```bash
curl -X POST "{{BASE_URL}}/v1/ingest/images" \
  -H "X-API-Key: $NEWS_INTAKE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "external_id": "{{AGENT_CODE}}:abc123", "image_urls": ["https://example.com/photo-2.jpg"] }'
```

| ฟิลด์ | จำเป็น | ข้อกำหนด |
| --- | --- | --- |
| `external_id` | ใช่ | `external_id` ที่เคยส่งผ่าน `/v1/ingest` |
| `image_urls` | ใช่ | 1–10 URL |

ผลสำเร็จ `200`
```json
{
  "story_id": 45,
  "story_status": "draft",
  "images_added": 1,
  "images_skipped": [{ "source_url": "https://example.com/photo-2.jpg", "reason": "already_attached" }],
  "images_failed": []
}
```
- เพิ่มรูปได้เฉพาะข่าวที่บอทนี้ส่งเอง และข่าวต้องยังเป็น `draft`
- `images_skipped.reason`: `already_attached` (URL นี้ใส่แล้ว) หรือ `duplicate_content` (รูปเดียวกันมีอยู่แล้ว)

## 3) เติมสรุปและแท็กให้ข่าวที่ส่งไปแล้ว — `POST /v1/ingest/metadata`

ใช้เมื่อข่าวที่ส่งไปแล้วยังไม่มี `summary` หรือ `tags` **อย่าส่ง `POST /v1/ingest` ซ้ำเพื่อเติมค่า** (จะได้ `409` และไม่มีอะไรถูกแก้)

```bash
curl -X POST "{{BASE_URL}}/v1/ingest/metadata" \
  -H "X-API-Key: $NEWS_INTAKE_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "external_id": "{{AGENT_CODE}}:abc123", "summary": "สรุปสั้น ๆ", "tags": ["ai", "startup"] }'
```

| ฟิลด์ | จำเป็น | ข้อกำหนด |
| --- | --- | --- |
| `external_id` | ใช่ | `external_id` ที่เคยส่งผ่าน `/v1/ingest` |
| `summary` | ไม่* | 1–2,000 ตัวอักษร |
| `tags` | ไม่* | 1–20 รายการ (แต่ละรายการไม่เกิน 64 ตัวอักษร) |

\* ต้องส่งอย่างน้อยหนึ่งในสองฟิลด์

ผลสำเร็จ `200`
```json
{
  "story_id": 45,
  "story_status": "draft",
  "updated": ["summary"],
  "skipped": [{ "field": "tags", "reason": "already_set" }]
}
```
- เติมเฉพาะช่องที่ยังว่างเท่านั้น ถ้าข่าวมีสรุปหรือแท็กอยู่แล้ว (รวมถึงที่คนแก้ในแอดมิน) จะไม่เขียนทับ และแจ้งใน `skipped` (`already_set`) ถือว่าคำขอสำเร็จ
- เติมได้เฉพาะข่าวที่บอทนี้ส่งเอง และข่าวต้องยังเป็น `draft` (ไม่ใช่แล้วจะได้ `409 not_editable`)
- เรียกซ้ำได้อย่างปลอดภัย

## 4) รหัสผิดพลาดและวิธีรับมือ

ตัวอย่างรูปแบบผิดพลาด: `{ "error": "<code>", "message": "...", "details": ... }`

| สถานะ | ความหมาย | วิธีรับมือ |
| --- | --- | --- |
| `401` | key ไม่ถูกต้องหรือถูกเพิกถอน | หยุดส่ง แจ้งผู้ดูแล ไม่ต้อง retry |
| `403` | role ไม่ถูกต้อง หรือ `agent_id` ไม่ตรงกับ key | แก้ค่าให้ถูก ไม่ต้อง retry |
| `404` | (`/v1/ingest/images`, `/v1/ingest/metadata`) ไม่พบข่าวของ `external_id` นี้ | ตรวจ `external_id` |
| `409` `duplicate_external_id` | `external_id` นี้ส่งไปแล้ว | ถือว่าสำเร็จแล้ว (`details` มี `raw_item_id`, `story_id`) |
| `409` `not_editable` | ข่าวไม่ใช่ `draft` แล้ว | ไม่ต้องเพิ่มรูป |
| `422` | ข้อมูลไม่ผ่านการตรวจ หรือไม่มีหมวดนี้ | ดู `details` แล้วแก้ข้อมูลก่อนส่งใหม่ |
| `5xx` / เครือข่ายล้มเหลว | ปัญหาชั่วคราว | retry ด้วย `external_id` เดิม พร้อมหน่วงเวลาเพิ่มขึ้นเรื่อย ๆ |

## 5) ทดสอบว่าเชื่อมต่อได้

ส่ง body ว่างเพื่อตรวจ key โดยไม่สร้างข่าว
```bash
curl -i -X POST "{{BASE_URL}}/v1/ingest" -H "X-API-Key: $NEWS_INTAKE_API_KEY" -H "Content-Type: application/json" -d '{}'
```
- ได้ `422` = key ใช้ได้ (ข้อมูลไม่ครบตามคาด)
- ได้ `401` = key ไม่ถูกต้อง, ได้ `403` = key ไม่ใช่ชนิดบอท
