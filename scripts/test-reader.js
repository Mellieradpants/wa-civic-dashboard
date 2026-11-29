import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import search from "../api/wa-bill-search.js";
import detail from "../api/wa-bill-detail.js";
import documents from "../api/wa-bill-documents.js";
import billText from "../api/wa-bill-text.js";
import selection from "../api/wa-bill-selection.js";
import plainMeaning from "../api/plain-meaning.js";

const root = new URL("../", import.meta.url);
const fixtureDir = new URL("data/wa/reader-fixtures/", root);
const readJson = async path => JSON.parse(await readFile(path, "utf8"));
const manifest = await readJson(new URL("responses.json", fixtureDir));
const cases = await readJson(process.env.READER_CASES_FILE || new URL("cases.json", fixtureDir));
assert(cases.length, "No document versions requested");
const handlers = {
  "/api/wa-bill-search": search, "/api/wa-bill-detail": detail,
  "/api/wa-bill-documents": documents, "/api/wa-bill-text": billText,
  "/api/wa-bill-selection": selection, "/api/plain-meaning": plainMeaning,
};
function key(input) {
  const url = new URL(input);
  url.searchParams.sort();
  return url.href;
}
const replay = new Map();
for (const {url, file, sha256, status, contentType} of Object.values(manifest)) {
  const bytes = await readFile(new URL(file, fixtureDir));
  assert.equal(createHash("sha256").update(bytes).digest("hex"), sha256, file);
  replay.set(key(url), {bytes, status, contentType});
}
const missing = new Set();
globalThis.fetch = async input => {
  const url = key(input);
  const saved = replay.get(url);
  if (!saved) {
    missing.add(url);
    throw new Error("Missing official response fixture: " + url);
  }
  return new Response(saved.bytes, {
    status: saved.status, headers: {"content-type": saved.contentType},
  });
};

const runChecks = checks => Object.entries(checks).map(([name, passed]) => ({name, passed: Boolean(passed)}));
function sharedChecks(entry, observed) {
  return runChecks({
    "selected designation": observed.selected === entry.designation,
    "displayed designation": observed.heading.split(" — ")[0] === entry.designation,
    "analyzed document": observed.analyzed === entry.source,
    "official source link": observed.link === entry.source,
    "rendered explanation": observed.summary && !/^(?:No (?:bill|actionable)|Plain meaning unavailable)/.test(observed.summary),
    "official retrieval replay": missing.size === 0,
  });
}
const conduct = /unlawful.*intimidat\w* by threat of force or violence.*employee.*contractor.*student.*official.*volunteer.*peaceful discharge/i;
const penalty = /violating this section.*gross misdemeanor.*(?:not more than|up to) \$500(?![\d.,]\d|\d).*imprisoned in jail (?:not more than|up to) six months.*or both/i;
function reviewedChecks(entry, {summary}) {
  if (entry.review === "representation-cap") return runChecks({
    "version-specific at-large seats": new RegExp("\\b" + entry.atLargeSeats + " members (?:shall|must) be veterans at large\\b", "i").test(summary),
    "one-representative maximum": /No organization (?:shall|may) have more than one official representative|(?:an|each) organization (?:cannot have more than one|may have (?:at most|no more than) one) official representative/i.test(summary),
  });
  if (entry.review === "school-safety") {
    const paragraphs = summary.replace(/\s*\n\s*\n\s*/g, "\n\n").split("\n\n");
    return runChecks({
      "section 2 signage duty": /signage (?:must|shall) be (?:posted|prominently displayed)/i.test(summary),
      "section 3 conditional exclusion": paragraphs.some(p => /student may be excluded.*up to (?:twelve|12) months/i.test(p) && /if a public school student interferes.*during extracurricular athletic activities/i.test(p)),
      "section 4 prohibited conduct": paragraphs.some(p => conduct.test(p)),
      "section 4 penalty linked to conduct": paragraphs.some(p => conduct.test(p) && penalty.test(p)),
    });
  }
  assert.equal(entry.review, undefined, "Unknown semantic review");
  return [];
}
const mutations = {
  "representation-cap": [
    ["mismatched version", "analyzed document", o => ({
      ...o, analyzed: o.analyzed === manifest.hb1541.url ? manifest["2eshb1541"].url : manifest.hb1541.url,
    })],
    ["reversed prohibition", "one-representative maximum", o => ({...o, summary: o.summary.replace(/No organization (?:shall|may) have more than one official representative/i, "No organization must have more than one official representative")})],
  ],
  "school-safety": [
    ["omitted conduct", "section 4 prohibited conduct", o => ({...o, summary: o.summary.replace(/It is unlawful[^.!?]*intimidate[^.!?]*[.!?]/i, "")})],
    ["altered fine", "section 4 penalty linked to conduct", o => ({...o, summary: o.summary.replace(/\$500/g, "$600")})],
    ["altered jail term", "section 4 penalty linked to conduct", o => ({...o, summary: o.summary.replace(/six months/g, "eight months")})],
  ],
};
const git = (...args) => execFileSync("git", args, {encoding: "utf8"}).trim();
const report = {
  commit: git("rev-parse", "HEAD"), workingTreeModified: Boolean(git("status", "--porcelain")),
  route: "/legislation.html (legacy)",
  attempts: cases.map(entry => ({
    ...entry, automated: "unscored", semantic: entry.review ? "unscored" : "unreviewed",
  })),
};
const profile = await mkdtemp(join(tmpdir(), "wa-reader-"));
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_EXECUTABLE_PATH, headless: true,
  });
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== "http://dashboard.test") return route.abort();
    const handler = handlers[url.pathname];
    try {
      if (handler) {
        let status = 200;
        let result;
        await handler({
          method: request.method(), query: Object.fromEntries(url.searchParams),
          body: request.postDataJSON(), headers: request.headers(),
        }, {
          setHeader() {}, status(code) { status = code; return this; },
          json(value) { result = value; },
        });
        return route.fulfill({status, json: result});
      }
      if (url.pathname !== "/legislation.html" && !url.pathname.startsWith("/lib/wa-adapter/")) {
        return route.fulfill({status: 404});
      }
      return route.fulfill({
        status: 200, body: await readFile(new URL("." + url.pathname, root)),
        contentType: url.pathname.endsWith(".html") ? "text/html" : "text/javascript",
      });
    } catch (error) {
      return route.fulfill({status: 500, json: {message: error.message}});
    }
  });
  for (const attempt of report.attempts) {
    const entry = attempt;
    missing.clear();
    const page = await context.newPage();
    try {
      await page.goto("http://dashboard.test/legislation.html", {waitUntil: "domcontentloaded"});
      await page.locator("#bill-search").fill(entry.designation.match(/\d+$/)[0]);
      await page.locator("#bill-search").press("Enter");
      const [response] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === "/api/wa-bill-text", {timeout: 12000}),
        page.locator(".search-result-title").filter({hasText: new RegExp("^" + entry.designation + " —")}).click({timeout: 12000}),
      ]);
      assert(response.ok(), JSON.stringify(await response.json()));
      await page.waitForFunction(() => {
        const status = document.querySelector("#search-status").textContent;
        const summary = document.querySelector("#bill-doc-plain-summary").textContent;
        const docs = document.querySelector("#bill-document-links a");
        return /^Loaded/.test(status) && docs && summary && !summary.startsWith("Extracting");
      }, null, {timeout: 10000});
      const payload = await response.json();
      const observed = await page.evaluate(() => ({
        selected: document.querySelector("#bill-search").value,
        heading: document.querySelector("#bill-number").textContent.trim(),
        link: (document.querySelector("#bill-analyzed-source") || document.querySelector("#bill-document-links a[href$='.htm']"))?.href,
        summary: document.querySelector("#bill-doc-plain-summary").textContent,
      }));
      observed.analyzed = payload.sourceDocument?.url;
      attempt.observed = observed;
      attempt.sharedChecks = sharedChecks(entry, observed);
      attempt.reviewedChecks = reviewedChecks(entry, observed);
      attempt.automated = attempt.sharedChecks.every(c => c.passed) ? "pass" : "fail";
      if (entry.review) attempt.semantic = attempt.reviewedChecks.every(c => c.passed) ? "pass" : "fail";
      if (attempt.automated === "pass" && attempt.semantic === "pass") {
        attempt.mutations = (mutations[entry.review] || []).map(([name, check, change]) => {
          const altered = change(observed);
          const result = [...sharedChecks(entry, altered), ...reviewedChecks(entry, altered)];
          return {name, assertion: check, detected: result.some(c => c.name === check && !c.passed)};
        });
      }
    } catch (error) {
      attempt.error = error.message;
    } finally {
      attempt.missingFixtures = [...missing];
      await page.close();
    }
  }
} catch (error) {
  report.error = error.message;
} finally {
  await context?.close();
  await rm(profile, {recursive: true, force: true});
}
const json = JSON.stringify(report, null, 2) + "\n";
if (process.env.READER_RESULTS_PATH) await writeFile(process.env.READER_RESULTS_PATH, json);
console.log(json);
if (report.error || report.attempts.length !== cases.length || report.attempts.some(a =>
  a.automated !== "pass" || !["pass", "unreviewed"].includes(a.semantic) ||
  a.mutations?.some(m => !m.detected)
)) process.exitCode = 1;
