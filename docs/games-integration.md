# คู่มือดึงเกมจาก News Intake (สำหรับเว็บปลายทาง)

เอกสารนี้สำหรับทีมที่จะนำเกมจากระบบ News Intake ไปเปิดเล่นบนเว็บของตัวเอง

## ภาพรวม

- ระบบเก็บเกมเป็น **zip ของไฟล์ที่ build แล้ว** (มี `index.html` อยู่ที่ root หรือในโฟลเดอร์ `root_prefix`)
- เว็บปลายทาง **ดาวน์โหลดไปโฮสต์เอง** แล้วฝัง/ลิงก์ให้ผู้เล่น ระบบไม่ได้เปิดเกมให้เล่นจาก domain ของเรา
- การเข้าถึงใช้ **consumer API key** (header `X-API-Key`) เห็นเฉพาะเกมที่ **เผยแพร่แล้ว** และอยู่ในหมวดที่ key นั้นได้รับสิทธิ์

## สิ่งที่ต้องได้รับก่อนเริ่ม

| รายการ | ตัวอย่าง | ได้มาจาก |
| --- | --- | --- |
| Base URL | `https://bluedragon-th.xyz` | ทีม News Intake |
| Consumer API key | `nik_...` | ผู้ดูแลสร้างที่หน้า **API keys** แล้วตั้งหมวดให้ key |

> **ห้ามนำ API key ไปใส่ในโค้ดฝั่งเบราว์เซอร์ (JavaScript ที่รันในหน้าเว็บ) หรือ commit ลง git** ให้เก็บเป็น environment variable บนเซิร์ฟเวอร์ของคุณ

## Endpoint

ทุก endpoint ต้องส่ง header `X-API-Key: <key>`

| Method | Path | หน้าที่ |
| --- | --- | --- |
| `GET` | `/v1/games?category=&limit=` | รายการเกมที่เผยแพร่แล้ว (`limit` 1–100, ค่าเริ่มต้น 50) |
| `GET` | `/v1/games/:slug` | ข้อมูลเกมเดียว |
| `GET` | `/v1/games/:slug/bundle` | ดาวน์โหลด zip ของเวอร์ชันที่กำลังเผยแพร่ |

### ตัวอย่างการเรียก

```bash
curl "$NEWS_INTAKE_BASE_URL/v1/games" -H "X-API-Key: $NEWS_INTAKE_API_KEY"

curl -L -o game.zip "$NEWS_INTAKE_BASE_URL/v1/games/chicken-market-run/bundle" \
  -H "X-API-Key: $NEWS_INTAKE_API_KEY"
```

### รูปแบบข้อมูล (ตัวอย่าง `GET /v1/games`)

```json
{
  "items": [
    {
      "id": 3,
      "slug": "chicken-market-run",
      "title": "ไก่ข้ามถนนหน้าตลาด",
      "description": "เกมวิ่งหลบรถ",
      "category": { "code": "games", "name": "เกม" },
      "tags": ["arcade", "phaser"],
      "published_at": "2026-12-04T10:00:00.000Z",
      "updated_at": "2026-12-04T10:05:00.000Z",
      "version": {
        "version": 2,
        "sha256": "9f2c...e41a",
        "bytes": 5740928,
        "file_count": 20,
        "unpacked_bytes": 6914156,
        "root_prefix": "",
        "entry": "index.html",
        "created_at": "2026-12-04T09:58:00.000Z"
      },
      "bundle_url": "https://bluedragon-th.xyz/v1/games/chicken-market-run/bundle"
    }
  ]
}
```

ความหมายของฟิลด์สำคัญ

- `version.sha256`: แฮชของ zip เวอร์ชันนี้ ใช้เทียบว่ามีเวอร์ชันใหม่หรือไม่ และใช้ตรวจความถูกต้องของไฟล์ที่ดาวน์โหลด
- `version.root_prefix`: ถ้าว่าง `index.html` อยู่ที่ root ของ zip ถ้าไม่ว่าง (เช่น `dist/`) ให้ใช้โฟลเดอร์นั้นเป็นราก
- `bundle_url`: ใช้ดาวน์โหลด zip (ต้องแนบ `X-API-Key` เหมือนเดิม)

### การดาวน์โหลด zip

- ตอบ `200` พร้อม `Content-Type: application/zip`
- มี header `x-content-sha256` เท่ากับ `version.sha256`
- รองรับ `ETag` (ค่าเป็น `"<sha256>"`) ส่ง `If-None-Match` มาด้วยจะได้ `304` ถ้าเวอร์ชันไม่เปลี่ยน

## ขั้นตอนฝั่งเว็บปลายทาง

1. **ตั้งค่า** เก็บ `NEWS_INTAKE_BASE_URL` และ `NEWS_INTAKE_API_KEY` เป็น environment variable
2. **ตั้ง sync job** (cron หรือ worker) ให้ทำงานทุก 5–15 นาที
   - เรียก `GET /v1/games`
   - สำหรับแต่ละเกม เทียบ `version.sha256` กับค่าที่ติดตั้งไว้ (อ่านจากไฟล์ `.sha256` ในโฟลเดอร์เกม)
   - ถ้าเหมือน ข้าม
   - ถ้าต่างหรือยังไม่มี ดาวน์โหลด `bundle_url` ตรวจ SHA-256 แล้วแตกไฟล์ไปที่ `public/games/<slug>/`
3. **แสดงเกม** ใส่ iframe หรือลิงก์ไปหน้าเล่นของคุณ เช่น `<iframe src="/games/chicken-market-run/index.html" allow="fullscreen" loading="lazy"></iframe>`
   - เกมใช้ path แบบ relative จึงวางใต้ path ไหนก็ได้
   - เกมปรับขนาดตามกรอบ (`Scale.FIT`) ให้กำหนดความกว้างและอัตราส่วนของ iframe เอง เช่น 16:9
   - เกมรองรับ `?mode=arcade` สำหรับหน้าจอแนวนอน 1024×768 เช่น `index.html?mode=arcade`

### ตัวอย่าง sync script (Node 20+)

ติดตั้ง dependency ก่อน: `npm i adm-zip` (ใช้เวอร์ชันล่าสุด)

```js
// scripts/sync-games.mjs
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile, rm, rename } from "node:fs/promises";
import { join } from "node:path";
import AdmZip from "adm-zip";

const BASE = process.env.NEWS_INTAKE_BASE_URL;
const KEY = process.env.NEWS_INTAKE_API_KEY;
if (!BASE || !KEY) throw new Error("ต้องตั้ง NEWS_INTAKE_BASE_URL และ NEWS_INTAKE_API_KEY");

const headers = { "X-API-Key": KEY };
const OUT = join("public", "games");

async function getJson(path) {
  const res = await fetch(`${BASE}${path}`, { headers });
  if (!res.ok) throw new Error(`GET ${path} -> ${res.status}`);
  return res.json();
}

const { items } = await getJson("/v1/games");
const wanted = new Set(items.map((g) => g.slug));

for (const g of items) {
  const dir = join(OUT, g.slug);
  const installed = await readFile(join(dir, ".sha256"), "utf8").catch(() => null);
  if (installed === g.version.sha256) continue;

  const res = await fetch(g.bundle_url, { headers, redirect: "follow" });
  if (!res.ok) throw new Error(`${g.slug}: bundle -> ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());

  const sha = createHash("sha256").update(buf).digest("hex");
  if (sha !== g.version.sha256) throw new Error(`${g.slug}: sha256 ไม่ตรง ไม่ติดตั้ง`);

  // แตกไฟล์ลงโฟลเดอร์ชั่วคราวก่อน แล้วค่อยสลับ เพื่อไม่ให้เกมเสียระหว่างอัปเดต
  const tmp = `${dir}.tmp`;
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  new AdmZip(buf).extractAllTo(tmp, true);

  await rm(dir, { recursive: true, force: true });
  await rename(join(tmp, g.version.root_prefix), dir);
  await rm(tmp, { recursive: true, force: true });
  await writeFile(join(dir, ".sha256"), g.version.sha256);
  console.log(`ติดตั้ง ${g.slug} v${g.version.version}`);
}

// เกมที่ถูกยกเลิกการเผยแพร่หรือลบแล้ว ให้ลบออกจากเว็บด้วย
const local = await readdir(OUT).catch(() => []);
for (const name of local) {
  if (!wanted.has(name)) {
    await rm(join(OUT, name), { recursive: true, force: true });
    console.log(`ลบ ${name} (ไม่ได้เผยแพร่แล้ว)`);
  }
}
```

รันตามรอบ เช่น `*/10 * * * * cd /srv/web && NEWS_INTAKE_BASE_URL=... NEWS_INTAKE_API_KEY=... node scripts/sync-games.mjs`

> ถ้า `root_prefix` ไม่ว่าง ให้ตรวจก่อนสลับว่ามี `index.html` อยู่ในโฟลเดอร์นั้นจริง

## การจัดการข้อผิดพลาด

| สถานะ | ความหมาย | วิธีรับมือ |
| --- | --- | --- |
| `200` / `304` | สำเร็จ | ทำต่อได้ |
| `400` | พารามิเตอร์ไม่ถูกต้อง | แก้ค่าที่ส่ง |
| `401` | key ไม่ถูกต้องหรือถูกเพิกถอน | หยุดและแจ้งผู้ดูแลระบบ ไม่ต้อง retry |
| `403` | ขอ `category` ที่ key นี้อ่านไม่ได้ | ขอสิทธิ์หมวดจากผู้ดูแลระบบ |
| `404` | ไม่พบเกม ยังไม่เผยแพร่ หรือหมวดอ่านไม่ได้ | ถ้าเคยติดตั้งไว้ให้ลบออกจากเว็บ |
| `5xx` / เครือข่ายล้มเหลว | ปัญหาชั่วคราว | retry แบบหน่วงเวลาเพิ่มขึ้น แล้วคงเกมเดิมไว้ |
| sha256 ไม่ตรง | ไฟล์เสียหรือไม่ครบ | ไม่ติดตั้ง ลองใหม่ในรอบถัดไป |

รูปแบบข้อผิดพลาดจาก API: `{ "error": "<code>", "message": "..." }`

## ความปลอดภัย

- เก็บ API key บนเซิร์ฟเวอร์เท่านั้น ห้ามส่งไปเบราว์เซอร์ และห้ามใส่ในไฟล์ที่ commit
- ถ้า key หลุด แจ้งผู้ดูแลระบบให้เพิกถอนและออก key ใหม่ทันที
- เกมเป็นโค้ด JavaScript ของทีมพัฒนาเกม ควรเสิร์ฟจาก domain หรือ subdomain แยกจากเว็บหลัก หรือฝังใน iframe ที่มี `sandbox` ตามความเหมาะสม
- ไฟล์ `.sha256` ในโฟลเดอร์เกมเป็นไฟล์สาธารณะ ไม่มีข้อมูลลับ

## ข่าวเกม / SEO (ไม่ต้องเขียนเองบนเว็บ)

ถ้าต้องการหัวข้อ รูป และเนื้อหาประกอบเกม ให้บอท/AI ส่งเข้า News Intake ผ่าน `POST /v1/ingest` พร้อม `related_game_slug` แล้วแอดมินอนุมัติ+เผยแพร่ เว็บเกมดึงแยกด้วย:

```bash
curl "$NEWS_INTAKE_BASE_URL/v1/game-news?game=chicken-market-run" \
  -H "X-API-Key: $NEWS_INTAKE_API_KEY"
```

แต่ละรายการมี `title`, `summary`, `body`, `images[]`, และ `related_game` (`slug`, `title`, `bundle_url`) — ใช้โชว์การ์ด/SEO ได้โดยไม่ยัดรวมกับ `/v1/games`

## Checklist ก่อนขึ้นจริง

- [ ] ได้ `NEWS_INTAKE_BASE_URL` และ consumer key แล้ว
- [ ] `GET /v1/games` ตอบ `200` และเห็นเกมที่คาดไว้
- [ ] ดาวน์โหลด zip แล้ว sha256 ตรงกับ `version.sha256`
- [ ] เปิด `index.html` ของเกมในเบราว์เซอร์ได้ และโหลดรูป/เสียงได้ครบ
- [ ] sync job รันซ้ำแล้วไม่ดาวน์โหลดซ้ำเมื่อเวอร์ชันไม่เปลี่ยน (ตอบ `304` หรือข้าม)
- [ ] (ถ้าใช้ข่าวเกม) `GET /v1/game-news?game=<slug>` ตอบข่าวที่ผูกเกม
