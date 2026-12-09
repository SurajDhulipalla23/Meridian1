// Shapes only: the agent's input, what is extracted for each Input card, what the
// steps hand to the process, and the result data. No logic lives here.
import { z } from "zod";

/** The email that triggered the run (Trigger t_email). */
export const Input = z.object({ emailId: z.string().min(1) });
export type Input = z.infer<typeof Input>;

// ── Input card in_ci: Commercial Invoice ────────────────────────────────────
// must contain: Invoice number; PO number; Container number; Products and lot numbers

export const InvoiceLine = z.object({
  productName: z.string().nullable(),
  lotNumber: z.string().nullable(),
});
export type InvoiceLine = z.infer<typeof InvoiceLine>;

export const CommercialInvoice = z.object({
  invoiceNumber: z.string().nullable(),
  poNumber: z.string().nullable(),
  containerNumber: z.string().nullable(),
  /** "Products and lot numbers": one entry per product/lot line. null when the invoice shows none. */
  lines: z.array(InvoiceLine).nullable(),
});
export type CommercialInvoice = z.infer<typeof CommercialInvoice>;

// ── Input card in_coa: Certificate of Analysis ──────────────────────────────
// must contain: Product name; Lot number; Manufacture date; Expiry date; Overall result (Pass / Fail)

export const CertificateOfAnalysis = z.object({
  productName: z.string().nullable(),
  lotNumber: z.string().nullable(),
  manufactureDate: z.string().nullable(),
  /** Copied exactly as written; rules decide whether it can be read as one date. */
  expiryDate: z.string().nullable(),
  /** The overall result wording, copied exactly as written. */
  overallResult: z.string().nullable(),
  /** Any further lot numbers the same certificate says it covers (A-c_f48580a9: one COA covers exactly one lot). */
  additionalLotNumbers: z.array(z.string()).nullable(),
});
export type CertificateOfAnalysis = z.infer<typeof CertificateOfAnalysis>;

// ── What a step reads off an attachment / an email ──────────────────────────

export const DOCUMENT_TYPES = ["commercial_invoice", "certificate_of_analysis", "other", "unreadable"] as const;
export const AttachmentClassification = z.object({ documentType: z.enum(DOCUMENT_TYPES) });
export type AttachmentClassification = z.infer<typeof AttachmentClassification>;

export const MessageReading = z.object({
  /** true only for an automatic out-of-office / auto-reply; null when it cannot be told. */
  isAutomaticOutOfOffice: z.boolean().nullable(),
});
export type MessageReading = z.infer<typeof MessageReading>;

export const AttachmentReading = z.object({
  filename: z.string(),
  mimeType: z.string(),
  /** Whether the email tool produced any text for the file at all. */
  hasText: z.boolean(),
  /** Hash of the file's text, used only to recognise exact duplicate copies. */
  fingerprint: z.string(),
  /** null when there was no text to classify. */
  documentType: z.enum(DOCUMENT_TYPES).nullable(),
  invoice: CommercialInvoice.nullable(),
  coa: CertificateOfAnalysis.nullable(),
});
export type AttachmentReading = z.infer<typeof AttachmentReading>;

export const EmailReading = z.object({
  id: z.string(),
  threadId: z.string(),
  from: z.string(),
  to: z.array(z.string()),
  cc: z.array(z.string()),
  subject: z.string(),
  /** The message text, kept so a hand-over can give the supervisor the original email (o_supervisor). */
  body: z.string(),
  receivedAt: z.string(),
  /** null when not asked for, or when it cannot be told. */
  isAutomaticOutOfOffice: z.boolean().nullable(),
  attachments: z.array(AttachmentReading),
});
export type EmailReading = z.infer<typeof EmailReading>;

export const EmailHead = z.object({ id: z.string(), threadId: z.string(), from: z.string(), receivedAt: z.string() });
export type EmailHead = z.infer<typeof EmailHead>;

// ── Findings (produced by rules, carried in result data) ────────────────────

export const DocumentSource = z.object({ emailId: z.string(), receivedAt: z.string(), filename: z.string() });
export type DocumentSource = z.infer<typeof DocumentSource>;

export const QualityProblem = z.object({
  filename: z.string(),
  lotNumber: z.string().nullable(),
  productName: z.string().nullable(),
  overallResult: z.string().nullable(),
  expiryDate: z.string().nullable(),
  reasons: z.array(z.enum(["result_not_pass", "expiry_date_ambiguous", "expiry_date_has_no_day", "expiry_less_than_90_days_after_receipt"])),
});
export type QualityProblem = z.infer<typeof QualityProblem>;

export const MissingItem = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("missing_document"), document: z.literal("commercial_invoice") }),
  z.object({ kind: z.literal("missing_document"), document: z.literal("certificate_of_analysis"), lotNumber: z.string(), productName: z.string().nullable() }),
  z.object({
    kind: z.literal("blank_field"),
    document: z.enum(["commercial_invoice", "certificate_of_analysis"]),
    filename: z.string(),
    field: z.string(),
    /** Which lot / product the document or line is for, when that much is readable. */
    lotNumber: z.string().nullable(),
    productName: z.string().nullable(),
  }),
  z.object({ kind: z.literal("coa_covers_several_lots"), filename: z.string(), lotNumbers: z.array(z.string()) }),
]);
export type MissingItem = z.infer<typeof MissingItem>;

export const Conflict = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("several_invoices_in_one_email"), emailId: z.string(), invoiceNumbers: z.array(z.string().nullable()), filenames: z.array(z.string()) }),
  z.object({ kind: z.literal("two_versions_of_one_invoice"), emailId: z.string(), invoiceNumber: z.string(), filenames: z.array(z.string()) }),
  z.object({ kind: z.literal("different_coas_for_one_lot"), emailId: z.string(), lotNumber: z.string(), filenames: z.array(z.string()) }),
]);
export type Conflict = z.infer<typeof Conflict>;

export const Discrepancy = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("coa_lot_not_on_invoice"), filename: z.string(), coaLotNumber: z.string(), invoiceLotNumbers: z.array(z.string()) }),
  z.object({ kind: z.literal("product_name_mismatch"), filename: z.string(), lotNumber: z.string(), invoiceValue: z.string(), coaValue: z.string() }),
]);
export type Discrepancy = z.infer<typeof Discrepancy>;

/** A number one email has in common with an email in another thread: `value` as written here, `otherValue` as written there. */
export const SharedNumber = z.object({ kind: z.enum(["invoice_number", "lot_number"]), value: z.string(), otherValue: z.string(), otherEmailId: z.string() });
export type SharedNumber = z.infer<typeof SharedNumber>;

// ── Result data ─────────────────────────────────────────────────────────────

export const REASONS = [
  "cleared",
  "not_shipment_documents",
  "out_of_office",
  "unreadable_attachment",
  "follow_up_in_new_email",
  "linked_new_email_while_waiting",
  "quality_problem",
  "extra_invoices_or_conflicting_copies",
  "still_wrong_after_two_corrected_submissions",
  "no_reply_after_reminder",
  "reply_not_a_corrected_submission",
  "reply_has_unreadable_attachment",
  "reply_from_someone_else",
] as const;

export const ResultData = z.object({
  reason: z.enum(REASONS),
  emailId: z.string(),
  threadId: z.string(),
  invoiceNumber: z.string().nullable(),
  poNumber: z.string().nullable(),
  containerNumber: z.string().nullable(),
  lotNumbers: z.array(z.string()),
  qualityProblems: z.array(QualityProblem),
  missing: z.array(MissingItem),
  discrepancies: z.array(Discrepancy),
  conflicts: z.array(Conflict),
  unreadableAttachments: z.array(z.string()),
  /** r_stray: numbers the triggering email shares with an earlier shipment. */
  sharedWithEarlierShipment: z.array(SharedNumber),
  /** r_reply / x_split: numbers a new email outside the thread shares with this shipment while it was waiting. */
  sharedWithNewEmail: z.array(SharedNumber),
  /** Wrong-lot COAs set aside and ignored in every check (A-c_10e8bf7a), by file name. */
  setAsideCoas: z.array(z.string()),
  correctedSubmissions: z.number(),
  problemEmailsSent: z.number(),
  remindersSent: z.number(),
  /** The reply that ended the run, when one did. */
  replyEmailId: z.string().nullable(),
  replyFrom: z.string().nullable(),
  /** Who was emailed by this run, in order. */
  notified: z.array(z.string()),
  /** "Still open" questions from the brief that this run touched. */
  openQuestions: z.array(z.string()),
});
export type ResultData = z.infer<typeof ResultData>;
