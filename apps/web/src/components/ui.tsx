import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Assessment, Severity } from "../api/types";
import { words } from "../lib";

export function Button({ variant = "primary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" }) {
  const styles = {
    primary: "bg-accent text-white hover:bg-accent-strong",
    ghost: "border border-line bg-white hover:border-accent",
    danger: "border border-red-200 bg-white text-red-700 hover:bg-red-50",
  }[variant];
  return (
    <button
      type="button"
      className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${className}`}
      {...props}
    />
  );
}

export const Card = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <section className={`rounded-xl border border-line bg-white p-5 ${className}`}>{children}</section>
);

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block text-sm">
    <span className="mb-1 block font-medium">{label}</span>
    {children}
  </label>
);

export function PageTitle({ title, sub, actions }: { title: string; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      {actions}
    </header>
  );
}

export const ErrorNote = ({ error }: { error: unknown }) =>
  error ? (
    <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
      {error instanceof Error ? error.message : String(error)}
    </p>
  ) : null;

export const Loading = ({ label = "Loading" }: { label?: string }) => (
  <p role="status" className="animate-pulse py-6 text-sm text-muted">{label}...</p>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl border border-dashed border-line px-5 py-8 text-center text-sm text-muted">{children}</p>
);

export const Chip = ({ children, tone = "bg-slate-100 text-slate-700" }: { children: ReactNode; tone?: string }) => (
  <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${tone}`}>{children}</span>
);

const severityTone: Record<Severity, string> = {
  CRITICAL: "bg-red-600 text-white",
  HIGH: "bg-red-100 text-red-800",
  MEDIUM: "bg-amber-100 text-amber-900",
  LOW: "bg-sky-100 text-sky-800",
  INFO: "bg-slate-100 text-slate-600",
};
export const SeverityChip = ({ severity }: { severity: Severity }) => <Chip tone={severityTone[severity]}>{words(severity)}</Chip>;

export const assessmentTone: Record<Assessment, string> = {
  COMPLIANT: "bg-emerald-100 text-emerald-800",
  NON_COMPLIANT: "bg-red-100 text-red-800",
  PARTIALLY_COMPLIANT: "bg-amber-100 text-amber-900",
  UNKNOWN: "bg-slate-200 text-slate-700",
  NOT_APPLICABLE: "bg-slate-100 text-slate-500",
};
export const AssessmentChip = ({ value }: { value: Assessment }) => <Chip tone={assessmentTone[value]}>{words(value)}</Chip>;

export function Confidence({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <span className="inline-flex items-center gap-2 text-xs text-muted">
      <span role="meter" aria-label="Confidence" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-1.5 w-20 overflow-hidden rounded-full bg-line">
        <span className={`block h-full ${pct >= 80 ? "bg-accent" : "bg-amber"}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="num">{pct}% confidence</span>
    </span>
  );
}
