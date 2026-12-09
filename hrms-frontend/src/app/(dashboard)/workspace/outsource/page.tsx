"use client";

// src/app/(dashboard)/workspace/outsource/page.tsx
// OUTSOURCE MODULE — HR agencies can manage client companies and outsource
// (place) their own employees to work at those clients, with billing rates.

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/lib/api";
import { organizationApi } from "@/lib/api/organization";
import { SectionCard } from "@/components/ui/kit";
import { DonutChart, HBars } from "@/components/ui/charts";
import {
  Building2,
  Users,
  Plus,
  Loader2,
  Briefcase,
  IndianRupee,
  X,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";

const inputCls =
  "w-full px-3 py-2 rounded-lg bg-background border border-border text-sm text-foreground focus:outline-none focus:border-primary";

export default function OutsourcePage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"clients" | "placements">("clients");

  // ----- Clients form state -----
  const [showClientForm, setShowClientForm] = useState(false);
  const [clientForm, setClientForm] = useState<any>({
    name: "", contactPerson: "", email: "", phone: "", address: "", gstin: "", industry: "",
  });

  // ----- Placement form state -----
  const [showPlacementForm, setShowPlacementForm] = useState(false);
  const [placementForm, setPlacementForm] = useState<any>({
    clientId: "", employeeId: "", roleAtClient: "", startDate: "", billingRate: "", billingType: "MONTHLY", notes: "",
  });
  const [notice, setNotice] = useState<{ ok: boolean; msg: string } | null>(null);

  const { data: clients = [], isLoading: clientsLoading } = useQuery({
    queryKey: ["outsourceClients"],
    queryFn: async () => (await api.get("/outsource/clients")).data,
  });
  const { data: placements = [], isLoading: placementsLoading } = useQuery({
    queryKey: ["outsourcePlacements"],
    queryFn: async () => (await api.get("/outsource/placements")).data,
  });
  const { data: stats } = useQuery({
    queryKey: ["outsourceStats"],
    queryFn: async () => (await api.get("/outsource/stats")).data,
  });
  const { data: employees = [] } = useQuery({
    queryKey: ["employeesForOutsource"],
    queryFn: async () => {
      const res = await api.get("/employees");
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["outsourceClients"] });
    queryClient.invalidateQueries({ queryKey: ["outsourcePlacements"] });
    queryClient.invalidateQueries({ queryKey: ["outsourceStats"] });
  };

  const createClientMutation = useMutation({
    mutationFn: (data: any) => api.post("/outsource/clients", data),
    onSuccess: () => {
      invalidate();
      setShowClientForm(false);
      setClientForm({ name: "", contactPerson: "", email: "", phone: "", address: "", gstin: "", industry: "" });
      setNotice({ ok: true, msg: "Client company added." });
    },
    onError: (e: any) => setNotice({ ok: false, msg: e.response?.data?.message || "Failed to add client" }),
  });

  const deleteClientMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/outsource/clients/${id}`),
    onSuccess: invalidate,
    onError: (e: any) => setNotice({ ok: false, msg: e.response?.data?.message || "Failed to delete client" }),
  });

  const createPlacementMutation = useMutation({
    mutationFn: (data: any) => api.post("/outsource/placements", data),
    onSuccess: () => {
      invalidate();
      setShowPlacementForm(false);
      setPlacementForm({ clientId: "", employeeId: "", roleAtClient: "", startDate: "", billingRate: "", billingType: "MONTHLY", notes: "" });
      setNotice({ ok: true, msg: "Employee outsourced to client successfully." });
    },
    onError: (e: any) => setNotice({ ok: false, msg: e.response?.data?.message || "Failed to create placement" }),
  });

  const endPlacementMutation = useMutation({
    mutationFn: (id: string) => api.post(`/outsource/placements/${id}/end`, {}),
    onSuccess: () => {
      invalidate();
      setNotice({ ok: true, msg: "Placement ended." });
    },
    onError: (e: any) => setNotice({ ok: false, msg: e.response?.data?.message || "Failed to end placement" }),
  });

  const clientName = (id: string) => clients.find((c: any) => c.id === id)?.name || "—";
  const activePlacements = useMemo(() => placements.filter((p: any) => p.status === "ACTIVE"), [placements]);

  // v3.14.0: placement visuals derived from the already-loaded placements/clients
  const placementsByClient = useMemo(() => {
    const m = new Map<string, number>();
    placements.forEach((p: any) => {
      const name = p.client?.name || "—";
      m.set(name, (m.get(name) || 0) + 1);
    });
    return Array.from(m.entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [placements]);

  const placementsByStatus = useMemo(() => {
    const active = placements.filter((p: any) => p.status === "ACTIVE").length;
    const ended = placements.length - active;
    return [
      { label: "active", value: active },
      { label: "ended", value: ended },
    ].filter((d) => d.value > 0);
  }, [placements]);

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground flex items-center">
            <Briefcase className="w-7 h-7 md:w-8 md:h-8 mr-3 text-primary" /> Outsource
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Deploy your employees to client companies as an HR staffing agency — manage clients, placements and billing.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { setTab("clients"); setShowClientForm(true); setShowPlacementForm(false); }}
            className="px-3 py-2 text-xs font-medium rounded-lg bg-card border border-border text-foreground hover:bg-muted"
          >
            <Plus className="inline w-3.5 h-3.5 mr-1" /> New Client
          </button>
          <button
            onClick={() => { setTab("placements"); setShowPlacementForm(true); setShowClientForm(false); }}
            className="px-3 py-2 text-xs font-medium rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            <Plus className="inline w-3.5 h-3.5 mr-1" /> Outsource Employee
          </button>
        </div>
      </div>

      {notice && (
        <div className={`p-3 rounded-lg text-xs flex items-center gap-2 border ${notice.ok ? "bg-status-green/10 text-status-green border-status-green/25" : "bg-destructive/10 text-destructive border-destructive/25"}`}>
          {notice.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
          {notice.msg}
          <button onClick={() => setNotice(null)} className="ml-auto"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "Client Companies", value: stats?.totalClients ?? 0, icon: Building2 },
          { label: "Active Placements", value: stats?.activePlacements ?? 0, icon: Users },
          { label: "Ended Placements", value: stats?.endedPlacements ?? 0, icon: Briefcase },
          { label: "Monthly Billing", value: stats?.monthlyRevenue ?? 0, icon: IndianRupee, money: true },
        ].map((s) => (
          <div key={s.label} className="p-4 rounded-xl border border-border bg-card shadow-sm">
            <s.icon className="w-4 h-4 text-primary mb-2" />
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{s.label}</p>
            <p className="text-xl md:text-2xl font-bold font-mono text-foreground mt-1">
              {s.money ? `₹${Number(s.value).toLocaleString()}` : s.value}
            </p>
          </div>
        ))}
      </div>

      {/* Placement visuals (v3.14.0) — derived from the loaded placements */}
      {placements.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard title="Placements by client" subtitle={`${placements.length} placement(s) total`}>
            <HBars data={placementsByClient} />
          </SectionCard>
          <SectionCard title="Placement status" subtitle={`${activePlacements.length} currently deployed`}>
            <DonutChart
              data={placementsByStatus}
              centerValue={String(activePlacements.length)}
              centerLabel="active"
            />
          </SectionCard>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-2 border-b border-border">
        {(["clients", "placements"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm font-semibold -mb-px border-b-2 transition-colors ${
              tab === t ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t === "clients" ? `Client Companies (${clients.length})` : `Placements (${placements.length})`}
          </button>
        ))}
      </div>

      {/* CLIENTS TAB */}
      {tab === "clients" && (
        <div className="space-y-4">
          {showClientForm && (
            <div className="p-4 rounded-xl border border-border bg-card space-y-3">
              <h3 className="text-sm font-bold text-foreground">Add Client Company</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <input className={inputCls} placeholder="Client company name *" value={clientForm.name} onChange={(e) => setClientForm({ ...clientForm, name: e.target.value })} />
                <input className={inputCls} placeholder="Contact person" value={clientForm.contactPerson} onChange={(e) => setClientForm({ ...clientForm, contactPerson: e.target.value })} />
                <input className={inputCls} placeholder="Email" type="email" value={clientForm.email} onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })} />
                <input className={inputCls} placeholder="Phone" value={clientForm.phone} onChange={(e) => setClientForm({ ...clientForm, phone: e.target.value })} />
                <input className={inputCls} placeholder="GSTIN (optional)" value={clientForm.gstin} onChange={(e) => setClientForm({ ...clientForm, gstin: e.target.value })} />
                <input className={inputCls} placeholder="Industry" value={clientForm.industry} onChange={(e) => setClientForm({ ...clientForm, industry: e.target.value })} />
                <input className={`${inputCls} md:col-span-2`} placeholder="Address" value={clientForm.address} onChange={(e) => setClientForm({ ...clientForm, address: e.target.value })} />
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowClientForm(false)} className="px-3 py-1.5 text-xs rounded-lg border border-border text-muted-foreground hover:bg-muted">Cancel</button>
                <button
                  onClick={() => createClientMutation.mutate(clientForm)}
                  disabled={createClientMutation.isPending || !clientForm.name.trim()}
                  className="px-4 py-1.5 text-xs font-medium rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground disabled:opacity-50"
                >
                  {createClientMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Save Client"}
                </button>
              </div>
            </div>
          )}

          {clientsLoading ? (
            <div className="py-12 text-center text-muted-foreground text-sm"><Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-primary" /> Loading clients…</div>
          ) : clients.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-border rounded-2xl bg-card text-muted-foreground">
              <Building2 className="w-8 h-8 mx-auto mb-2 text-muted-foreground/50" />
              <p className="text-sm">No client companies yet. Add one to start outsourcing.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {clients.map((c: any) => (
                <div key={c.id} className="p-4 rounded-xl border border-border bg-card shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="font-bold text-sm text-foreground truncate">{c.name}</h4>
                      <p className="text-[11px] text-muted-foreground">{c.industry || "—"}</p>
                    </div>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${c.status === "ACTIVE" ? "bg-status-green/15 text-status-green border-status-green/25" : "bg-muted text-muted-foreground border-border"}`}>{c.status}</span>
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground space-y-0.5">
                    {c.contactPerson && <p>Person: {c.contactPerson}</p>}
                    {c.email && <p className="truncate">{c.email}</p>}
                    {c.phone && <p>{c.phone}</p>}
                  </div>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-primary">{c._count?.placements ?? 0} active placement(s)</span>
                    <button
                      onClick={() => { if (confirm(`Delete client "${c.name}"?`)) deleteClientMutation.mutate(c.id); }}
                      className="text-[11px] text-destructive hover:underline"
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PLACEMENTS TAB */}
      {tab === "placements" && (
        <div className="space-y-4">
          {showPlacementForm && (
            <div className="p-4 rounded-xl border border-border bg-card space-y-3">
              <h3 className="text-sm font-bold text-foreground">Outsource an Employee to a Client</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <select className={inputCls} value={placementForm.clientId} onChange={(e) => setPlacementForm({ ...placementForm, clientId: e.target.value })}>
                  <option value="">Select client company *</option>
                  {clients.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select className={inputCls} value={placementForm.employeeId} onChange={(e) => setPlacementForm({ ...placementForm, employeeId: e.target.value })}>
                  <option value="">Select employee *</option>
                  {employees.map((emp: any) => <option key={emp.id} value={emp.id}>{emp.firstName} {emp.lastName} {emp.employeeCode ? `(${emp.employeeCode})` : ""}</option>)}
                </select>
                <input className={inputCls} placeholder="Role at client (e.g. HR Executive)" value={placementForm.roleAtClient} onChange={(e) => setPlacementForm({ ...placementForm, roleAtClient: e.target.value })} />
                <input className={inputCls} placeholder="Start date" type="date" value={placementForm.startDate} onChange={(e) => setPlacementForm({ ...placementForm, startDate: e.target.value })} />
                <input className={inputCls} placeholder="Billing rate (₹ per month)" type="number" value={placementForm.billingRate} onChange={(e) => setPlacementForm({ ...placementForm, billingRate: e.target.value })} />
                <select className={inputCls} value={placementForm.billingType} onChange={(e) => setPlacementForm({ ...placementForm, billingType: e.target.value })}>
                  <option value="MONTHLY">Monthly</option>
                  <option value="HOURLY">Hourly</option>
                  <option value="PER_PLACEMENT">Per placement</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowPlacementForm(false)} className="px-3 py-1.5 text-xs rounded-lg border border-border text-muted-foreground hover:bg-muted">Cancel</button>
                <button
                  onClick={() =>
                    createPlacementMutation.mutate({
                      ...placementForm,
                      billingRate: placementForm.billingRate ? Number(placementForm.billingRate) : null,
                      startDate: placementForm.startDate || undefined,
                    })
                  }
                  disabled={createPlacementMutation.isPending || !placementForm.clientId || !placementForm.employeeId}
                  className="px-4 py-1.5 text-xs font-medium rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground disabled:opacity-50"
                >
                  {createPlacementMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Create Placement"}
                </button>
              </div>
            </div>
          )}

          {placementsLoading ? (
            <div className="py-12 text-center text-muted-foreground text-sm"><Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-primary" /> Loading placements…</div>
          ) : placements.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-border rounded-2xl bg-card text-muted-foreground">
              <Users className="w-8 h-8 mx-auto mb-2 text-muted-foreground/50" />
              <p className="text-sm">No placements yet. Outsource an employee to a client company.</p>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-card overflow-hidden overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[640px]">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase tracking-wider font-semibold">
                  <tr>
                    <th className="py-3 px-4">Employee</th>
                    <th className="py-3 px-4">Client</th>
                    <th className="py-3 px-4">Role at Client</th>
                    <th className="py-3 px-4">Billing</th>
                    <th className="py-3 px-4">Period</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {placements.map((p: any) => (
                    <tr key={p.id} className="hover:bg-muted/30">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-foreground">{p.employee?.firstName} {p.employee?.lastName}</div>
                        <div className="text-[10px] text-muted-foreground">{p.employee?.designation?.name || ""}</div>
                      </td>
                      <td className="py-3 px-4 text-foreground">{p.client?.name}</td>
                      <td className="py-3 px-4 text-muted-foreground">{p.roleAtClient || "—"}</td>
                      <td className="py-3 px-4 font-mono text-foreground">
                        {p.billingRate ? `₹${Number(p.billingRate).toLocaleString()} / ${(p.billingType || "MONTHLY").toLowerCase()}` : "—"}
                      </td>
                      <td className="py-3 px-4 text-muted-foreground">
                        {new Date(p.startDate).toLocaleDateString()}
                        {p.endDate ? ` → ${new Date(p.endDate).toLocaleDateString()}` : " → ongoing"}
                      </td>
                      <td className="py-3 px-4">
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${p.status === "ACTIVE" ? "bg-status-green/15 text-status-green border-status-green/25" : "bg-muted text-muted-foreground border-border"}`}>{p.status}</span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        {p.status === "ACTIVE" && (
                          <button
                            onClick={() => { if (confirm(`End the placement of ${p.employee?.firstName} at ${p.client?.name}?`)) endPlacementMutation.mutate(p.id); }}
                            className="text-[11px] text-destructive hover:underline"
                          >
                            End
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
