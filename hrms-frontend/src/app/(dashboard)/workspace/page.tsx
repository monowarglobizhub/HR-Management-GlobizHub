import { redirect } from "next/navigation";

// /workspace has no standalone view of its own — the workspace shell only
// renders concrete pages (dashboard, attendance, ...). Land anyone typing the
// bare /workspace URL on the dashboard instead of a 404 (orphan-route sweep).
export default function WorkspaceIndexRedirect() {
  redirect("/workspace/dashboard");
}
