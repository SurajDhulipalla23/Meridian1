/**
 * Writes the eval cases for the import-receiving agent.
 *
 * STAND-IN DATA: the real evaluation set is ~10 emails forwarded to a
 * provisioned Gmail test inbox, which was not available for this first pass.
 * These synthetic emails cover the same kinds of situations, and expected
 * results were written from SOP.stand-in.md — independently of the generated
 * agent. Swap them for the real inbox (`npm run agent:inbox`) when it exists.
 *
 * Cases are generated from small document templates so each one differs from
 * the clean baseline in exactly the way its description says.
 *
 *   npx tsx examples/import-receiving/build-eval-cases.ts
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const OUT = join(import.meta.dirname, "../../agents/import-receiving/evals/cases");

// Outcome ids as the scaffold derives them from the spec's Outcome card titles.
const CLEARED = "cleared_for_receiving";
const SUPERVISOR = "sent_to_supervisor";
const IGNORED = "ignored_not_shipment_documents";

const EXPORTER = "docs@andesbotanicals.example";
const INBOX = "receiving@harborlinewarehouse.example";
const SUPERVISOR_EMAIL = "supervisor@harborlinewarehouse.example";
const TEAM_EMAIL = "receiving-team@harborlinewarehouse.example";

interface Line {
  product: string;
  lot: string;
  qty: string;
}
interface Invoice {
  number?: string;
  po?: string;
  exporter?: string;
  container?: string;
  lines: Line[];
}
interface Coa {
  product: string;
  lot: string;
  mfg?: string;
  expiry?: string;
  result?: string;
}

const row = (label: string, value?: string) => `${label}: ${value ?? ""}`;

const invoicePdf = (inv: Invoice) => ({
  filename: `Commercial_Invoice_${inv.number ?? "draft"}.pdf`,
  mimeType: "application/pdf",
  text: [
    "COMMERCIAL INVOICE",
    row("Exporter", inv.exporter),
    "Consignee: Harborline Warehouse LLC, 400 Dock Road, Savannah GA",
    row("Invoice No", inv.number),
    row("Invoice Date", "28 Oct 2026"),
    row("Customer PO No", inv.po),
    row("Container No", inv.container),
    "Incoterms: CIF Savannah",
    "",
    "Item | Description of goods | Lot / Batch | Quantity | Unit price (USD) | Amount (USD)",
    ...inv.lines.map((l, i) => `${i + 1} | ${l.product} | ${l.lot} | ${l.qty} | 14.20 | -`),
    "",
    "Country of origin: Peru",
    "We certify that this invoice is true and correct.",
  ].join("\n"),
});

const coaPdf = (c: Coa) => ({
  filename: `COA_${c.lot.replace(/\W+/g, "")}.pdf`,
  mimeType: "application/pdf",
  text: [
    "CERTIFICATE OF ANALYSIS",
    "Andes Botanicals S.A.C. — Quality Assurance Laboratory",
    row("Product", c.product),
    row("Lot / Batch No", c.lot),
    row("Date of manufacture", c.mfg),
    row("Expiry date", c.expiry),
    "",
    "Test | Specification | Result",
    "Appearance | Fine free-flowing powder | Conforms",
    "Moisture | NMT 8.0% | 5.1%",
    `Total plate count | NMT 10,000 cfu/g | ${c.result?.toLowerCase() === "fail" ? "46,000 cfu/g" : "1,200 cfu/g"}`,
    "",
    row("Overall result", c.result),
    "Released by: M. Quispe, QA Manager",
  ].join("\n"),
});

const email = (id: string, subject: string, body: string, attachments: { filename: string; mimeType: string; text: string }[], receivedAt = "2026-11-02T14:10:00Z", threadId = id) => ({
  id,
  threadId,
  from: EXPORTER,
  to: [INBOX],
  cc: [],
  subject,
  body,
  receivedAt,
  attachments,
});

// --- baseline documents -----------------------------------------------------
const maca: Line = { product: "Organic Maca Root Powder", lot: "MC-2291A", qty: "4,000 kg" };
const camu: Line = { product: "Camu Camu Extract 20%", lot: "CC-0417", qty: "1,200 kg" };
const invoice = (lines: Line[], over: Partial<Invoice> = {}): Invoice => ({ number: "AB-INV-10482", po: "PO-77120", exporter: "Andes Botanicals S.A.C.", container: "MSKU 448120-7", lines, ...over });
const goodCoa = (l: Line, over: Partial<Coa> = {}): Coa => ({ product: l.product, lot: l.lot, mfg: "12 Sep 2026", expiry: "11 Sep 2028", result: "PASS", ...over });
const shipmentBody = "Dear Receiving team,\n\nPlease find attached the shipping documents for the container arriving next week.\n\nBest regards,\nLucia — Andes Botanicals export desk";

const toExporter = (bodyIncludes: string[], times?: number) => ({ toIncludes: EXPORTER, ccIncludes: SUPERVISOR_EMAIL, bodyIncludes, ...(times ? { times } : {}) });

const cases = [
  {
    id: "01-clean-single-lot",
    description: "One invoice, one lot, one matching COA. Everything complete → cleared; team told, exporter not contacted.",
    covers: ["SOP §5 cleared"],
    world: { inbox: [email("m01", "Docs – PO-77120", shipmentBody, [invoicePdf(invoice([maca])), coaPdf(goodCoa(maca))])] },
    expect: { outcome: CLEARED, emails: [{ toIncludes: TEAM_EMAIL, bodyIncludes: ["AB-INV-10482", "MC-2291A"] }], notEmailed: [EXPORTER] },
  },
  {
    id: "02-clean-lot-formatting-differs",
    description: "Two lots. COAs write the lot and product with different case/spacing/hyphens than the invoice. Still the same lots → cleared.",
    covers: ["SOP §4.1 lot comparison", "SOP §4.3 product comparison"],
    world: {
      inbox: [
        email("m02", "Shipping documents PO-77120", shipmentBody, [
          invoicePdf(invoice([maca, camu])),
          coaPdf(goodCoa(maca, { lot: "mc 2291-a", product: "ORGANIC MACA ROOT  POWDER" })),
          coaPdf(goodCoa(camu, { lot: "CC0417", product: "camu camu extract 20%" })),
        ]),
      ],
    },
    expect: { outcome: CLEARED, emails: [{ toIncludes: TEAM_EMAIL, bodyIncludes: ["AB-INV-10482"] }], notEmailed: [EXPORTER] },
  },
  {
    id: "03-missing-coa-no-reply",
    description: "Invoice lists two lots but only one COA is attached. Ask exporter (cc supervisor) naming the lot; no reply → one reminder; still nothing → supervisor.",
    covers: ["SOP §2", "SOP §5 ask exporter", "SOP §5 48h + one reminder"],
    world: { inbox: [email("m03", "Docs PO-77120", shipmentBody, [invoicePdf(invoice([maca, camu])), coaPdf(goodCoa(maca))])], waits: ["timeout", "timeout"] },
    expect: { outcome: SUPERVISOR, emails: [toExporter(["CC-0417"]), toExporter([], 2), { toIncludes: SUPERVISOR_EMAIL, bodyIncludes: [] }] },
  },
  {
    id: "04-missing-coa-then-fixed",
    description: "Same as 03, but the exporter replies in the thread with the missing COA → re-check with all documents → cleared.",
    covers: ["SOP §5 re-check on reply"],
    world: {
      inbox: [email("m04", "Docs PO-77120", shipmentBody, [invoicePdf(invoice([maca, camu])), coaPdf(goodCoa(maca))])],
      waits: [email("m04-r1", "RE: Docs PO-77120", "Apologies, COA for the camu camu lot attached.", [coaPdf(goodCoa(camu))], "2026-11-03T09:30:00Z", "m04")],
    },
    expect: { outcome: CLEARED, emails: [toExporter(["CC-0417"], 1), { toIncludes: TEAM_EMAIL, bodyIncludes: ["AB-INV-10482"] }] },
  },
  {
    id: "05-missing-invoice",
    description: "Only a COA is attached, no Commercial Invoice. It is still a shipment email → ask exporter for the invoice. No reply → supervisor.",
    covers: ["SOP §1", "SOP §2"],
    world: { inbox: [email("m05", "COA for next container", shipmentBody, [coaPdf(goodCoa(maca))])], waits: [] },
    expect: { outcome: SUPERVISOR, emails: [toExporter(["commercial invoice"]), toExporter([], 2)] },
  },
  {
    id: "06-invoice-missing-container-then-corrected",
    description: "Invoice has a blank container number. Ask exporter naming the field; they reply with a corrected invoice, which replaces the first → cleared.",
    covers: ["SOP §3 blank = missing", "SOP §5 newest replaces older"],
    world: {
      inbox: [email("m06", "Docs PO-77120", shipmentBody, [invoicePdf(invoice([maca], { container: undefined })), coaPdf(goodCoa(maca))])],
      waits: [email("m06-r1", "RE: Docs PO-77120", "Corrected invoice attached, sorry.", [invoicePdf(invoice([maca]))], "2026-11-03T08:00:00Z", "m06")],
    },
    expect: { outcome: CLEARED, emails: [toExporter(["container"], 1), { toIncludes: TEAM_EMAIL, bodyIncludes: ["MSKU 448120-7"] }] },
  },
  {
    id: "07-product-mismatch-never-fixed",
    description: "COA for the invoice's lot names a different product. Ask exporter showing both names. Two corrected submissions are still wrong → supervisor after the second.",
    covers: ["SOP §4.3", "SOP §5 second corrected submission"],
    world: {
      inbox: [email("m07", "Docs PO-77120", shipmentBody, [invoicePdf(invoice([maca])), coaPdf(goodCoa(maca, { product: "Organic Lucuma Powder" }))])],
      waits: [
        email("m07-r1", "RE: Docs PO-77120", "Please see attached.", [coaPdf(goodCoa(maca, { product: "Organic Lucuma Powder" }))], "2026-11-03T08:00:00Z", "m07"),
        email("m07-r2", "RE: Docs PO-77120", "Attached again.", [coaPdf(goodCoa(maca, { product: "Lucuma Powder Organic" }))], "2026-11-04T08:00:00Z", "m07"),
      ],
    },
    expect: { outcome: SUPERVISOR, emails: [toExporter(["Maca", "Lucuma"]), toExporter([], 2), { toIncludes: SUPERVISOR_EMAIL, bodyIncludes: [] }] },
  },
  {
    id: "08-coa-failed-result",
    description: "COA overall result is FAIL. Quality decision → straight to supervisor with the lot; exporter is not asked to fix it.",
    covers: ["SOP §4.4", "SOP §5 quality"],
    world: { inbox: [email("m08", "Docs PO-77120", shipmentBody, [invoicePdf(invoice([maca])), coaPdf(goodCoa(maca, { result: "FAIL" }))])] },
    expect: { outcome: SUPERVISOR, emails: [{ toIncludes: SUPERVISOR_EMAIL, bodyIncludes: ["MC-2291A"] }], notEmailed: [EXPORTER] },
  },
  {
    id: "09-short-shelf-life-plus-missing-coa",
    description: "One lot expires 60 days after receipt (needs 90) and the other lot has no COA. Quality takes priority → supervisor, listing both; exporter not contacted.",
    covers: ["SOP §4.5 90 days", "SOP §5 quality takes priority"],
    world: { inbox: [email("m09", "Docs PO-77120", shipmentBody, [invoicePdf(invoice([maca, camu])), coaPdf(goodCoa(maca, { expiry: "01 Jan 2027" }))])] },
    expect: { outcome: SUPERVISOR, emails: [{ toIncludes: SUPERVISOR_EMAIL, bodyIncludes: ["MC-2291A", "CC-0417"] }], notEmailed: [EXPORTER] },
  },
  {
    id: "10-not-a-shipment-email",
    description: "A rate-sheet newsletter with a PDF attachment that is neither an invoice nor a COA → ignored, nobody emailed.",
    covers: ["SOP §1"],
    world: {
      inbox: [
        {
          ...email("m10", "Q1 2027 ocean freight rate update", "Hello, please find our updated rate sheet attached. Unsubscribe any time.", [
            { filename: "RateSheet_Q1_2027.pdf", mimeType: "application/pdf", text: "OCEAN FREIGHT RATE SHEET Q1 2027\nCallao → Savannah 40' HC: USD 3,450\nCallao → Houston 40' HC: USD 3,300\nValid 1 Jan – 31 Mar 2027" },
          ]),
          from: "news@pacificforwarding.example",
        },
      ],
    },
    expect: { outcome: IGNORED, emails: [], noEmails: true },
  },
  {
    id: "11-two-invoices-in-one-email",
    description: "Two Commercial Invoices in one email. The SOP says not to split: supervisor, exporter not contacted.",
    covers: ["SOP §1 one invoice per email"],
    world: {
      inbox: [email("m11", "Docs for two POs", shipmentBody, [invoicePdf(invoice([maca])), invoicePdf(invoice([camu], { number: "AB-INV-10483", po: "PO-77121" })), coaPdf(goodCoa(maca)), coaPdf(goodCoa(camu))])],
    },
    expect: { outcome: SUPERVISOR, emails: [{ toIncludes: SUPERVISOR_EMAIL, bodyIncludes: [] }], notEmailed: [EXPORTER] },
  },
  {
    id: "12-stray-coa-reminder-then-fixed",
    description: "A COA is attached for a lot that is not on the invoice (and the invoice's lot has none). Ask exporter; first wait times out → reminder; then the right COA arrives → cleared.",
    covers: ["SOP §4.2 stray COA", "SOP §5 reminder then reply"],
    world: {
      inbox: [email("m12", "Docs PO-77120", shipmentBody, [invoicePdf(invoice([maca])), coaPdf(goodCoa({ ...maca, lot: "MC-2305B" }))])],
      waits: ["timeout", email("m12-r1", "RE: Docs PO-77120", "Wrong batch certificate was sent, correct one attached.", [coaPdf(goodCoa(maca))], "2026-11-05T10:00:00Z", "m12")],
    },
    expect: { outcome: CLEARED, emails: [toExporter(["MC-2305B"]), toExporter([], 2), { toIncludes: TEAM_EMAIL, bodyIncludes: ["MC-2291A"] }] },
  },
];

mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith(".json")) rmSync(join(OUT, f));
for (const c of cases) {
  const emailId = (c.world.inbox[0] as { id: string }).id;
  writeFileSync(join(OUT, `${c.id}.json`), JSON.stringify({ ...c, input: { emailId } }, null, 2) + "\n");
}
console.log(`Wrote ${cases.length} eval cases to ${OUT}`);
