import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { del, get, post, uploadDocument } from "../api/client";
import type { AuditEntry, Bid, DocumentVersion, ForgeDocument, Items, Objective, Package, Vendor } from "../api/types";
import { Button, Card, Chip, Empty, ErrorNote, Field, Loading, PageTitle, assessmentTone } from "../components/ui";
import { day, money, vendorName, when, words } from "../lib";

const TABS = ["documents", "bids", "run", "audit"] as const;
const TAB_LABEL = { documents: "1. Documents", bids: "2. Vendors and bids", run: "3. Run agents", audit: "Audit log" };
const DOC_TYPES = ["TECHNICAL_SPECIFICATION", "BID_SUBMISSION", "DATASHEET", "SCHEDULE", "CERTIFICATE", "CLARIFICATION", "OTHER"];
const EXAMPLE =
  "Compare the switchgear bids against the technical specification. Flag commercial exclusions and technical deviations, assess delivery and schedule risk against the required on site date, and check vendor certification evidence.";

const useVendors = () => useQuery({ queryKey: ["vendors"], queryFn: () => get<Items<Vendor>>("/vendors") });

export function PackagePage() {
  const { projectId = "", packageId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t === params.get("tab")) ?? "documents";
  const pkg = useQuery({ queryKey: ["package", packageId], queryFn: () => get<Package>(`/packages/${packageId}`) });

  return (
    <>
      <p className="mb-2 text-sm"><Link to={`/projects/${projectId}`} className="text-accent">Back to packages</Link></p>
      <PageTitle title={pkg.data?.name ?? "Package"} sub={pkg.data && `${pkg.data.scope}. Required on site: ${day(pkg.data.requiredOnSiteDate)}`} />
      <ErrorNote error={pkg.error} />
      <div role="tablist" className="mb-6 flex flex-wrap gap-x-1 border-b border-line">
        {TABS.map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setParams({ tab: t })}
            className={`min-h-11 whitespace-nowrap border-b-2 px-2 text-sm font-semibold sm:px-4 ${tab === t ? "border-accent text-accent" : "border-transparent text-muted"}`}>
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>
      {tab === "documents" && <Documents projectId={projectId} packageId={packageId} />}
      {tab === "bids" && <Bids projectId={projectId} packageId={packageId} currency={pkg.data?.currency ?? "USD"} />}
      {tab === "run" && <Run projectId={projectId} packageId={packageId} />}
      {tab === "audit" && <Audit projectId={projectId} />}
    </>
  );
}

type Ids = { projectId: string; packageId: string };

function useDocuments(projectId: string, packageId: string) {
  return useQuery({
    queryKey: ["documents", projectId, packageId],
    queryFn: async () => (await get<Items<ForgeDocument>>(`/projects/${projectId}/documents`)).items.filter((d) => !d.packageId || d.packageId === packageId),
  });
}

function Documents({ projectId, packageId }: Ids) {
  const queryClient = useQueryClient();
  const vendors = useVendors();
  const documents = useDocuments(projectId, packageId);
  const [type, setType] = useState(DOC_TYPES[0]!);
  const [vendorId, setVendorId] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [picker, setPicker] = useState(0); // a new key empties the file input
  const needsVendor = ["BID_SUBMISSION", "DATASHEET", "CERTIFICATE"].includes(type);

  const upload = useMutation({
    mutationFn: async () => {
      setLog([]);
      for (const file of files) {
        const res = await uploadDocument(projectId, file, { documentType: type, packageId, ...(needsVendor && { vendorId }) });
        const note = res.error ?? res.warnings?.join(", ");
        setLog((l) => [...l, `${file.name}: ${words(res.processingStatus)}${note ? ` (${note})` : ""}`]);
      }
    },
    // Clear the chosen files so they cannot be sent again under another type or vendor.
    onSuccess: () => {
      setFiles([]);
      setPicker((n) => n + 1);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["documents", projectId] }),
  });

  return (
    <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
      <Card className="self-start">
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); upload.mutate(); }}>
          <Field label="Document type">
            <select className="field" value={type} onChange={(e) => setType(e.target.value)}>
              {DOC_TYPES.map((t) => <option key={t} value={t}>{words(t)}</option>)}
            </select>
          </Field>
          {needsVendor && (
            <Field label="Vendor">
              <select className="field" required value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                <option value="">Choose a vendor</option>
                {vendors.data?.items.map((v) => <option key={v._id} value={v._id}>{v.name}</option>)}
              </select>
              {vendors.data?.items.length === 0 && <span className="mt-1 block text-xs text-muted">Add vendors in step 2 first.</span>}
            </Field>
          )}
          <Field label="Files (PDF, DOCX, XLSX, CSV, TXT)">
            <input key={picker} className="field" type="file" multiple required accept=".pdf,.docx,.xlsx,.csv,.txt" onChange={(e) => setFiles([...(e.target.files ?? [])])} />
          </Field>
          <ErrorNote error={upload.error} />
          <Button type="submit" className="w-full" disabled={upload.isPending}>{upload.isPending ? "Uploading and reading..." : "Upload"}</Button>
          <ul aria-live="polite" className="space-y-1 text-xs text-muted">{log.map((l) => <li key={l}>{l}</li>)}</ul>
        </form>
      </Card>
      <div>
        <ErrorNote error={documents.error} />
        {documents.isPending && <Loading />}
        {documents.data?.length === 0 && <Empty>Upload the technical specification first, then each vendor's bid.</Empty>}
        <ul className="space-y-2">
          {documents.data?.map((d) => <DocumentRow key={d._id} doc={d} vendor={vendors.data?.items.find((v) => v._id === d.vendorId)?.name} />)}
        </ul>
      </div>
    </div>
  );
}

function DocumentRow({ doc, vendor }: { doc: ForgeDocument; vendor?: string }) {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const versions = useQuery({ queryKey: ["versions", doc._id], queryFn: () => get<Items<DocumentVersion>>(`/documents/${doc._id}/versions`) });
  const latest = versions.data?.items[0];
  const open = useMutation({
    mutationFn: () => get<{ url: string }>(`/documents/${doc._id}/download-url`),
    onSuccess: ({ url }) => window.location.assign(url),
  });
  const remove = useMutation({
    mutationFn: () => del(`/documents/${doc._id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["documents"] }),
  });
  const tone = latest?.processingStatus === "READY" ? assessmentTone.COMPLIANT : latest?.processingStatus === "FAILED" ? assessmentTone.NON_COMPLIANT : assessmentTone.PARTIALLY_COMPLIANT;
  const action = "min-h-11 px-1 text-sm font-semibold";

  return (
    <li className="rounded-lg border border-line bg-white px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-words font-medium">{doc.name}</span>
        <span className="flex flex-wrap items-center gap-2 text-muted">
          {latest && <Chip tone={tone}>{words(latest.processingStatus)}</Chip>}
          <Chip>{words(doc.documentType)}</Chip>
        </span>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted">{[vendor, when(doc.createdAt)].filter(Boolean).join(" · ")}</span>
        {confirming ? (
          <span className="flex flex-wrap items-center gap-3">
            <span>Delete this file? Earlier runs that cite it will no longer open it.</span>
            <button type="button" className={`${action} text-red-700`} disabled={remove.isPending} onClick={() => remove.mutate()}>Yes, delete</button>
            <button type="button" className={`${action} text-muted`} onClick={() => setConfirming(false)}>Keep</button>
          </span>
        ) : (
          <span className="flex gap-3">
            <button type="button" className={`${action} text-accent`} aria-label={`Open ${doc.name}`} onClick={() => open.mutate()}>Open</button>
            <button type="button" className={`${action} text-red-700`} aria-label={`Delete ${doc.name}`} onClick={() => setConfirming(true)}>Delete</button>
          </span>
        )}
      </div>
      {latest?.errorMessage && <p className="text-xs text-red-800">{latest.errorMessage}</p>}
      <ErrorNote error={versions.error ?? open.error ?? remove.error} />
    </li>
  );
}

function Bids({ projectId, packageId, currency }: Ids & { currency: string }) {
  const queryClient = useQueryClient();
  const vendors = useVendors();
  const documents = useDocuments(projectId, packageId);
  const bids = useQuery({ queryKey: ["bids", packageId], queryFn: () => get<Items<Bid>>(`/packages/${packageId}/bids`) });
  const [rows, setRows] = useState([0]);

  const addVendor = useMutation({
    mutationFn: (name: string) => post("/vendors", { name }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["vendors"] }),
  });
  const addBid = useMutation({
    mutationFn: (body: object) => post(`/packages/${packageId}/bids`, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["bids", packageId] }),
  });

  function submitVendor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    addVendor.mutate(String(new FormData(form).get("name")), { onSuccess: () => form.reset() });
  }

  function submitBid(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const text = (k: string) => String(data.get(k) ?? "").trim();
    const list = (k: string) => text(k).split("\n").map((s) => s.trim()).filter(Boolean);
    const vendorId = text("vendorId");
    addBid.mutate(
      {
        vendorId,
        currency,
        documentVersionIds: (documents.data ?? []).filter((d) => d.vendorId === vendorId && d.documentType === "BID_SUBMISSION" && d.currentVersionId).map((d) => d.currentVersionId),
        ...(text("paymentTerms") && { paymentTerms: text("paymentTerms") }),
        ...(text("validityDays") && { validityDays: Number(text("validityDays")) }),
        ...(text("leadTimeWeeks") && { leadTimeWeeks: Number(text("leadTimeWeeks")) }),
        exclusions: list("exclusions"),
        assumptions: list("assumptions"),
        lineItems: rows.map((r) => ({ description: text(`d${r}`), quantity: text(`q${r}`), unitPrice: text(`p${r}`) })),
      },
      { onSuccess: () => { form.reset(); setRows([0]); } },
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-6">
        <Card>
          <h2 className="mb-3 font-bold">Add a bid</h2>
          <form className="space-y-3" onSubmit={submitBid}>
            <div className="grid gap-3 sm:grid-cols-4">
              <div className="sm:col-span-4">
                <Field label="Vendor">
                  <select className="field" name="vendorId" required>
                    <option value="">Choose a vendor</option>
                    {vendors.data?.items.map((v) => <option key={v._id} value={v._id}>{v.name}</option>)}
                  </select>
                </Field>
              </div>
              <div className="sm:col-span-2"><Field label="Payment terms"><input className="field" name="paymentTerms" /></Field></div>
              <Field label="Valid (days)"><input className="field" type="number" min={1} name="validityDays" /></Field>
              <Field label="Lead time (weeks)"><input className="field" type="number" min={1} name="leadTimeWeeks" /></Field>
            </div>
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Line items ({currency})</legend>
              {rows.map((r) => (
                <div key={r} className="grid grid-cols-[1fr_4rem_7rem] gap-2">
                  <input className="field" name={`d${r}`} aria-label="Description" placeholder="Description" required />
                  <input className="field" name={`q${r}`} aria-label="Quantity" placeholder="Qty" required pattern="\d+(\.\d+)?" />
                  <input className="field" name={`p${r}`} aria-label="Unit price" placeholder="Unit price" required pattern="\d+(\.\d+)?" />
                </div>
              ))}
              <Button variant="ghost" onClick={() => setRows((x) => [...x, x.length])}>Add line</Button>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Exclusions (one per line)"><textarea className="field" name="exclusions" rows={3} /></Field>
              <Field label="Assumptions (one per line)"><textarea className="field" name="assumptions" rows={3} /></Field>
            </div>
            <ErrorNote error={addBid.error} />
            <Button type="submit" disabled={addBid.isPending}>Save bid</Button>
          </form>
        </Card>
        <ErrorNote error={bids.error} />
        {bids.data?.items.length === 0 && <Empty>No bids recorded for this package.</Empty>}
        <ul className="space-y-2">
          {bids.data?.items.map((b) => (
            <li key={b._id} className="rounded-lg border border-line bg-white px-4 py-3 text-sm">
              <div className="flex justify-between gap-3">
                <span className="font-bold">{vendorName(vendors.data?.items.find((v) => v._id === b.vendorId)?.name ?? "Vendor")}</span>
                <span className="num font-semibold">{money(b.quotedTotal, b.currency)}</span>
              </div>
              <p className="text-muted">
                Lead time {b.leadTimeWeeks ? `${b.leadTimeWeeks} weeks` : "not stated"}. Exclusions: {b.exclusions.join(", ") || "none stated"}.
              </p>
            </li>
          ))}
        </ul>
      </div>
      <Card className="order-first self-start lg:order-none">
        <h2 className="mb-3 font-bold">Vendors</h2>
        <form className="flex gap-2" onSubmit={submitVendor}>
          <input className="field" name="name" aria-label="Vendor name" placeholder="Vendor name" required />
          <Button type="submit" disabled={addVendor.isPending}>Add</Button>
        </form>
        <ErrorNote error={addVendor.error ?? vendors.error} />
        <ul className="mt-3 divide-y divide-line text-sm">
          {vendors.data?.items.map((v) => <li key={v._id} className="py-2">{v.name}</li>)}
        </ul>
      </Card>
    </div>
  );
}

function Run({ projectId, packageId }: Ids) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [request, setRequest] = useState(EXAMPLE);
  const [title, setTitle] = useState("Level the bids");
  const objectives = useQuery({
    queryKey: ["objectives", projectId, packageId],
    queryFn: async () => (await get<Items<Objective>>(`/projects/${projectId}/objectives`)).items.filter((o) => o.packageId === packageId),
  });

  const start = useMutation({
    mutationFn: () => post<Objective>("/objectives", { projectId, packageId, title, rawRequest: request }),
    onSuccess: (objective) => {
      // Execution is one long request. Fire it and let the run page poll for status.
      queryClient
        .fetchQuery({ queryKey: ["execute", objective._id], queryFn: () => post(`/objectives/${objective._id}/execute`), retry: false, staleTime: Infinity })
        .catch(() => undefined);
      navigate(`/runs/${objective._id}`);
    },
  });

  return (
    <div className="space-y-6">
      <Card>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); start.mutate(); }}>
          <Field label="Title"><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} required minLength={3} /></Field>
          <Field label="Describe the job in plain English">
            <textarea className="field" rows={4} value={request} onChange={(e) => setRequest(e.target.value)} required minLength={10} />
          </Field>
          <p className="text-xs text-muted">Words like delivery, schedule, vendor or certification decide which specialists join the plan.</p>
          <ErrorNote error={start.error} />
          <Button type="submit" disabled={start.isPending}>{start.isPending ? "Starting..." : "Run specialists"}</Button>
        </form>
      </Card>
      <ErrorNote error={objectives.error} />
      {!!objectives.data?.length && (
        <section>
          <h2 className="mb-2 font-bold">Earlier runs</h2>
          <ul className="space-y-2">
            {objectives.data.map((o) => (
              <li key={o._id}>
                <Link to={`/runs/${o._id}`} className="flex justify-between gap-3 rounded-lg border border-line bg-white px-4 py-3 text-sm hover:border-accent">
                  <span className="font-medium">{o.title}</span>
                  <span className="flex gap-3 text-muted">{when(o.createdAt)}<Chip>{words(o.status)}</Chip></span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Audit({ projectId }: { projectId: string }) {
  const audit = useQuery({ queryKey: ["audit", projectId], queryFn: () => get<Items<AuditEntry>>(`/audit-logs?projectId=${projectId}&limit=100`) });
  return (
    <>
      <ErrorNote error={audit.error} />
      {audit.isPending && <Loading />}
      {audit.data?.items.length === 0 && <Empty>No actions recorded yet.</Empty>}
      <ol className="divide-y divide-line rounded-xl border border-line bg-white text-sm">
        {audit.data?.items.map((a) => (
          <li key={a._id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
            <span className="font-medium">{words(a.action)}</span>
            <span className="text-muted">{words(a.actorType)} · {when(a.createdAt)}</span>
          </li>
        ))}
      </ol>
    </>
  );
}
