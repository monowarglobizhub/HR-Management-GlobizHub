import ModuleGate from "@/components/ModuleGate";

// v3.21.0: plan gate for the Finance dashboard. Every finance API call hits
// /payroll/* (finance-summary, bonuses, register-4sheet-xlsx), which the
// backend ModuleEntitlementGuard enforces under the "payroll" plan module
// (ROUTE_MODULE_MAP in module-registry.ts) — so the UI gate uses the same
// "payroll" key as the payroll admin page (payroll/admin/layout.tsx).
// Gating on "reports" instead would let plans with reports ON + payroll OFF
// (e.g. PLAN_FREE) open a page whose every API call 403s. Renders an upgrade
// prompt instead of the page when the module is not part of the tenant's plan.
export default function FinanceModuleLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ModuleGate moduleKey="payroll">{children}</ModuleGate>;
}
