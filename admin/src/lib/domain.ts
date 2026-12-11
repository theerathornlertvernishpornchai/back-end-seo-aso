/**
 * แปลงโดเมน (รวมภาษาไทย/IDN) เป็น ASCII (Punycode) ด้วย URL API ของเบราว์เซอร์
 * คืน null ถ้ารูปแบบไม่ถูกต้อง หรือไม่มีอย่างน้อยสอง label
 */
export function toAsciiDomain(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.$/, "");
  if (trimmed.length === 0) return null;
  if (/[\s/\\?#@:[\]]/.test(trimmed)) return null;
  try {
    const host = new URL(`http://${trimmed}`).hostname;
    if (!host.includes(".")) return null;
    // หลังแปลงแล้วต้องเป็น label ASCII ที่ถูกต้อง
    if (!/^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(host)) return null;
    if (host.length > 253) return null;
    return host;
  } catch {
    return null;
  }
}
