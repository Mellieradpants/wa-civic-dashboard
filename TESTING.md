# Washington parser acceptance

Run `npm ci` and `npm test`. The suite replays the HTTP responses listed in `data/wa/parser-fixtures/manifest.json`. The HTML files are saved Washington Legislature responses. Tests make no live requests.

- **HB 1111 and 2024 session law chapter 118, section 4.** Check the proposed change from 20 years of total confinement to reaching age 24, the linked eligibility finding, the continuing permission to petition, and preservation of the bill's expiration.
- **HB 2108 and RCW 13.40.200.** Check the court's power to impose sanctions, the exact source block, the external enabling reference, the distinction from an amendment target, and the restored bias-limiting duty.
- **Scope and confidence.** Test missing version and cited context, duty effects linked to their cause, retained authority chains, individual-lens equivalence, determinism, source locations, provenance conflicts and supported formats.

The previous per-bill C1/C4/C5/C6/L1 score files are historical results. The new suite asserts provision-level behavior, including legal force, supporting context and exact source locations. Its checks do not measure corpus-wide accuracy.

The migration tests also verify that literal Selection leaves prior and cited
context available to Meaning, that malformed Washington source stops before
indexing and linked lookup, and that verification reports a failed lookup
separately from an unchecked reference.

## Source-anchored reader acceptance for HB 1085 §4

Run npm ci, npx playwright-core install chromium, then
node scripts/test-hb1085-reader.js. The probe replays the same checked official
response bodies as the legacy HB 1085 case. The browser searches for and
selects introduced HB 1085 via legislation.html, checks view=reader, opens
Section 4, and follows the official HTML link. The reviewed expectation is
that §4 prohibits intimidation by threat of force or violence against the
specified people while peacefully performing their duties or studies, and
that violating §4 can lead to a gross-misdemeanor penalty of up to $500,
six months in jail, or both. The Section 4 panel and the penalty's own trigger
wording establish the scope even when the two statements occupy separate
paragraphs. The reader links to the whole official bill and shows §4 source
text in the panel.

The full API probe reports architecture evidence separately. At 909a75a,
Structure indexed the conduct and penalty as separate subsection blocks.
Meaning preserved both passages, left the conduct's force unset, and retained
the jail cap and alternatives in prose. The penalty's internal cross-reference
resolved to the §4 heading's source range. The projected reader payload
omitted the cross-reference record. The text's phrase "this section" remains
visible in the reader. This test covers the section-level reference and
makes no claim about a conduct-to-penalty Meaning relationship.

Legacy reader reference

The following describes the legacy reader. Its acceptance workflow runs on
legacy builds. The Pipeline PR check runs the source-anchored reader probe.

The Three Layers

Layer 1 — Correctness. Is this output from the official source? Did anything get added that wasn't there? Every plain language sentence must trace back to the original bill text. No AI fill-in. No guessing. No content that doesn't exist in the source. What we check: did the system produce output, does every sentence's anchor text appear as a literal match somewhere in the original bill text, are there any artifacts that signal something went wrong. What failure means: a sentence appeared whose anchor text cannot be found in the source, or the output is empty with no explanation.

Layer 2 — Change Detection. When a new bill comes in or something upstream changes, does the pipeline handle it without breaking what was already working? What we check: does the same bill produce the same output every time it runs, when a new bill comes in does it process without breaking existing bills, are there duplicate sentences or output drift that wasn't there before. What failure means: something changed upstream and the pipeline didn't accommodate it cleanly.

Layer 3 — Trustworthiness. When the system can't parse something, does it always give you a path back to the source? The Washington State legislative record is always available. If this system can't render a section, it must always connect you there. A dead end is never acceptable. What we check: when parsing fails does the user see a clear message, does the failure link back to the official Washington State source, is the failure recorded so maintainers can find and fix it. What failure means: a user hit a wall with no way forward. That breaks the core promise of this system.

How to Run the Tests

node scripts/test-bills.js

The script runs against a random sample of bills plus a set of sentinel bills — specific bills flagged as important test cases because they cover known edge cases the pipeline needs to handle correctly. Results are written to data/wa/test-results.json after every run.

How to Read the Results

Each bill gets a PASS or a list of failures. Each failure includes the exact reason — what check failed and where in the output it occurred. When something fails, the first question is always: what changed?

Sentinel Bills

Sentinel bills are specific bills we always test, every run, because they cover edge cases the pipeline must handle correctly. They are not random. Some are chosen because a single bill is individually hard to parse. Others are chosen because they represent a whole structural category that behaves differently — for example, procedural chamber resolutions (HR/SR), which lack the Sec. N. structure most bills have. To add a sentinel bill, add its bill number to data/wa/test-bills.json under the sentinels array, along with a knownIssues entry explaining why its expected result differs from a normal bill.

Test History

Every run is appended to data/wa/test-results.json. That file is the record. It does not get overwritten — it grows over time so patterns of failure are visible across runs.

The cumulative stats in data/wa/test-results.json include a testedBillNumbers array — the real, sorted list of every distinct bill number tested so far, not just a count. This can be checked directly against data/wa/bill-index.json to confirm coverage and catch any bill that's been skipped.

The Ongoing Commitment

Every new bill is a new test. This system does not get tested once at launch and left alone. The legislature keeps producing legislation and the pipeline has to keep up. When something breaks, the record shows what broke, when, and why. That is the accountability layer. It exists so that the people relying on this system can know it is being watched.

## Legacy legislation reader acceptance

Run npm ci, npx playwright-core install chromium, and npm run test:reader.
The test opens legislation.html in Chromium and invokes the dashboard API
handlers for browser requests. The handlers retrieve SHA-256-checked original
Washington Legislature response bodies from data/wa/reader-fixtures. The replay
covers document metadata, search results and bill HTML. It blocks uncaptured
upstream requests. Hosting, live WA availability and prior-law comparisons are
outside the replay. The comparison path in draft PR #135 has its own checks.

Source-reviewed expectations for these profiles come from the recorded official
HTML, including the proposed text in amendatory sections.

- Introduced HB 1541 section 1(1)(d) and 2ESHB 1541 section 1(1)(e) each limit
  an organization to one official representative at a time.
- Introduced HB 1085 section 2 requires posting signage. Section 3 allows
  exclusion for up to 12 months if a public school student interferes as
  described during extracurricular athletics. Section 4 prohibits intimidation
  by threat of force or violence against the specified protected people while
  peacefully performing duties or studies. That violation is a gross
  misdemeanor with up to a $500 fine, six months in jail, or both.
- 2SHB 1085 is a saved example of the incoming-version workflow with shared
  checks and semantic review pending.

Add historical, incoming and revised versions in cases.json (or point
READER_CASES_FILE at another case list). Capture each upstream response in
responses.json with its exact URL, body, status, content type and SHA-256. Give
each case its own designation and official source URL. Add a semantic review
profile only after reviewing the official version. Omit review for unreviewed
versions. All cohorts use the same navigation, designation, source and render
checks.

The GitHub workflow uploads legacy-reader-results for the current attempt. Its
JSON includes the Git commit, whether the worktree was modified, and every
attempt's automated and semantic status. A failed shared or reviewed check,
an unscored attempt, or an undetected control mutation fails the job. Pending
semantic review is visible as unreviewed and does not fail a shared-check
pass. The report contains no carried-forward passes. The existing API corpus
workflow remains available for diagnosis.
