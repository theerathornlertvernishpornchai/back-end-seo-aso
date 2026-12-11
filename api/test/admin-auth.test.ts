import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clearLoginFailures,
  clearSessionCookie,
  DUMMY_PASSWORD_HASH,
  hasAdminRole,
  hashPassword,
  isLoginLocked,
  readCookie,
  recordLoginFailure,
  sessionCookie,
  validatePasswordPolicy,
  verifyPassword,
} from "../src/lib/adminAuth.js";

test("hashPassword / verifyPassword: ตรงกับรหัสเดิม และไม่ตรงกับรหัสอื่น", async () => {
  const hash = await hashPassword("correct horse battery");
  assert.ok(hash.startsWith("scrypt$"));
  assert.equal(await verifyPassword("correct horse battery", hash), true);
  assert.equal(await verifyPassword("correct horse batterY", hash), false);
});

test("hashPassword: salt ต่างกันทุกครั้ง (hash ของรหัสเดียวกันไม่ซ้ำ)", async () => {
  const a = await hashPassword("same-password-123");
  const b = await hashPassword("same-password-123");
  assert.notEqual(a, b);
});

test("verifyPassword: hash ว่าง/รูปแบบผิด คืน false โดยไม่โยน error", async () => {
  assert.equal(await verifyPassword("anything-long-enough", null), false);
  assert.equal(await verifyPassword("anything-long-enough", undefined), false);
  assert.equal(await verifyPassword("anything-long-enough", "bcrypt$xyz"), false);
  assert.equal(await verifyPassword("anything-long-enough", "scrypt$abc$8$1$AA==$AA=="), false);
});

test("DUMMY_PASSWORD_HASH ใช้เทียบเวลาได้และไม่ตรงกับรหัสใด", async () => {
  assert.equal(await verifyPassword("any-password-here", DUMMY_PASSWORD_HASH), false);
});

test("validatePasswordPolicy: ขั้นต่ำ 12 และสูงสุด 200 ตัวอักษร", () => {
  assert.notEqual(validatePasswordPolicy("short"), null);
  assert.equal(validatePasswordPolicy("twelve-chars"), null);
  assert.notEqual(validatePasswordPolicy("x".repeat(201)), null);
});

test("hasAdminRole: เรียงสิทธิ์ owner > admin > editor > viewer", () => {
  assert.equal(hasAdminRole("owner", "viewer"), true);
  assert.equal(hasAdminRole("owner", "owner"), true);
  assert.equal(hasAdminRole("admin", "owner"), false);
  assert.equal(hasAdminRole("editor", "admin"), false);
  assert.equal(hasAdminRole("editor", "editor"), true);
  assert.equal(hasAdminRole("viewer", "editor"), false);
  assert.equal(hasAdminRole(null, "viewer"), false);
  assert.equal(hasAdminRole(undefined, "viewer"), false);
});

test("readCookie: อ่าน cookie ที่ต้องการจาก header หลายค่า", () => {
  assert.equal(readCookie("a=1; admin_session=tok123; b=2", "admin_session"), "tok123");
  assert.equal(readCookie("admin_session_x=1", "admin_session"), null);
  assert.equal(readCookie(undefined, "admin_session"), null);
  assert.equal(readCookie("admin_session=", "admin_session"), null);
});

test("sessionCookie: HttpOnly, SameSite=Strict และ Secure เฉพาะ production", () => {
  const dev = sessionCookie("t", false);
  assert.match(dev, /HttpOnly/);
  assert.match(dev, /SameSite=Strict/);
  assert.doesNotMatch(dev, /Secure/);
  assert.match(sessionCookie("t", true), /Secure/);
  assert.match(clearSessionCookie(false), /Max-Age=0/);
});

test("login lock: ผิดครบ 5 ครั้งแล้วล็อก และปลดได้เมื่อล้างค่า", () => {
  const key = "lock-test@example.com|127.0.0.1";
  clearLoginFailures(key);
  for (let i = 0; i < 4; i++) recordLoginFailure(key);
  assert.equal(isLoginLocked(key), false);
  recordLoginFailure(key);
  assert.equal(isLoginLocked(key), true);
  clearLoginFailures(key);
  assert.equal(isLoginLocked(key), false);
});

test("login lock: หมดหน้าต่างเวลา 15 นาทีแล้วนับใหม่", () => {
  const key = "window-test@example.com|127.0.0.1";
  clearLoginFailures(key);
  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) recordLoginFailure(key, t0);
  assert.equal(isLoginLocked(key, t0 + 1000), true);
  assert.equal(isLoginLocked(key, t0 + 16 * 60 * 1000), false);
});
