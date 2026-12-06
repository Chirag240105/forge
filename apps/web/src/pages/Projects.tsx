import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { get, post } from "../api/client";
import type { Items, Project } from "../api/types";
import { Button, Card, Empty, ErrorNote, Field, Loading, PageTitle } from "../components/ui";

export function Projects() {
  const [open, setOpen] = useState(false);
  const [intakeText, setIntakeText] = useState("");
  const [listening, setListening] = useState(false);
  const queryClient = useQueryClient();
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => get<Items<Project>>("/projects?limit=100") });
  const intake = useMutation({
    mutationFn: (input: string) =>
      post<{
        extracted: { packageName: string; packageType: string; clarificationQuestions: string[] };
        draftProjectId: string | null;
        draftPackageId: string | null;
      }>("/intake/parse", { input, createDraft: true }),
    onSuccess: () => {
      setIntakeText("");
      return queryClient.invalidateQueries({ queryKey: ["projects"] });
    },
  });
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

  function startVoice() {
    const SpeechRec = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition
      ?? (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition;
    if (!SpeechRec) return;
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.onstart = () => setListening(true);
    rec.onend = () => setListening(false);
    rec.onresult = (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      const transcript = e.results[0]?.[0]?.transcript ?? "";
      if (transcript) setIntakeText((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.start();
  }

  return (
    <>
      <PageTitle title="Projects" sub="Pick a project to work on its procurement packages." actions={<Button onClick={() => setOpen(!open)}>{open ? "Close" : "New project"}</Button>} />
      <Card className="mb-6">
        <p className="text-sm font-semibold">Conversational & Voice Intake</p>
        <p className="mt-1 text-xs text-muted">Describe your procurement need in plain English or use your microphone to draft a project and package.</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            className="field flex-1"
            value={intakeText}
            onChange={(e) => setIntakeText(e.target.value)}
            placeholder="e.g. I need a 480V LV switchgear package for our Orion data-center project..."
          />
          <Button type="button" onClick={startVoice} disabled={listening}>
            {listening ? "Listening..." : "Voice"}
          </Button>
          <Button type="button" onClick={() => intake.mutate(intakeText)} disabled={intake.isPending || intakeText.trim().length < 5}>
            {intake.isPending ? "Drafting..." : "Create draft"}
          </Button>
        </div>
        <ErrorNote error={intake.error} />
        {intake.data && (
          <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs">
            <p className="font-semibold">Drafted {intake.data.extracted.packageName} ({intake.data.extracted.packageType})</p>
            {intake.data.extracted.clarificationQuestions.length > 0 && (
              <p className="mt-1 text-muted">Next: {intake.data.extracted.clarificationQuestions.join(" ")}</p>
            )}
          </div>
        )}
      </Card>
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
