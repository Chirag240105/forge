import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { Layout } from "./components/Layout";
import "./index.css";
import { Landing } from "./pages/Landing";
import { Login } from "./pages/Login";
import { PackagePage } from "./pages/Package";
import { ProjectPage } from "./pages/Project";
import { Projects } from "./pages/Projects";
import { RunPage } from "./pages/Run";

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/signin" element={<Login initialMode="login" />} />
          <Route path="/signup" element={<Login initialMode="register" />} />
          <Route path="/login" element={<Login initialMode="login" />} />
          <Route element={<Layout />}>
            <Route path="/dashboard" element={<Projects />} />
            <Route path="/projects" element={<Projects />} />
            <Route path="/projects/:projectId" element={<ProjectPage />} />
            <Route path="/projects/:projectId/packages/:packageId" element={<PackagePage />} />
            <Route path="/runs/:objectiveId" element={<RunPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
