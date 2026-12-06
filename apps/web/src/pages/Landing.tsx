import { useState } from "react";
import { Link } from "react-router";
import { session } from "../api/client";
import { Card } from "../components/ui";

const SPECIALISTS = [
  {
    name: "Document Intelligence",
    role: "Parses PDFs, DOCX, XLSX & CSV",
    detail: "Extracts technical ratings, commercial schedules, and source coordinates while flagging scanned pages that require OCR.",
  },
  {
    name: "Bid Analysis",
    role: "Deterministic Decimal Leveling",
    detail: "Computes line-item totals, price deltas, and percentage variances in code—never trusting an LLM with arithmetic.",
  },
  {
    name: "Specification Compliance",
    role: "Dual-Evidence Verification",
    detail: "Normalizes units (kA/A, kV/V) and pairs every project requirement with vendor offer evidence. Missing data stays UNKNOWN.",
  },
  {
    name: "Delivery Risk",
    role: "Schedule Buffer Analysis",
    detail: "Compares supplier lead times against required-on-site dates deterministically and flags missing delivery commitments.",
  },
  {
    name: "Vendor Intelligence",
    role: "Qualification & Gap Audit",
    detail: "Audits submitted certifications and qualification records without inventing supplier history or creditworthiness.",
  },
  {
    name: "Product Discovery",
    role: "Policy-Gated Alternatives",
    detail: "Identifies candidate equipment alternatives only from authorized sources and flags every candidate for engineer review.",
  },
];

export function Landing() {
  const [menuOpen, setMenuOpen] = useState(false);
  const isSignedIn = Boolean(session.token);

  return (
    <div className="min-h-screen bg-paper text-ink scroll-smooth">
      {/* Responsive Navigation */}
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <Link to="/" className="text-xl font-bold tracking-tight">
            Forge<span className="text-amber">.</span>
          </Link>

          <nav aria-label="Primary" className="hidden items-center gap-6 text-sm font-medium text-muted md:flex">
            <a href="#workflow" className="transition-colors hover:text-ink">How it works</a>
            <a href="#agents" className="transition-colors hover:text-ink">Specialists</a>
            <a href="#preview" className="transition-colors hover:text-ink">Workspace</a>
            <a href="#trust" className="transition-colors hover:text-ink">Verification</a>
          </nav>

          <div className="hidden items-center gap-3 md:flex">
            {isSignedIn ? (
              <Link to="/dashboard" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-strong">
                Go to Dashboard
              </Link>
            ) : (
              <>
                <Link to="/signin" className="rounded-lg px-3 py-2 text-sm font-semibold text-ink transition-colors hover:bg-paper">
                  Sign In
                </Link>
                <Link to="/signup" className="rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-strong">
                  Get Started
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            aria-label="Toggle navigation menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
            className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium md:hidden"
          >
            {menuOpen ? "Close" : "Menu"}
          </button>
        </div>

        {menuOpen && (
          <div className="border-t border-line bg-white px-4 py-4 md:hidden">
            <div className="flex flex-col gap-3 text-sm font-medium">
              <a href="#workflow" onClick={() => setMenuOpen(false)}>How it works</a>
              <a href="#agents" onClick={() => setMenuOpen(false)}>Specialists</a>
              <a href="#preview" onClick={() => setMenuOpen(false)}>Workspace</a>
              <a href="#trust" onClick={() => setMenuOpen(false)}>Verification</a>
              <hr className="border-line" />
              <Link to="/signin" className="font-semibold text-ink">Sign In</Link>
              <Link to="/signup" className="rounded-lg bg-accent px-4 py-2 text-center font-semibold text-white">Get Started</Link>
            </div>
          </div>
        )}
      </header>

      <main>
        {/* Hero Section */}
        <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
          <div className="grid items-center gap-12 lg:grid-cols-2">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1 text-xs font-semibold text-accent">
                <span className="h-2 w-2 rounded-full bg-amber" />
                Forge — Procurement Intelligence for Construction
              </p>
              <h1 className="mt-5 text-4xl font-bold tracking-tight text-ink sm:text-5xl">
                Turn Complex Procurement Into Confident Decisions.
              </h1>
              <p className="mt-5 text-base leading-relaxed text-muted sm:text-lg">
                Forge brings procurement documents, vendor bids, technical compliance and delivery risk into one
                intelligent workspace. Delegate analysis to specialist agents, verify every finding against source
                evidence and keep critical decisions under human control.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <Link
                  to="/signup"
                  className="rounded-lg bg-accent px-6 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:-translate-y-0.5 hover:bg-accent-strong"
                >
                  Get Started
                </Link>
                <Link
                  to="/signin"
                  className="rounded-lg border border-line bg-white px-6 py-3 text-sm font-semibold text-ink transition-colors hover:border-accent"
                >
                  Sign In
                </Link>
              </div>
            </div>

            {/* Animated Conductor -> Specialist Agents Visual */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6 text-white shadow-sm">
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <span className="text-xs font-semibold uppercase tracking-wider text-amber">LangGraph Conductor</span>
                <span className="rounded bg-white/10 px-2 py-0.5 text-xs text-white/80">480V Switchgear Package</span>
              </div>
              <p className="mt-3 text-sm text-white/80">
                “Compare supplier bids, check technical compliance against spec, and flag delivery risks.”
              </p>
              <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
                {["Document Intelligence", "Bid Analysis", "Specification Compliance", "Delivery Risk"].map((agent, idx) => (
                  <div
                    key={agent}
                    className="flex items-center justify-between rounded-lg border border-white/15 bg-white/5 px-3 py-2.5 transition-colors hover:border-amber/60"
                  >
                    <span className="text-xs font-medium">{agent}</span>
                    <span
                      className="h-2 w-2 animate-pulse rounded-full bg-amber"
                      style={{ animationDelay: `${idx * 200}ms` }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between rounded-lg bg-accent/25 px-3 py-2 text-xs">
                <span>Evidence Verifier → Human Approval Gate</span>
                <span className="font-semibold text-amber">Awaiting Review</span>
              </div>
            </div>
          </div>
        </section>

        {/* Problem & Solution */}
        <section className="border-y border-line bg-white py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="grid gap-8 md:grid-cols-2">
              <Card>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted">The Problem</p>
                <h2 className="mt-2 text-2xl font-bold">Fragmented bids, hidden exclusions, manual leveling</h2>
                <p className="mt-3 text-sm leading-relaxed text-muted">
                  Construction teams spend days reconciling PDFs, datasheets, and spreadsheets. Overlooked commercial
                  exclusions, mismatched electrical units, and unverified delivery dates create costly change orders.
                </p>
              </Card>
              <Card className="border-accent/40">
                <p className="text-xs font-semibold uppercase tracking-wider text-accent">The Forge Solution</p>
                <h2 className="mt-2 text-2xl font-bold">Evidence-backed analysis under human control</h2>
                <p className="mt-3 text-sm leading-relaxed text-muted">
                  Forge pairs deterministic commercial math and unit normalization with specialist AI agents. Every
                  finding cites its exact document, version, and page—and no award happens without human approval.
                </p>
              </Card>
            </div>
          </div>
        </section>

        {/* How Forge Works */}
        <section id="workflow" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-3xl font-bold tracking-tight">How Forge Works</h2>
          <p className="mt-2 text-muted">From natural-language intake to an auditable PDF procurement report.</p>
          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["1. Intake & Upload", "Describe your package by text or voice and upload specs, bids, and datasheets to private AWS S3."],
              ["2. Conductor Plan", "LangGraph builds a bounded, dependency-aware task DAG and routes work only to relevant specialists."],
              ["3. Verify Evidence", "Every claim is checked against authorized document versions; missing offer data is marked UNKNOWN."],
              ["4. Approve & Export", "An authorized approver reviews findings, records a decision, and exports a versioned PDF report."],
            ].map(([title, desc]) => (
              <Card key={title} className="transition-transform hover:-translate-y-0.5">
                <h3 className="font-bold text-ink">{title}</h3>
                <p className="mt-2 text-sm text-muted">{desc}</p>
              </Card>
            ))}
          </div>
        </section>

        {/* Specialist Agents Overview */}
        <section id="agents" className="border-y border-line bg-white py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-3xl font-bold tracking-tight">Six Specialist Agents</h2>
            <p className="mt-2 text-muted">Modular specialists communicating through strict, versioned JSON Schemas.</p>
            <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {SPECIALISTS.map((s) => (
                <Card key={s.name} className="transition-colors hover:border-accent">
                  <p className="text-xs font-semibold text-accent">{s.role}</p>
                  <h3 className="mt-1 text-lg font-bold">{s.name}</h3>
                  <p className="mt-2 text-sm text-muted">{s.detail}</p>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Product Dashboard Preview */}
        <section id="preview" className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
          <h2 className="text-3xl font-bold tracking-tight">Inside the Forge Workspace</h2>
          <p className="mt-2 text-muted">Structured around Objectives, Execution, and Results—not a generic chat box.</p>
          <Card className="mt-8 overflow-hidden p-0">
            <div className="flex items-center justify-between border-b border-line bg-ink px-5 py-3 text-xs text-white">
              <span className="font-semibold">Forge Workspace · 480V LV Switchgear Package</span>
              <span className="rounded bg-amber/20 px-2 py-0.5 font-semibold text-amber">AWAITING_HUMAN_REVIEW</span>
            </div>
            <div className="grid gap-6 p-6 md:grid-cols-3">
              <div className="rounded-lg border border-line bg-paper p-4">
                <p className="text-xs font-semibold text-muted">Commercial Leveling</p>
                <p className="mt-1 text-lg font-bold num">USD 125,000.00</p>
                <p className="mt-1 text-xs text-muted">Lowest evaluated base · 1 exclusion flagged</p>
              </div>
              <div className="rounded-lg border border-line bg-paper p-4">
                <p className="text-xs font-semibold text-muted">Technical Compliance</p>
                <p className="mt-1 text-lg font-bold">4000A Busbar · 480V</p>
                <p className="mt-1 text-xs text-muted">Dual-cited spec + vendor datasheet</p>
              </div>
              <div className="rounded-lg border border-line bg-paper p-4">
                <p className="text-xs font-semibold text-muted">Governance Gate</p>
                <p className="mt-1 text-lg font-bold text-accent">Human Approval Required</p>
                <p className="mt-1 text-xs text-muted">Audit-logged · Versioned PDF export</p>
              </div>
            </div>
          </Card>
        </section>

        {/* Evidence, Verification & Human Approval */}
        <section id="trust" className="border-t border-line bg-white py-16">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="grid gap-8 md:grid-cols-3">
              <div>
                <h3 className="text-lg font-bold">Evidence-First</h3>
                <p className="mt-2 text-sm text-muted">
                  Every material finding links to a canonical MongoDB `documentId`, `documentVersionId`, page, and excerpt.
                </p>
              </div>
              <div>
                <h3 className="text-lg font-bold">Tenant-Isolated RBAC</h3>
                <p className="mt-2 text-sm text-muted">
                  Server-enforced `organizationId` and `projectId` scoping across MongoDB, AWS S3, and AI retrieval.
                </p>
              </div>
              <div>
                <h3 className="text-lg font-bold">Human-Controlled</h3>
                <p className="mt-2 text-sm text-muted">
                  AI proposes and analyzes. Approvers review, approve, or reject before any consequential procurement action.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="bg-ink py-16 text-white">
          <div className="mx-auto max-w-4xl px-4 text-center sm:px-6">
            <h2 className="text-3xl font-bold">Ready to evaluate your next procurement package?</h2>
            <p className="mt-3 text-white/75">
              Create your organization workspace or sign in to review active packages.
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-4">
              <Link to="/signup" className="rounded-lg bg-amber px-6 py-3 text-sm font-semibold text-ink transition-opacity hover:opacity-90">
                Get Started
              </Link>
              <Link to="/signin" className="rounded-lg border border-white/25 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-white/10">
                Sign In
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line bg-white py-8 text-xs text-muted">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 sm:flex-row sm:px-6">
          <p className="font-semibold text-ink">Forge · Autonomous Procurement Intelligence</p>
          <div className="flex gap-6">
            <a href="#workflow" className="hover:text-ink">How it works</a>
            <a href="#agents" className="hover:text-ink">Specialists</a>
            <Link to="/signin" className="hover:text-ink">Sign In</Link>
            <Link to="/signup" className="hover:text-ink">Get Started</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
