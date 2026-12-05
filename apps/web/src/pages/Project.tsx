import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { get, post } from "../api/client";
import type { Items, Package, Project } from "../api/types";
import { Button, Card, Chip, Empty, ErrorNote, Field, Loading, PageTitle } from "../components/ui";
import { day, words } from "../lib";

export function ProjectPage() {
  const { projectId } = useParams();
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const project = useQuery({ queryKey: ["project", projectId], queryFn: () => get<Project>(`/projects/${projectId}`) });
  const packages = useQuery({ queryKey: ["packages", projectId], queryFn: () => get<Items<Package>>(`/projects/${projectId}/packages`) });
  const create = useMutation({
    mutationFn: (body: object) => post(`/projects/${projectId}/packages`, body),
    onSuccess: () => {
      setOpen(false);
      return queryClient.invalidateQueries({ queryKey: ["packages", projectId] });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    create.mutate({
      name: f.name,
      scope: f.scope,
      currency: f.currency,
      ...(f.onSite && { requiredOnSiteDate: `${f.onSite}T00:00:00.000Z` }),
      evaluationCriteria: [{ key: "price", weight: 0.4 }, { key: "technical", weight: 0.4 }, { key: "delivery", weight: 0.2 }],
    });
  }

  return (
    <>
      <p className="mb-2 text-sm"><Link to="/projects" className="text-accent">Projects</Link></p>
      <PageTitle title={project.data?.name ?? "Project"} sub="Procurement packages" actions={<Button onClick={() => setOpen(!open)}>{open ? "Close" : "New package"}</Button>} />
      {open && (
        <Card className="mb-6">
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
            <Field label="Package name"><input className="field" name="name" required placeholder="480 V Main Switchgear" /></Field>
            <Field label="Currency"><input className="field" name="currency" required defaultValue="USD" pattern="[A-Z]{3}" /></Field>
            <Field label="Required on site"><input className="field" type="date" name="onSite" /></Field>
            <Field label="Scope"><input className="field" name="scope" required /></Field>
            <ErrorNote error={create.error} />
            <Button type="submit" className="justify-self-start" disabled={create.isPending}>Create package</Button>
          </form>
        </Card>
      )}
      <ErrorNote error={project.error ?? packages.error} />
      {packages.isPending && <Loading />}
      {packages.data?.items.length === 0 && <Empty>No packages yet. A package is one thing you are buying, such as a switchgear lineup.</Empty>}
      <ul className="space-y-3">
        {packages.data?.items.map((p) => (
          <li key={p._id}>
            <Link to={`/projects/${projectId}/packages/${p._id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white p-5 hover:border-accent">
              <div>
                <p className="font-bold">{p.name}</p>
                <p className="text-sm text-muted">{p.scope}</p>
              </div>
              <div className="flex items-center gap-3 text-sm text-muted">
                <span>On site: {day(p.requiredOnSiteDate)}</span>
                <Chip>{words(p.status)}</Chip>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
