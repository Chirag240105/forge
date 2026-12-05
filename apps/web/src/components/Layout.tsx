import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, Outlet, useNavigate } from "react-router";
import { get, session } from "../api/client";

export function Layout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: () => get<{ displayName: string; role: string }>("/auth/me"), enabled: !!session.token });

  if (!session.token) return <Navigate to="/login" replace />;

  return (
    <>
      <nav className="border-b border-line bg-ink text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
          <Link to="/projects" className="text-lg font-bold tracking-tight">
            Forge<span className="text-amber">.</span>
            <span className="ml-3 hidden text-xs font-normal text-white/60 sm:inline">Procurement intelligence for construction</span>
          </Link>
          <div className="flex items-center gap-3 text-sm">
            <span className="text-white/70">{me.data?.displayName}</span>
            <button
              type="button"
              className="min-h-11 rounded-lg px-3 hover:bg-white/10"
              onClick={() => {
                session.clear();
                queryClient.clear();
                navigate("/login");
              }}
            >
              Sign out
            </button>
          </div>
        </div>
      </nav>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </>
  );
}
