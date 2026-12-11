import { test, describe, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { isPublicIp, parseHelperStatus, probeHttp, siteState, type HttpProbe } from "../src/lib/deploy/health.js";

describe("isPublicIp", () => {
  const blocked = [
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254", // metadata ของ cloud
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "255.255.255.255",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "fc00::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "0:0:0:0:0:0:0:1",
    "2001:db8::1",
    "64:ff9b::7f00:1",
    "ff02::1",
    "not-an-ip",
    "",
  ];
  for (const ip of blocked) {
    test(`blocks ${ip || "(empty)"}`, () => assert.equal(isPublicIp(ip), false));
  }
  const allowed = ["8.8.8.8", "1.1.1.1", "104.21.5.9", "172.32.0.1", "100.128.0.1", "2606:4700:4700::1111", "::ffff:8.8.8.8"];
  for (const ip of allowed) {
    test(`allows ${ip}`, () => assert.equal(isPublicIp(ip), true));
  }
});

describe("parseHelperStatus", () => {
  test("parses a deployed static site", () => {
    const r = parseHelperStatus("deployed=yes\nrelease=20261204010203\nvhost=yes\nservice=n/a\n");
    assert.deepEqual(r, { deployed: true, release: "20261204010203", vhost: true, service: "n/a" });
  });
  test("parses a site that was never deployed", () => {
    const r = parseHelperStatus("deployed=no\nrelease=none\nvhost=no\nservice=inactive\n");
    assert.deepEqual(r, { deployed: false, release: null, vhost: false, service: "inactive" });
  });
  test("rejects incomplete or malformed output", () => {
    assert.equal(parseHelperStatus(""), null);
    assert.equal(parseHelperStatus("deployed=yes\nrelease=x\nvhost=yes\nservice=active"), null);
    assert.equal(parseHelperStatus("deployed=maybe\nrelease=none\nvhost=no\nservice=active"), null);
    assert.equal(parseHelperStatus("deployed=yes\nrelease=none\nvhost=no"), null);
    assert.equal(parseHelperStatus("error: unknown command"), null);
  });
});

describe("siteState", () => {
  const probe = (state: HttpProbe["state"]): HttpProbe => ({
    state,
    url: "https://a.example.com/",
    scheme: "https",
    status_code: 200,
    latency_ms: 5,
    error: null,
    https_error: null,
    checked_at: new Date().toISOString(),
  });
  test("no domain wins", () => assert.equal(siteState({ domain: null, currentRelease: "1" }, null), "no_domain"));
  test("never deployed", () => assert.equal(siteState({ domain: "a.example.com", currentRelease: null }, null), "never_deployed"));
  test("uses the probe", () => {
    assert.equal(siteState({ domain: "a.example.com", currentRelease: "1" }, probe("online")), "online");
    assert.equal(siteState({ domain: "a.example.com", currentRelease: "1" }, probe("http_error")), "http_error");
  });
});

describe("probeHttp", () => {
  const servers: http.Server[] = [];
  after(() => {
    for (const s of servers) s.close();
  });

  function serve(status: number): Promise<number> {
    return new Promise((resolve) => {
      const s = http.createServer((_req, res) => {
        res.statusCode = status;
        res.end("x");
      });
      servers.push(s);
      s.listen(0, "127.0.0.1", () => resolve((s.address() as AddressInfo).port));
    });
  }
  /** พอร์ตที่ไม่มีใครฟัง */
  async function closedPort(): Promise<number> {
    const port = await serve(200);
    const s = servers.pop()!;
    await new Promise((r) => s.close(r));
    return port;
  }

  test("online when the site answers 200 (https closed → falls back to http)", async () => {
    const httpPort = await serve(200);
    const r = await probeHttp("localhost", { allowPrivate: true, httpPort, httpsPort: await closedPort(), timeoutMs: 3000 });
    assert.equal(r.state, "online");
    assert.equal(r.scheme, "http");
    assert.equal(r.status_code, 200);
    assert.ok(r.https_error, "records why https failed");
    assert.ok((r.latency_ms ?? -1) >= 0);
  });

  test("redirects count as online and are not followed", async () => {
    const httpPort = await serve(301);
    const r = await probeHttp("localhost", { allowPrivate: true, httpPort, httpsPort: await closedPort(), timeoutMs: 3000 });
    assert.equal(r.state, "online");
    assert.equal(r.status_code, 301);
  });

  test("http_error for 5xx", async () => {
    const httpPort = await serve(502);
    const r = await probeHttp("localhost", { allowPrivate: true, httpPort, httpsPort: await closedPort(), timeoutMs: 3000 });
    assert.equal(r.state, "http_error");
    assert.equal(r.status_code, 502);
  });

  test("unreachable when nothing listens", async () => {
    const r = await probeHttp("localhost", { allowPrivate: true, httpPort: await closedPort(), httpsPort: await closedPort(), timeoutMs: 3000 });
    assert.equal(r.state, "unreachable");
    assert.equal(r.status_code, null);
    assert.ok(r.error);
  });

  test("blocked: never connects to a private address", async () => {
    let hits = 0;
    const httpPort = await new Promise<number>((resolve) => {
      const s = http.createServer((_req, res) => {
        hits++;
        res.end("secret");
      });
      servers.push(s);
      s.listen(0, "127.0.0.1", () => resolve((s.address() as AddressInfo).port));
    });
    const r = await probeHttp("localhost", { httpPort, httpsPort: httpPort, timeoutMs: 3000 });
    assert.equal(r.state, "blocked");
    assert.equal(hits, 0);
  });

  test("dns_error for a name that does not exist", async () => {
    const r = await probeHttp("no-such-host.invalid", { timeoutMs: 5000 });
    assert.equal(r.state, "dns_error");
  });
});
