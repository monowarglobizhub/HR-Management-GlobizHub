import ModuleGate from "@/components/ModuleGate";

// v3.14.0: plan gate — renders an upgrade prompt instead of the page when
// the "recruitment" module is not part of the tenant's plan. Additive wrapper only;
// page internals are untouched. Key mirrors src/lib/plan-modules.ts and the
// backend module registry exactly.
export default function RecruitmentModuleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ModuleGate moduleKey="recruitment">{children}</ModuleGate>;
}
