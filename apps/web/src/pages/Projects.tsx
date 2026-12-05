import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { get, post } from "../api/client";
import type { Items, Project } from "../api/types";
import { Button, Card, Empty, ErrorNote, Field, Loading, PageTitle } from "../components/ui";

export function Projects() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => get<Items<Project>>("/projects?limit=100") });
  const create = useMutation({
    mutationFn: (body: object) => post<Project>("/projects", body),
    onSuccess: () => {
      setOpen(false);
      return queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    create.mutate(Object.fromEntries(new FormData(event.currentTarget)));
  }

  return (
    <>
      <PageTitle title="Projects" sub="Pick a project to work on its procurement packages." actions={<Button onClick={() => setOpen(!open)}>{open ? "Close" : "New project"}</Button>} />
      {open && (
        <Card className="mb-6">
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
            <Field label="Project name"><input className="field" name="name" required /></Field>
            <Field label="Code"><input className="field" name="code" required pattern="[A-Za-z0-9_\-]+" placeholder="ALPHA-DH1" /></Field>
            <div className="sm:col-span-2"><Field label="Description"><input className="field" name="description" /></Field></div>
            <ErrorNote error={create.error} />
            <Button type="submit" className="justify-self-start" disabled={create.isPending}>Create project</Button>
          </form>
        </Card>
      )}
      <ErrorNote error={projects.error} />
      {projects.isPending && <Loading />}
      {projects.data?.items.length === 0 && <Empty>No projects yet. Create one to start comparing bids.</Empty>}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {projects.data?.items.map((p) => (
          <li key={p._id}>
            <Link to={`/projects/${p._id}`} className="block h-full rounded-xl border border-line bg-white p-5 transition-colors hover:border-accent">
              <p className="text-xs font-semibold text-accent">{p.code}</p>
              <p className="mt-1 font-bold">{p.name}</p>
              <p className="mt-1 text-sm text-muted">{p.description || "No description"}</p>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}
