import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { downloadJson, downloadReport, get, post } from "../api/client";
import type { Approval, Bid, Execution, Finding, ForgeDocument, Items, Objective, Report, Vendor } from "../api/types";
import { AssessmentChip, Button, Card, Chip, Confidence, Empty, ErrorNote, Loading, PageTitle, SeverityChip, assessmentTone } from "../components/ui";
import { findingVendor, money, readable, severityRank, sourceNote, vendorName, when, words } from "../lib";

const FINISHED = ["AWAITING_HUMAN_REVIEW", "COMPLETED", "NEEDS_ATTENTION", "FAILED", "CANCELLED"];

export function RunPage() {
  const { objectiveId = "" } = useParams();
  const queryClient = useQueryClient();
  const objective = useQuery({
    queryKey: ["objective", objectiveId],
    queryFn: () => get<Objective>(`/objectives/${objectiveId}`),
    refetchInterval: (q) => (q.state.data && FINISHED.includes(q.state.data.status) ? false : 1500),
  });
  const o = objective.data;
  const done = !!o && FINISHED.includes(o.status);

  const execution = useQuery({ queryKey: ["execution", objectiveId], queryFn: () => get<Execution>(`/objectives/${objectiveId}/execution`), enabled: done });
  const findings = useQuery({ queryKey: ["findings", objectiveId], queryFn: () => get<Items<Finding>>(`/objectives/${objectiveId}/findings`), enabled: done });
  const vendors = useQuery({ queryKey: ["vendors"], queryFn: () => get<Items<Vendor>>("/vendors") });
  const documents = useQuery({ queryKey: ["documents", o?.projectId], queryFn: () => get<Items<ForgeDocument>>(`/projects/${o!.projectId}/documents`), enabled: !!o });
  const bids = useQuery({ queryKey: ["bids", o?.packageId], queryFn: () => get<Items<Bid>>(`/packages/${o!.packageId}/bids`), enabled: !!o });

  const retry = useMutation({
    mutationFn: () => post(`/objectives/${objectiveId}/execute`),
    onSettled: () => queryClient.invalidateQueries(),
  });

  if (objective.isPending) return <Loading />;
  if (!o) return <ErrorNote error={objective.error} />;

  const vendorList = vendors.data?.items ?? [];
  const list = [...(findings.data?.items ?? [])].sort((a, b) => severityRank[b.severity] - severityRank[a.severity]);

  return (
    <div className="space-y-8">
      <div>
        <p className="mb-2 text-sm"><Link to={`/projects/${o.projectId}/packages/${o.packageId}?tab=run`} className="text-accent">Back to package</Link></p>
        <PageTitle title={o.title} sub={o.rawRequest} actions={<Chip tone="bg-ink text-white">{words(o.status)}</Chip>} />
        <ErrorNote error={execution.error ?? findings.error ?? bids.error} />
      </div>

      {!done && <Running status={o.status} onStart={o.status === "SUBMITTED" ? () => retry.mutate() : undefined} />}
      {o.status === "FAILED" && (
        <Card className="space-y-3">
          <p className="text-sm">The run failed. Check that the AI service is running, then retry.</p>
          <ErrorNote error={retry.error} />
          <Button onClick={() => retry.mutate()} disabled={retry.isPending}>Retry run</Button>
        </Card>
      )}

      {done && <RunNotes objective={o} vendors={vendorList} />}
      {done && execution.data && <Plan execution={execution.data} />}
      {done && !!bids.data?.items.length && <Leveling bids={bids.data.items} vendors={vendorList} findings={list} />}
      {done && findings.data && (
        <Findings
          findings={list}
          vendors={vendorList}
          documents={documents.data?.items ?? []}
          onDownload={() =>
            // Exactly what the API returned, plus the names needed to resolve the ids.
            downloadJson(`forge-run-${o._id}.json`, {
              objective: o,
              agentRuns: execution.data?.agentRuns ?? [],
              findings: findings.data.items,
              documents: documents.data?.items.map(({ _id, name, documentType, vendorId }) => ({ _id, name, documentType, vendorId })) ?? [],
              vendors: vendorList.map(({ _id, name }) => ({ _id, name })),
            })
          }
        />
      )}
      {done && o.status !== "FAILED" && o.status !== "CANCELLED" && <Decision objectiveId={objectiveId} />}
    </div>
  );
}

/** Warnings and open questions the run reported. Without these a fallback or a suspect file is invisible. */
function RunNotes({ objective, vendors }: { objective: Objective; vendors: Vendor[] }) {
  const { synthesis, verificationSummary: checked } = objective;
  if (!synthesis) return null;
  const warnings = synthesis.warnings ?? [];
  const unknowns = synthesis.unknowns ?? [];
  const conflicts = synthesis.conflicts?.length ?? 0;
  return (
    <section aria-labelledby="notes">
      <h2 id="notes" className="mb-1 text-lg font-bold">Run notes</h2>
      {checked && (
        <p className="num mb-3 text-sm text-muted">
          Verifier: {checked.verifiedCount} verified · {checked.rejectedCount} rejected · {conflicts} conflicts
        </p>
      )}
      <Card className="space-y-3 text-sm">
        {warnings.length ? (
          <ul className="space-y-2">
            {warnings.map((w) => <li key={w} className="rounded-lg bg-amber-100 px-3 py-2 text-amber-900">Warning: {readable(w, vendors)}</li>)}
          </ul>
        ) : (
          <p className="text-muted">No warnings were reported.</p>
        )}
        {!!unknowns.length && (
          <details>
            <summary className="min-h-11 cursor-pointer py-3 font-semibold text-accent">Open questions ({unknowns.length})</summary>
            <ul className="list-disc space-y-1 pl-5">{unknowns.map((u) => <li key={u}>{readable(u, vendors)}</li>)}</ul>
          </details>
        )}
      </Card>
    </section>
  );
}

function Running({ status, onStart }: { status: string; onStart?: () => void }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Card>
      <p role="status" className="flex items-center gap-3 font-semibold">
        <span className="size-3 animate-pulse rounded-full bg-amber" />
        {status === "SUBMITTED" ? "Waiting to start" : "Specialists are working"} <span className="num font-normal text-muted">{seconds}s</span>
      </p>
      <p className="mt-1 text-sm text-muted">The plan and each agent's result appear when the run finishes.</p>
      {onStart && seconds >= 4 && <Button className="mt-3" onClick={onStart}>Start now</Button>}
    </Card>
  );
}

/** Groups tasks into dependency waves, as the orchestrator runs them. */
function waves(execution: Execution) {
  const placed = new Set<string>();
  const out: Execution["tasks"][] = [];
  let rest = execution.tasks;
  while (rest.length) {
    const ready = rest.filter((t) => t.dependsOn.every((d) => placed.has(d)));
    const batch = ready.length ? ready : rest;
    out.push(batch);
    batch.forEach((t) => placed.add(t.taskKey));
    rest = rest.filter((t) => !batch.includes(t));
  }
  return out;
}

function Plan({ execution }: { execution: Execution }) {
  const runs = new Map(execution.agentRuns.map((r) => [r.taskId, r]));
  const total = execution.agentRuns.reduce(
    (sum, r) => ({
      ms: sum.ms + r.durationMs,
      tokens: sum.tokens + r.usage.inputTokens + r.usage.outputTokens,
      cost: sum.cost + r.usage.estimatedCostUsd,
    }),
    { ms: 0, tokens: 0, cost: 0 },
  );
  if (!execution.tasks.length) return null;
  return (
    <section aria-labelledby="plan">
      <h2 id="plan" className="mb-1 text-lg font-bold">Plan and specialists</h2>
      <p className="num mb-3 text-sm text-muted">
        {execution.agentRuns.length} agent runs · {total.ms} ms agent time · {total.tokens} LLM tokens · USD {total.cost.toFixed(4)}
      </p>
      <ol className="grid gap-3 md:grid-cols-2">
        {waves(execution).map((wave, i) => (
          <li key={i} className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Wave {i + 1}</p>
            {wave.map((t) => {
              const run = runs.get(t._id);
              return (
                <Card key={t._id} className="!p-4">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold">{words(t.agentType)}</p>
                    {run && <Chip tone={run.status === "SUCCEEDED" ? assessmentTone.COMPLIANT : assessmentTone.PARTIALLY_COMPLIANT}>{words(run.status)}</Chip>}
                  </div>
                  <p className="mt-1 text-sm text-muted">{t.description}</p>
                  {run && (
                    <p className="num mt-2 text-xs text-muted">
                      {run.usage.inputTokens + run.usage.outputTokens > 0
                        ? `${run.modelProvider} / ${run.modelName} · ${run.usage.inputTokens + run.usage.outputTokens} LLM tokens`
                        : "0 LLM tokens"} · {run.durationMs} ms
                    </p>
                  )}
                </Card>
              );
            })}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Leveling({ bids, vendors, findings }: { bids: Bid[]; vendors: Vendor[]; findings: Finding[] }) {
  const sorted = [...bids].sort((a, b) => Number(a.quotedTotal) - Number(b.quotedTotal));
  const sameCurrency = new Set(bids.map((b) => b.currency)).size === 1;
  const cents = (v: string) => Math.round(Number(v) * 100);

  // One row per check, built only from stored findings.
  const checks = new Map<string, Map<string, Finding>>();
  for (const f of findings) {
    const vendor = findingVendor(f, vendors);
    if (!vendor || !["TECHNICAL_COMPLIANCE", "DELIVERY_RISK", "VENDOR_QUALIFICATION"].includes(f.category)) continue;
    const label = f.category === "TECHNICAL_COMPLIANCE" ? f.subject.split(" — ")[0]! : words(f.category);
    if (!checks.has(label)) checks.set(label, new Map());
    checks.get(label)!.set(vendor._id, f);
  }

  const row = "border-t border-line px-4 py-3 align-top";
  return (
    <section aria-labelledby="leveling">
      <h2 id="leveling" className="mb-1 text-lg font-bold">Bid leveling</h2>
      <p className="mb-3 text-sm text-muted">Ordered by base price. Excluded scope is not priced, so the lowest base price may not be the lowest cost.</p>
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full min-w-[40rem] text-left text-sm [&_tr>:first-child]:sticky [&_tr>:first-child]:left-0 [&_tr>:first-child]:bg-white">
          <thead>
            <tr>
              <th scope="col" className="w-28 px-4 py-3 sm:w-44"><span className="sr-only">Check</span></th>
              {sorted.map((b) => (
                <th key={b._id} scope="col" className="px-4 py-3 font-bold">{vendorName(vendors.find((v) => v._id === b.vendorId)?.name ?? "Vendor")}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row" className={row}>Base price</th>
              {sorted.map((b) => (
                <td key={b._id} className={`${row} num`}>
                  <span className="font-semibold">{money(b.quotedTotal, b.currency)}</span>
                  {sameCurrency && (
                    <span className="block text-xs text-muted">
                      {cents(b.quotedTotal) === cents(sorted[0]!.quotedTotal) ? "Lowest base" : `+${money((cents(b.quotedTotal) - cents(sorted[0]!.quotedTotal)) / 100, b.currency)}`}
                    </span>
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className={row}>Exclusions</th>
              {sorted.map((b) => (
                <td key={b._id} className={row}>
                  {b.exclusions.length ? (
                    <ul className="space-y-1">{b.exclusions.map((e) => <li key={e} className="rounded bg-amber-100 px-2 py-0.5 text-amber-900">{e}</li>)}</ul>
                  ) : "None stated"}
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row" className={row}>Lead time</th>
              {sorted.map((b) => <td key={b._id} className={row}>{b.leadTimeWeeks ? `${b.leadTimeWeeks} weeks` : "Not stated"}</td>)}
            </tr>
            <tr>
              <th scope="row" className={row}>Terms</th>
              {sorted.map((b) => (
                <td key={b._id} className={row}>
                  {b.paymentTerms || <span className="text-amber-800">Payment terms missing</span>}
                  <span className="block text-xs text-muted">{b.validityDays ? `Valid ${b.validityDays} days` : "Validity missing"}</span>
                </td>
              ))}
            </tr>
            {[...checks].map(([label, byVendor]) => (
              <tr key={label}>
                <th scope="row" className={row}>{label}</th>
                {sorted.map((b) => {
                  const f = byVendor.get(b.vendorId);
                  return <td key={b._id} className={row}>{f ? <a href={`#f-${f._id}`}><AssessmentChip value={f.assessment} /></a> : <span className="text-muted">No finding</span>}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Findings({ findings, vendors, documents, onDownload }: { findings: Finding[]; vendors: Vendor[]; documents: ForgeDocument[]; onDownload: () => void }) {
  const [onlyReview, setOnlyReview] = useState(false);
  const review = findings.filter((f) => f.requiresHumanReview).length;
  const shown = onlyReview ? findings.filter((f) => f.requiresHumanReview) : findings;
  const open = useMutation({
    mutationFn: (documentId: string) => get<{ url: string }>(`/documents/${documentId}/download-url`),
    onSuccess: ({ url }) => window.location.assign(url),
  });

  return (
    <section aria-labelledby="findings">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="findings" className="text-lg font-bold">
          Findings <span className="num text-sm font-normal text-muted">{findings.length} total, {review} need human review</span>
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={onlyReview} onChange={(e) => setOnlyReview(e.target.checked)} /> Only items that need review
          </label>
          <Button variant="ghost" onClick={onDownload}>Download JSON</Button>
        </div>
      </div>
      <ErrorNote error={open.error} />
      {!shown.length && <Empty>No findings to show.</Empty>}
      <ul className="space-y-3">
        {shown.map((f) => (
          <li key={f._id} id={`f-${f._id}`} className="scroll-mt-4 rounded-xl border border-line bg-white p-4 target:border-accent target:ring-2 target:ring-accent/30">
            <div className="flex flex-wrap items-center gap-2">
              <SeverityChip severity={f.severity} />
              <AssessmentChip value={f.assessment} />
              {f.requiresHumanReview && <Chip tone="bg-amber text-ink">Needs human review</Chip>}
              <span className="ml-auto"><Confidence value={f.confidence} /></span>
            </div>
            <p className="mt-2 font-semibold">{readable(f.subject, vendors)}</p>
            <p className="text-sm">{readable(f.claim, vendors)}</p>
            {f.verificationStatus === "VERIFIED" && f.assessment !== "UNKNOWN" && <p className="mt-1 text-xs font-medium text-accent">Quote checked against the document</p>}
            {f.limitations.map((l) => <p key={l} className="mt-1 text-xs text-muted">Limitation: {l}</p>)}
            {f.evidenceRefs.length ? (
              <details className="mt-2">
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-accent">Sources ({f.evidenceRefs.length})</summary>
                <ul className="space-y-2">
                  {f.evidenceRefs.map((e, i) => (
                    <li key={i} className="rounded-lg bg-paper p-3 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium">
                          {documents.find((d) => d._id === e.documentId)?.name ?? "Document"}
                          <span className="font-normal text-muted">{e.page ? ` · page ${e.page}` : ""}{e.section && e.section !== `Page ${e.page}` ? ` · ${e.section}` : ""}</span>
                        </p>
                        <button type="button" className="min-h-11 text-sm font-semibold text-accent" onClick={() => open.mutate(e.documentId)}>Open file</button>
                      </div>
                      {sourceNote[e.sourceType] && <p className="text-xs text-muted">{sourceNote[e.sourceType]}</p>}
                      <blockquote className="border-l-2 border-accent pl-3 text-muted">{readable(e.excerpt, vendors)}</blockquote>
                    </li>
                  ))}
                </ul>
              </details>
            ) : (
              <p className="mt-2 text-xs font-medium text-amber-800">No source document. A person must check this.</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Decision({ objectiveId }: { objectiveId: string }) {
  const queryClient = useQueryClient();
  const [comments, setComments] = useState("");
  const [pending, setPending] = useState<"APPROVED" | "REJECTED" | "CHANGES_REQUESTED" | null>(null);
  const approvals = useQuery({ queryKey: ["approvals", objectiveId], queryFn: async () => (await get<Items<Approval>>("/approvals")).items.find((a) => a.objectiveId === objectiveId) ?? null });
  const reports = useQuery({ queryKey: ["reports", objectiveId], queryFn: () => get<Items<Report>>(`/objectives/${objectiveId}/reports`) });

  const decide = useMutation({
    mutationFn: () => post(`/approvals/${approvals.data!._id}/decision`, { decision: pending, ...(comments && { comments }) }),
    onSuccess: () => {
      setPending(null);
      return queryClient.invalidateQueries();
    },
  });
  const generate = useMutation({
    mutationFn: async () => {
      const report = await post<Report>(`/objectives/${objectiveId}/reports`);
      await downloadReport(report._id, report.version);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["reports", objectiveId] }),
  });
  const download = useMutation({ mutationFn: (r: Report) => downloadReport(r._id, r.version) });
  const approval = approvals.data;

  return (
    <section aria-labelledby="decision">
      <h2 id="decision" className="mb-3 text-lg font-bold">Your decision</h2>
      <Card className="space-y-3">
        <ErrorNote error={approvals.error ?? decide.error ?? generate.error ?? download.error} />
        {approval?.status === "PENDING" && (
          <>
            <p className="text-sm">Forge recommends, you decide. Nothing is awarded until a person records a decision.</p>
            <textarea className="field" rows={2} aria-label="Comment" placeholder="Comment (optional)" value={comments} onChange={(e) => setComments(e.target.value)} />
            {pending ? (
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm font-semibold">Record "{words(pending)}"? This cannot be undone.</p>
                <Button onClick={() => decide.mutate()} disabled={decide.isPending}>Confirm</Button>
                <Button variant="ghost" onClick={() => setPending(null)}>Cancel</Button>
              </div>
            ) : (
              <div className="flex flex-wrap gap-3">
                <Button onClick={() => setPending("APPROVED")}>Approve</Button>
                <Button variant="ghost" onClick={() => setPending("CHANGES_REQUESTED")}>Request changes</Button>
                <Button variant="danger" onClick={() => setPending("REJECTED")}>Reject</Button>
              </div>
            )}
          </>
        )}
        {approval && approval.status !== "PENDING" && (
          <p className="text-sm">
            <strong>{words(approval.status)}</strong> {when(approval.decidedAt)}
            {approval.comments && <span className="block text-muted">{approval.comments}</span>}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
          <Button variant="ghost" onClick={() => generate.mutate()} disabled={generate.isPending}>{generate.isPending ? "Building report..." : "Generate PDF report"}</Button>
          {reports.data?.items.map((r) => (
            <button key={r._id} type="button" className="min-h-11 text-sm font-semibold text-accent" onClick={() => download.mutate(r)}>Download v{r.version}</button>
          ))}
        </div>
      </Card>
    </section>
  );
}
