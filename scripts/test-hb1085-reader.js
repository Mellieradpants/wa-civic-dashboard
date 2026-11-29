import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import billText from "../api/wa-bill-text.js";
import search from "../api/wa-bill-search.js";
import detail from "../api/wa-bill-detail.js";
import documents from "../api/wa-bill-documents.js";

const root = new URL("../", import.meta.url);
const fixtures = new URL("data/wa/hb1085-reader/", root);
const manifest = JSON.parse(await readFile(new URL("responses.json", fixtures), "utf8"));
const saved = new Map();
function key(url) {
  const parsed = new URL(url);
  parsed.searchParams.sort();
  return parsed.href;
}
for (const record of manifest) {
  const body = await readFile(new URL(record.file, fixtures));
  assert.equal(createHash("sha256").update(body).digest("hex"), record.sha256, record.file);
  saved.set(key(record.url), { body, status: record.status, headers: { "content-type": record.contentType } });
}
const officialUrl = manifest.find(entry => entry.file === "hb1085.html").url;
const missed = new Set();
globalThis.fetch = async url => {
  const response = saved.get(key(url));
  if (!response) {
    missed.add(String(url));
    throw new Error("Missing official response fixture: " + url);
  }
  return new Response(response.body, response);
};

const origin = "http://dashboard.test";
const handlers = new Map([
  ["/api/wa-bill-text", billText],
  ["/api/wa-bill-search", search],
  ["/api/wa-bill-detail", detail],
  ["/api/wa-bill-documents", documents],
]);
async function requestApi(handler, url) {
  let status = 200, json;
  await handler({ method: "GET", query: Object.fromEntries(url.searchParams), headers: {} }, {
    setHeader() {}, status(code) { status = code; return this; }, json(value) { json = value; },
  });
  return { status, json };
}

// Reviewed against introduced HB 1085 §4(1) and (2). Allow independent
// paragraphs and verify the link using the section panel and its trigger words.
const conduct = /\bunlawful\b.*intimidat\w* by threat of force or violence.*employee or contractor.*student.*official or volunteer.*peaceful discharge or conduct.*duties or studies/is;
const sanction = /violating this section.*gross misdemeanor.*(?:not more than|up to) \$500\b(?![.,]\d).*imprisoned in jail (?:not more than|up to) six months.*or both/is;
const profile = await mkdtemp(join(tmpdir(), "hb1085-reader-"));
console.log("Tested commit", execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim());
let context;
try {
  context = await chromium.launchPersistentContext(profile, {
    headless: true, executablePath: process.env.CHROMIUM_EXECUTABLE_PATH,
  });
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    const fixture = saved.get(key(url));
    if (url.href === officialUrl) return route.fulfill(fixture);
    if (url.origin !== origin) return route.abort();
    const handler = handlers.get(url.pathname);
    if (handler) return route.fulfill(await requestApi(handler, url));
    if (url.pathname === "/legislation.html" || url.pathname.startsWith("/lib/wa-adapter/")) {
      return route.fulfill({
        body: await readFile(new URL("." + url.pathname, root)),
        contentType: url.pathname.endsWith(".js") ? "text/javascript" : "text/html",
      });
    }
    return route.fulfill({ status: 404 });
  });
  const page = await context.newPage();
  await page.goto(origin + "/legislation.html", { waitUntil: "domcontentloaded" });
  await page.locator("#bill-search").fill("1085");
  await page.locator("#bill-search").press("Enter");
  const [readerResponse] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === "/api/wa-bill-text"),
    page.locator(".search-result-title").filter({ hasText: /^HB 1085 —/ }).click(),
  ]);
  const fullUrl = new URL(readerResponse.url());
  assert.equal(fullUrl.searchParams.get("view"), "reader");
  assert.equal(readerResponse.status(), 200);
  const reader = await readerResponse.json();

  await page.waitForFunction(() =>
    document.querySelector("#bill-doc-plain-summary").textContent !== "Extracting plain meaning…" &&
    Boolean(document.querySelector("#bill-doc-plain-summary").textContent));
  const summary = await page.locator("#bill-doc-plain-summary").innerText();
  const section = page.locator('[data-section-id="section_4"]');
  await section.click();
  const panel = await page.locator("#section-panel-interpretation").innerText();
  const rawSection = await page.locator("#section-panel-text").innerText();

  // Full API probe for the same request, separate from browser scoring.
  fullUrl.searchParams.delete("view");
  const full = await requestApi(billText, fullUrl);
  assert.equal(full.status, 200);
  const document = full.json.analysis.documents.find(d => d.input.id === "current");
  const heading = document.structure.nodes.find(node => node.sectionNumber === "4" && node.kind === "section");
  const provisions = document.provisions.filter(p => p.sectionNumber === "4");
  const penalty = provisions.find(p => /A person violating this section/i.test(p.text));
  const reference = full.json.analysis.meaning.references.find(ref =>
    ref.provisionId === penalty?.id && ref.passage === "this section");
  console.log("Architecture", JSON.stringify({
    heading: { id: heading?.id, locator: heading?.locator },
    provisions: provisions.map(({ id, locator, force, limits }) => ({ id, locator, force, limits })),
    reference,
    referenceReachesReader: reader.analysis.meaning.references?.some(ref => ref.id === reference?.id) ?? false,
  }));

  assert.match(summary, conduct, "Reader summary shows the reviewed §4 prohibited conduct");
  assert.match(await page.locator("#section-panel-title").innerText(), /Section 4\b/);
  assert.match(panel, conduct, "Section 4 interpretation preserves the conduct");
  assert.match(panel, sanction, "Section 4 interpretation connects violation of this section to the reviewed penalty");
  assert.match(rawSection, conduct);
  assert.match(rawSection, sanction);
  assert.equal(reader.sourceDocument.url, officialUrl);

  const sourceLink = page.locator("#bill-document-links a").filter({ hasText: /^Open HTM(?:L)?$/i });
  assert.equal(await sourceLink.getAttribute("href"), officialUrl);
  const [sourceTab] = await Promise.all([page.waitForEvent("popup"), sourceLink.click()]);
  await sourceTab.waitForLoadState("domcontentloaded");
  assert.equal(sourceTab.url(), officialUrl);
  const source = await sourceTab.locator("body").innerText();
  assert.match(source, /Sec\.\s*4\.[\s\S]*intimidate by threat of force or violence[\s\S]*\bviolating this section\b[\s\S]*\$500[\s\S]*six months/i);
  assert.deepEqual([...missed], []);
  console.log("Reader acceptance PASS: section scope, alternatives and supporting official document");
  assert.equal(reference?.status, "located");
  assert.equal(reference.target, "Sec. 4");
  assert.equal(reference.scope, "internal");
  assert.deepEqual(reference.targetLocations, [heading.locator]);
  console.log("Architecture probe PASS: the penalty's section reference resolves to the heading");
} finally {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
}
