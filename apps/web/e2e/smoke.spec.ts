import { expect, test, type Page } from "@playwright/test";

// Runs without a backend: every API call is mocked.
async function mockApi(page: Page, data: Record<string, unknown>) {
  await page.route("http://localhost:4000/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname.replace("/v1", "");
    return path in data
      ? route.fulfill({ json: data[path], headers: { "access-control-allow-origin": "*" } })
      : route.fulfill({ status: 404, json: { error: { code: "NOT_FOUND", message: `No mock for ${path}` } } });
  });
}

test("signed out visitors land on sign in", async ({ page }) => {
  await page.goto("/projects");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
});

test("a finding shows its confidence, review flag and source", async ({ page }) => {
  await mockApi(page, {
    "/auth/me": { displayName: "Test", role: "ORG_ADMIN" },
    "/objectives/o1": { _id: "o1", projectId: "p1", packageId: "k1", title: "Level the bids", rawRequest: "Compare", status: "AWAITING_HUMAN_REVIEW",
      synthesis: { warnings: ["Possible prompt-injection text in 'bid.pdf'. Check these results by hand."], unknowns: [] },
      verificationSummary: { verifiedCount: 1, rejectedCount: 0, needsHumanReviewCount: 1 },
    },
    "/objectives/o1/execution": { tasks: [], agentRuns: [] },
    "/objectives/o1/findings": {
      items: [{
        _id: "f1", category: "TECHNICAL_COMPLIANCE", subject: "Short-Circuit Withstand", claim: "Offered 50000A vs required 65000A.",
        assessment: "NON_COMPLIANT", severity: "HIGH", confidence: 0.95, limitations: [], requiresHumanReview: true, verificationStatus: "VERIFIED",
        evidenceRefs: [{ documentId: "d1", documentVersionId: "v1", page: 1, section: "Page 1", excerpt: "Short-circuit withstand: 50 kA", sourceType: "DIRECT" }],
      }],
    },
    "/vendors": { items: [] },
    "/projects/p1/documents": { items: [{ _id: "d1", name: "bid.pdf" }] },
    "/packages/k1/bids": { items: [] },
    "/approvals": { items: [] },
    "/objectives/o1/reports": { items: [] },
  });
  await page.addInitScript(() => localStorage.setItem("forge.token", "test"));
  await page.goto("/runs/o1");

  await expect(page.getByText("95% confidence")).toBeVisible();
  await expect(page.getByText("Warning: Possible prompt-injection text")).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download JSON" }).click();
  expect((await download).suggestedFilename()).toBe("forge-run-o1.json");
  await expect(page.getByText("Needs human review", { exact: true })).toBeVisible();
  await page.getByText("Sources (1)").click();
  await expect(page.locator("#f-f1").getByText("bid.pdf")).toBeVisible();
  await expect(page.getByText("Short-circuit withstand: 50 kA")).toBeVisible();
});
