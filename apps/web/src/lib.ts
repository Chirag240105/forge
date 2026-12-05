import type { Finding, Severity, Vendor } from "./api/types";

export const money = (value: string | number, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 2 }).format(Number(value));

export const when = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "";

export const day = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString("en-GB", { dateStyle: "medium", timeZone: "UTC" }) : "Not set");

export const words = (value: string) => value.toLowerCase().replaceAll("_", " ").replace(/^\w/, (c) => c.toUpperCase());

export const severityRank: Record<Severity, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1, INFO: 0 };

export const vendorName = (name: string) => name.replace(" (synthetic)", "");

/** Agents write raw database ids into text. Show vendor names instead; nothing else changes. */
export function readable(text: string, vendors: Vendor[]): string {
  let out = text;
  for (const v of vendors) out = out.replaceAll(`Vendor ${v._id}`, v.name).replaceAll(v._id, v.name);
  return out.replace(/Bid [a-f0-9]{24}/g, "Bid").replaceAll(" — ", ": ");
}

export const findingVendor = (f: Finding, vendors: Vendor[]) =>
  vendors.find((v) => f.subject.includes(v._id) || f.claim.includes(v._id));

/** Only DIRECT excerpts are checked quotes. Everything else must say what it is. */
export const sourceNote: Record<string, string> = {
  USER_PROVIDED: "From the bid record entered in Forge, not quoted from the file:",
  DERIVED: "Not found word for word in the document:",
  EXTERNAL: "From an external source:",
};
