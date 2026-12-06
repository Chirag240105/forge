import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { post, session } from "../api/client";
import { Button, Card, ErrorNote, Field } from "../components/ui";

export function Login({ initialMode = "login" }: { initialMode?: "login" | "register" }) {
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const auth = useMutation({
    mutationFn: (form: Record<string, string>) => {
      if (mode === "login") return post<{ accessToken: string }>("/auth/login", { email: form.email, password: form.password });
      const organizationSlug = form.organizationName!.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
      return post<{ accessToken: string }>("/auth/register", { ...form, organizationSlug });
    },
    onSuccess: ({ accessToken }) => {
      queryClient.clear();
      session.set(accessToken);
      navigate("/dashboard");
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    auth.mutate(Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>);
  }

  return (
    <main className="grid min-h-screen md:grid-cols-2">
      <div className="flex flex-col justify-center bg-ink px-8 py-12 text-white md:px-14">
        <p className="text-2xl font-bold">Forge<span className="text-amber">.</span></p>
        <h1 className="mt-6 max-w-md text-3xl font-bold leading-tight md:text-4xl">Level bids and catch deviations before you award.</h1>
        <p className="mt-4 max-w-md text-white/70">
          Specialist agents compare supplier bids with your specification and schedule. Every finding points to a source, carries a
          confidence score, and waits for a person to decide.
        </p>
      </div>
      <div className="flex items-center justify-center px-4 py-12">
        <Card className="w-full max-w-sm">
          <h2 className="text-lg font-bold">{mode === "login" ? "Sign in" : "Create your organisation"}</h2>
          <form className="mt-4 space-y-3" onSubmit={submit}>
            {mode === "register" && (
              <>
                <Field label="Organisation name"><input className="field" name="organizationName" required minLength={2} /></Field>
                <Field label="Your name"><input className="field" name="displayName" required minLength={2} autoComplete="name" /></Field>
              </>
            )}
            <Field label="Work email"><input className="field" type="email" name="email" required autoComplete="email" /></Field>
            <Field label="Password">
              <input className="field" type="password" name="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} />
            </Field>
            <ErrorNote error={auth.error} />
            <Button type="submit" className="w-full" disabled={auth.isPending}>
              {auth.isPending ? "Working..." : mode === "login" ? "Sign in" : "Create organisation"}
            </Button>
          </form>
          <button type="button" className="mt-3 min-h-11 text-sm font-medium text-accent" onClick={() => { auth.reset(); setMode(mode === "login" ? "register" : "login"); }}>
            {mode === "login" ? "New here? Create an organisation" : "Have an account? Sign in"}
          </button>
        </Card>
      </div>
    </main>
  );
}
