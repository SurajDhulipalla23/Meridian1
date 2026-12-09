/**
 * The first whiteboard, as a process owner would plausibly draw it in ten
 * minutes: the happy path is there, the hard parts are hand-waved. It is
 * intentionally incomplete — thresholds, matching rules, the wait-for-reply
 * loop, the quality path and non-shipment emails are all missing or vague.
 * The review rounds exist to pull those out.
 */
import type { Card, Connection } from "@meridian/spec";

const at = (x: number, y: number) => ({ x, y });

export const initialBoard: { id: string; name: string; description: string; cards: Card[]; connections: Connection[] } = {
  id: "import-receiving",
  name: "Inbound import receiving – document pre-check",
  description: "Before a container arrives, check the exporter's emailed paperwork so the dock can receive the shipment.",
  cards: [
    { id: "t_email", type: "trigger", title: "Exporter emails shipment documents", details: "", fields: { source: "Email to the receiving inbox" }, position: at(0, 200) },
    { id: "sys_gmail", type: "system", title: "Receiving inbox (Gmail)", details: "", fields: { used_for: "Where the exporter's documents arrive" }, position: at(0, 40) },
    { id: "in_ci", type: "input", title: "Commercial Invoice", details: "", fields: { must_contain: ["Invoice number", "PO number", "Products and lot numbers"], format: "PDF attachment" }, position: at(320, 0) },
    { id: "in_coa", type: "input", title: "Certificate of Analysis (COA)", details: "", fields: { must_contain: [], format: "PDF attachment" }, position: at(620, 0) },
    { id: "s_review", type: "step", title: "Review the documents", details: "Open the attachments and read them.", fields: { who: "Receiving clerk" }, position: at(320, 200) },
    { id: "r_present", type: "rule", title: "Are all required documents there?", details: "", fields: { condition: "We have the invoice and the COAs" }, position: at(620, 200) },
    { id: "r_consistent", type: "rule", title: "Is the information consistent?", details: "", fields: { condition: "The documents match each other" }, position: at(920, 200) },
    { id: "s_ask", type: "step", title: "Email the exporter about the problem", details: "", fields: { who: "Receiving clerk" }, position: at(770, 420) },
    { id: "o_cleared", type: "outcome", title: "Cleared for receiving", details: "", fields: { notify: "" }, position: at(1220, 200) },
  ],
  connections: [
    { id: "e1", from: "t_email", to: "s_review", label: "" },
    { id: "e2", from: "s_review", to: "r_present", label: "" },
    { id: "e3", from: "r_present", to: "r_consistent", label: "yes" },
    { id: "e4", from: "r_present", to: "s_ask", label: "no" },
    { id: "e5", from: "r_consistent", to: "o_cleared", label: "yes" },
    { id: "e6", from: "r_consistent", to: "s_ask", label: "" },
    { id: "e7", from: "sys_gmail", to: "t_email", label: "" },
    { id: "e8", from: "in_ci", to: "s_review", label: "" },
    { id: "e9", from: "in_coa", to: "s_review", label: "" },
  ],
};
