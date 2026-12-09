import type { Metadata } from "next";

/**
 * (public) route group — pages reachable WITHOUT any authentication
 * (marketing / legal / public info). This layout is intentionally minimal:
 * no auth guard, no providers beyond the root ones.
 */

export const metadata: Metadata = {
  title: {
    default: "GlobizHR",
    template: "%s | GlobizHR",
  },
  description: "GlobizHR — a complete HR management solution.",
};

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <div className="min-h-screen bg-slate-50 text-slate-800">{children}</div>;
}
