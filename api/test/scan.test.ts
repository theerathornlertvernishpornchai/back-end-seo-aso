import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { domainToASCII } from "node:url";
import { findDomainConflicts, isSiteFile, parseNginxServerNames, patternMatches } from "../src/lib/deploy/scan.js";

describe("parseNginxServerNames", () => {
  test("reads every name from grep -H output with file paths", () => {
    const out = [
      "/etc/nginx/sites-enabled/allpaygo.co:server_name allpaygo.co www.allpaygo.co;",
      "/etc/nginx/sites-enabled/bluedragon-th.xyz:server_name bluedragon-th.xyz;",
    ].join("\n");
    assert.deepEqual(parseNginxServerNames(out), [
      { pattern: "allpaygo.co", file: "/etc/nginx/sites-enabled/allpaygo.co" },
      { pattern: "www.allpaygo.co", file: "/etc/nginx/sites-enabled/allpaygo.co" },
      { pattern: "bluedragon-th.xyz", file: "/etc/nginx/sites-enabled/bluedragon-th.xyz" },
    ]);
  });

  test("skips catch-all, regex and variable names, and lowercases the rest", () => {
    const out = "/etc/nginx/conf.d/a.conf:server_name _ ~^api\\. $host Example.COM;";
    assert.deepEqual(parseNginxServerNames(out), [{ pattern: "example.com", file: "/etc/nginx/conf.d/a.conf" }]);
  });

  test("ignores commented lines and empty output", () => {
    const out = "/etc/nginx/conf.d/a.conf:    # server_name old.example.com;\n";
    assert.deepEqual(parseNginxServerNames(out), []);
    assert.deepEqual(parseNginxServerNames(""), []);
  });

  test("keeps wildcard names as written", () => {
    const out = "/etc/nginx/conf.d/w.conf:server_name *.example.com;";
    assert.deepEqual(parseNginxServerNames(out), [{ pattern: "*.example.com", file: "/etc/nginx/conf.d/w.conf" }]);
  });
});

describe("patternMatches", () => {
  test("exact names match only themselves", () => {
    assert.equal(patternMatches("shop.example.com", "shop.example.com"), true);
    assert.equal(patternMatches("shop.example.com", "example.com"), false);
    assert.equal(patternMatches("shop.example.com", "x.shop.example.com"), false);
  });

  test("wildcards cover subdomains but not the bare domain", () => {
    assert.equal(patternMatches("*.example.com", "a.example.com"), true);
    assert.equal(patternMatches("*.example.com", "a.b.example.com"), true);
    assert.equal(patternMatches("*.example.com", "example.com"), false);
    assert.equal(patternMatches("*.example.com", "evilexample.com"), false);
  });

  test("matches Thai Unicode against Punycode (and the reverse)", () => {
    const thai = "แม่น้ำหนึ่ง.com";
    const ascii = domainToASCII(thai);
    assert.equal(patternMatches(thai, ascii), true);
    assert.equal(patternMatches(ascii, thai), true);
    assert.equal(patternMatches(`*.${thai}`, `www.${thai}`), true);
  });
});

describe("findDomainConflicts", () => {
  const entries = [
    { pattern: "bluedragon-th.xyz", file: "/etc/nginx/sites-enabled/bluedragon-th.xyz" },
    { pattern: "test.example.com", file: "/etc/nginx/conf.d/site-demo.conf" },
    { pattern: "*.shared.test", file: "/etc/nginx/sites-enabled/wild" },
  ];

  test("reports any nginx entry that already serves the domain", () => {
    const hits = findDomainConflicts(entries, "bluedragon-th.xyz", null);
    assert.equal(hits.length, 1);
    assert.equal(hits[0]!.file, "/etc/nginx/sites-enabled/bluedragon-th.xyz");
  });

  test("a wildcard on the server blocks subdomains", () => {
    assert.equal(findDomainConflicts(entries, "app.shared.test", null).length, 1);
  });

  test("no clash when the domain is free", () => {
    assert.deepEqual(findDomainConflicts(entries, "new.example.org", null), []);
  });

  test("ignores the vhost of the site being replaced on the same server", () => {
    assert.deepEqual(findDomainConflicts(entries, "test.example.com", { name: "demo" }), []);
    assert.equal(findDomainConflicts(entries, "test.example.com", { name: "other" }).length, 1);
  });

  test("isSiteFile matches only the site's own conf file", () => {
    assert.equal(isSiteFile("/etc/nginx/conf.d/site-demo.conf", "demo"), true);
    assert.equal(isSiteFile("/etc/nginx/conf.d/site-demo2.conf", "demo"), false);
  });
});