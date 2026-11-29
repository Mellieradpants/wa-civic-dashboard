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
