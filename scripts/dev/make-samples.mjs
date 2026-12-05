// Generates the synthetic PDFs from samples/switchgear-480v/project.json.
import { createWriteStream, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const PDFDocument = createRequire(new URL("../../apps/api/package.json", import.meta.url))("pdfkit");
const dir = new URL("../../samples/switchgear-480v/", import.meta.url);
const data = JSON.parse(readFileSync(new URL("project.json", dir), "utf8"));

function write(file, title, lines) {
  const doc = new PDFDocument({ margin: 56 });
  const out = createWriteStream(fileURLToPath(new URL(file, dir)));
  doc.pipe(out);
  doc.fontSize(16).text(title);
  doc.moveDown(0.3).fontSize(9).fillColor("#666").text("SYNTHETIC SAMPLE DOCUMENT. Not a real company, quote or project.");
  doc.moveDown().fillColor("#000").fontSize(11);
  for (const line of lines) doc.text(line).moveDown(0.4);
  doc.end();
  return new Promise((resolve) => out.on("finish", () => (console.log("wrote", file), resolve())));
}

await write(data.spec.file, "Technical Specification: 480 V Main Switchgear", [
  `Project: ${data.project.name}`,
  "Rated voltage: 480 V, 3 phase, 60 Hz",
  "Main bus continuous current: 4000 A minimum",
  "Short-circuit withstand: 65 kA minimum",
  "Enclosure: NEMA 1 indoor",
  "Bidder shall include freight to site, factory acceptance testing and startup commissioning.",
  "Required on site: 15 June 2027",
]);

for (const v of data.vendors) {
  const total = v.lineItems.reduce((sum, li) => sum + li.quantity * li.unitPrice, 0);
  await write(v.bidFile, `Quotation: ${v.name}`, [
    `Package: ${data.package.name}`,
    `Rated voltage: ${v.offer.voltage}`,
    `Main bus continuous current: ${v.offer.bus}`,
    `Short-circuit withstand: ${v.offer.shortCircuit}`,
    "Enclosure: NEMA 1",
    ...v.lineItems.map((li) => `${li.description}: ${li.quantity} ${li.unit} at USD ${li.unitPrice.toLocaleString("en-US")}`),
    `Quoted total: USD ${total.toLocaleString("en-US")}`,
    `Lead time: ${v.leadTimeWeeks} weeks from order`,
    `Exclusions: ${v.exclusions.join("; ") || "None"}`,
    `Payment terms: ${v.paymentTerms ?? "To be agreed"}`,
    `Quote validity: ${v.validityDays} days`,
  ]);
  if (v.certificateFile) {
    await write(v.certificateFile, `Quality Management Certificate: ${v.name}`, [
      "Certificate scope: manufacture of low voltage switchgear",
      "Standard: ISO 9001 (synthetic sample)",
      "Valid until: 31 December 2028",
    ]);
  }
}
