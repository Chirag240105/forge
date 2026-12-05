import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// The whole journey against the real local stack (API, AI service, MongoDB and S3). Not run in CI.
// Run with: npm run record
const dir = fileURLToPath(new URL("../../../samples/switchgear-480v/", import.meta.url));
const data = JSON.parse(readFileSync(`${dir}project.json`, "utf8"));

test("from a new organisation to an approved, reported recommendation", async ({ page }, info) => {
  test.setTimeout(240_000);
  const stamp = Date.now().toString(36);
  const problems: string[] = [];
  page.on("console", (m) => m.type() === "error" && problems.push(m.text()));
  page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url().split("?")[0]}`));
  const calls: string[] = [];
  page.on("request", (r) => r.method() !== "OPTIONS" && r.url().includes("/v1/") && calls.push(new URL(r.url()).pathname.replace(/[a-f0-9]{24}/g, ":id")));
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const shot = async (name: string) => {
    const size = page.viewportSize()!;
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} scrolls sideways at ${width}`).toBe(true);
      await page.screenshot({ path: info.outputPath(`${name}-${width}.png`), fullPage: true });
    }
    await page.setViewportSize(size);
  };

  await page.goto("/login");
  await shot("1-sign-in");
  await button("New here? Create an organisation").click();
  await page.getByLabel("Organisation name").fill(`Demo ${stamp}`);
  await page.getByLabel("Your name").fill("Demo Manager");
  await page.getByLabel("Work email").fill(`demo-${stamp}@example.com`);
  await page.getByLabel("Password").fill(`local-${stamp}-pass`);
  await button("Create organisation").click();

  await button("New project").click();
  await page.getByLabel("Project name").fill(data.project.name);
  await page.getByLabel("Code").fill(data.project.code);
  await button("Create project").click();
  await expect(page.getByRole("link", { name: new RegExp(data.project.name) })).toBeVisible();
  await shot("2-projects");
  await page.getByRole("link", { name: new RegExp(data.project.name) }).click();

  await button("New package").click();
  await page.getByLabel("Package name").fill(data.package.name);
  await page.getByLabel("Required on site").fill(data.package.requiredOnSiteDate.slice(0, 10));
  await page.getByLabel("Scope").fill(data.package.scope);
  await button("Create package").click();
  await expect(page.getByRole("link", { name: new RegExp(data.package.name) })).toBeVisible();
  await shot("3-packages");
  await page.getByRole("link", { name: new RegExp(data.package.name) }).click();

  await page.getByRole("tab", { name: /Vendors and bids/ }).click();
  for (const v of data.vendors) {
    await page.getByLabel("Vendor name").fill(v.name);
    await button("Add").click();
    await expect(page.locator("li", { hasText: v.name }).first()).toBeVisible();
  }

  await page.getByRole("tab", { name: /Documents/ }).click();
  const upload = async (file: string, type: string, vendor?: string) => {
    await page.getByLabel("Document type").selectOption({ label: type });
    if (vendor) await page.locator("select").nth(1).selectOption({ label: vendor });
    await page.getByLabel(/^Files/).setInputFiles(`${dir}${file}`);
    await button("Upload").click();
    await expect(page.getByText(`${file}: Ready`)).toBeVisible({ timeout: 30_000 });
  };
  await upload(data.spec.file, "Technical specification");
  for (const v of data.vendors) {
    await upload(v.bidFile, "Bid submission", v.name);
    if (v.certificateFile) await upload(v.certificateFile, "Certificate", v.name);
  }

  // A file added by mistake can be removed again.
  await upload(data.spec.file, "Other");
  await page.locator("li", { hasText: "Other" }).getByRole("button", { name: /^Delete/ }).click();
  await button("Yes, delete").click();
  await expect(page.locator("li", { hasText: "Other" })).toHaveCount(0);
  await shot("4-documents");

  await page.getByRole("tab", { name: /Vendors and bids/ }).click();
  for (const [index, v] of data.vendors.entries()) {
    await page.locator("select[name=vendorId]").selectOption({ label: v.name });
    await page.getByLabel("Payment terms").fill(v.paymentTerms ?? "");
    await page.getByLabel("Valid (days)").fill(String(v.validityDays));
    await page.getByLabel("Lead time (weeks)").fill(String(v.leadTimeWeeks));
    for (const [i, line] of v.lineItems.entries()) {
      if (i > 0) await button("Add line").click();
      await page.getByLabel("Description").nth(i).fill(line.description);
      await page.getByLabel("Quantity").nth(i).fill(String(line.quantity));
      await page.getByLabel("Unit price").nth(i).fill(String(line.unitPrice));
    }
    await page.getByLabel(/^Exclusions/).fill(v.exclusions.join("\n"));
    await button("Save bid").click();
    await expect(page.getByText(/Lead time \d+ weeks/).nth(index)).toBeVisible();
  }
  await shot("5-bids");

  await page.getByRole("tab", { name: /Run agents/ }).click();
  await page.getByLabel("Title").fill(data.objective.title);
  await page.getByLabel(/Describe the job/).fill(data.objective.request);
  await button("Run specialists").click();
  await expect(page.getByRole("heading", { name: /Findings/ })).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole("heading", { name: "Run notes" })).toBeVisible();
  await shot("6-results");

  // Kept with the test results so repeated runs can be compared.
  const download = page.waitForEvent("download");
  await button("Download JSON").click();
  await (await download).saveAs(info.outputPath("run.json"));

  await page.getByLabel("Comment").fill("Checked in the UI");
  await button("Approve").click();
  await button("Confirm").click();
  await expect(page.getByText("Checked in the UI")).toBeVisible();

  const report = page.waitForEvent("download");
  await button("Generate PDF report").click();
  await (await report).saveAs(info.outputPath("report.pdf"));

  await page.getByRole("link", { name: "Back to package" }).click();
  await page.getByRole("tab", { name: "Audit log" }).click();
  await expect(page.locator("ol li").first()).toBeVisible();
  await shot("7-audit");

  console.log("API requests:", calls.length, JSON.stringify(Object.fromEntries([...new Set(calls)].map((c) => [c, calls.filter((x) => x === c).length]).sort((a, b) => (b[1] as number) - (a[1] as number)).slice(0, 8))));
  expect(problems).toEqual([]);
});
