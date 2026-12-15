"use client";

// v3.30.0 — Access Grants: grant any module (and its manage actions) to a
// USER, DEPARTMENT, ROLE or DESIGNATION — beyond the designation matrix.
// Effective access = designation defaults ∪ every matching grant.

import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Plus, Save, ShieldCheck, Trash2, UserCog } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import api from "@/lib/api";
import { MODULE_REGISTRY } from "@/lib/plan-modules";
import { usePermissions } from "@/context/PermissionContext";
import { PERMISSION_MODULES } from "@/lib/permissions";

const err = (e: any, fallback: string) =>
  e?.response?.data?.message ?? e?.message ?? fallback;

const SCOPE_TYPES = [
  { key: "USER", label: "User", hint: "one specific employee" },
  { key: "DEPARTMENT", label: "Department", hint: "everyone in a department" },
  { key: "ROLE", label: "Custom Role", hint: "a custom role's holders" },
  { key: "DESIGNATION", label: "Designation", hint: "a designation's holders" },
] as const;

type ScopeType = (typeof SCOPE_TYPES)[number]["key"];

interface GrantRow {
  id: string;
  scopeType: ScopeType;
  scopeId: string;
  scopeName?: string;
  moduleKey: string;
  sidebar: boolean;
  actions: string[];
}

interface DraftGrant {
  moduleKey: string;
  sidebar: boolean;
  actions: string[];
}

const CRUD_ACTIONS = ["view", "create", "edit", "delete", "manage"];

export default function AccessGrantsPage() {
  const qc = useQueryClient();
  const { refreshPermissions } = usePermissions();
  const [scopeType, setScopeType] = useState<ScopeType>("USER");
  const [scopeId, setScopeId] = useState("");
  const [draft, setDraft] = useState<Record<string, DraftGrant>>({});
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");

  const { data: scopes } = useQuery({
    queryKey: ["accessGrantScopes"],
    queryFn: async () => (await api.get("/access-grants/scopes")).data,
    staleTime: 5 * 60 * 1000,
  });

  const { data: allGrants = [], isLoading } = useQuery({
    queryKey: ["accessGrants"],
    queryFn: async () => (await api.get("/access-grants")).data as GrantRow[],
  });

  const targets = useMemo(() => {
    if (!scopes) return [];
    if (scopeType === "USER")
      return (scopes.users || []).map((u: any) => ({
        id: u.id,
        name: `${u.firstName || ""} ${u.lastName || ""}`.trim() || u.employeeCode,
      }));
    if (scopeType === "DEPARTMENT") return (scopes.departments || []).map((d: any) => ({ id: d.id, name: d.name }));
    if (scopeType === "ROLE") return (scopes.roles || []).map((r: any) => ({ id: r.id, name: r.name }));
    return (scopes.designations || []).map((d: any) => ({ id: d.id, name: d.name }));
  }, [scopes, scopeType]);

  const scopeGrants = useMemo(
    () => allGrants.filter((g) => g.scopeType === scopeType && g.scopeId === scopeId),
    [allGrants, scopeType, scopeId],
  );

  const loadDraft = useCallback(() => {
    const map: Record<string, DraftGrant> = {};
    for (const g of scopeGrants) {
      map[g.moduleKey] = { moduleKey: g.moduleKey, sidebar: g.sidebar, actions: [...g.actions] };
    }
    setDraft(map);
    setLoadingDraft(false);
  }, [scopeGrants]);

  useEffect(() => {
    setDraft({});
    setMsg("");
    if (!scopeId) return;
    // grants list is already in cache — draft derives from it
    setLoadingDraft(true);
    loadDraft();
  }, [scopeId, scopeType, loadDraft]);

  const toggleModule = (moduleKey: string) => {
    setDraft((prev) => {
      const next = { ...prev };
      if (next[moduleKey]) delete next[moduleKey];
      else next[moduleKey] = { moduleKey, sidebar: true, actions: ["view"] };
      return next;
    });
  };

  const setActions = (moduleKey: string, action: string) => {
    setDraft((prev) => {
      const cur = prev[moduleKey];
      if (!cur) return prev;
      const has = cur.actions.includes(action);
      const actions = has
        ? cur.actions.filter((a) => a !== action)
        : [...cur.actions, action];
      return { ...prev, [moduleKey]: { ...cur, actions } };
    });
  };

  const setSidebar = (moduleKey: string, sidebar: boolean) => {
    setDraft((prev) => (prev[moduleKey] ? { ...prev, [moduleKey]: { ...prev[moduleKey], sidebar } } : prev));
  };

  const save = async () => {
    if (!scopeId) return;
    setSaving(true);
    setMsg("");
    try {
      await api.put("/access-grants/bulk", {
        scopeType,
        scopeId,
        grants: Object.values(draft),
      });
      // v3.31.0 — unified live refresh: grants merge into the caller's own
      // effective permissions, so the sidebar updates immediately.
      await qc.invalidateQueries({ queryKey: ["accessGrants"] });
      await qc.invalidateQueries({ queryKey: ["userDesignation"] });
      await refreshPermissions();
      setMsg("Saved — sidebars update instantly for everyone affected.");
    } catch (e) {
      setMsg(err(e, "Could not save grants"));
    } finally {
      setSaving(false);
    }
  };

  const removeGrant = async (row: GrantRow) => {
    try {
      await api.delete(`/access-grants/${row.id}`);
      await qc.invalidateQueries({ queryKey: ["accessGrants"] });
      await qc.invalidateQueries({ queryKey: ["userDesignation"] });
      await refreshPermissions();
    } catch (e) {
      setMsg(err(e, "Could not remove grant"));
    }
  };

  const isCrudModule = (key: string) =>
    PERMISSION_MODULES.some((m: any) => m.key === key);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:p-6">
      <div className="flex items-center gap-3">
        <div className="rounded-xl bg-primary/15 p-2.5 text-primary">
          <UserCog className="size-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">Access Grants</h1>
          <p className="text-xs text-muted-foreground">
            Hand any module to a user, department, role or designation — on top of
            their designation&apos;s default access. Grants are additive.
          </p>
        </div>
      </div>

      {/* Scope picker */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4 text-primary" /> 1 — Who gets access?
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {SCOPE_TYPES.map((st) => (
              <button
                key={st.key}
                onClick={() => {
                  setScopeType(st.key);
                  setScopeId("");
                }}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  scopeType === st.key
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
                title={st.hint}
              >
                {st.label}
              </button>
            ))}
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-muted-foreground">
              {SCOPE_TYPES.find((s) => s.key === scopeType)?.label}
            </label>
            <select
              className="h-9 w-full max-w-sm rounded-md border bg-background px-3 text-sm"
              value={scopeId}
              onChange={(e) => setScopeId(e.target.value)}
            >
              <option value="">— Select —</option>
              {targets.map((t: any) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      {/* Module grants */}
      {scopeId && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Plus className="h-4 w-4 text-primary" /> 2 — Which modules?
            </CardTitle>
            <CardDescription>
              Toggle a module to grant it, then pick the actions. &quot;Sidebar access&quot;
              shows the page in the navigation; actions unlock the operations inside it.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {loadingDraft || isLoading ? (
              <p className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
              </p>
            ) : (
              <>
                {MODULE_REGISTRY.filter((m: any) => !m.alwaysOn).map((m: any) => {
                  const grant = draft[m.key];
                  return (
                    <div
                      key={m.key}
                      className={`rounded-xl border p-3 transition-colors ${
                        grant ? "border-primary/40 bg-primary/5" : "border-border"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-emerald-600"
                          checked={!!grant}
                          onChange={() => toggleModule(m.key)}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-foreground">{m.name}</p>
                          <p className="text-[11px] text-muted-foreground line-clamp-1">{m.description}</p>
                        </div>
                        {grant && (
                          <label className="flex shrink-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 accent-emerald-600"
                              checked={grant.sidebar}
                              onChange={(e) => setSidebar(m.key, e.target.checked)}
                            />
                            Sidebar access
                          </label>
                        )}
                      </div>
                      {grant && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 pl-7">
                          {CRUD_ACTIONS.map((action) =>
                            isCrudModule(m.key) || action === "manage" ? (
                              <button
                                key={action}
                                onClick={() => setActions(m.key, action)}
                                className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                                  grant.actions.includes(action)
                                    ? "border-primary bg-primary/15 text-primary"
                                    : "border-border text-muted-foreground hover:text-foreground"
                                }`}
                              >
                                {action}
                              </button>
                            ) : null,
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="flex items-center gap-3 pt-2">
                  <Button onClick={save} disabled={saving} size="sm">
                    {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                    Save grants for {targets.find((t: any) => t.id === scopeId)?.name || "target"}
                  </Button>
                  {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Existing grants overview */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">All grants in this workspace</CardTitle>
          <CardDescription>
            Every extra access grant outside the designation matrix.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="flex items-center py-4 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
            </p>
          ) : allGrants.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">
              No grants yet — create one above.
            </p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2">Scope</th>
                    <th className="px-3 py-2">Target</th>
                    <th className="px-3 py-2">Module</th>
                    <th className="px-3 py-2">Access</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {allGrants.map((g) => (
                    <tr key={g.id}>
                      <td className="px-3 py-2 text-xs text-muted-foreground">{g.scopeType}</td>
                      <td className="px-3 py-2 font-medium">{g.scopeName}</td>
                      <td className="px-3 py-2">
                        {MODULE_REGISTRY.find((m: any) => m.key === g.moduleKey)?.name || g.moduleKey}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {g.sidebar && (
                            <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                              sidebar
                            </span>
                          )}
                          {g.actions.map((a) => (
                            <span
                              key={a}
                              className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] text-muted-foreground"
                            >
                              {a}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button variant="ghost" size="sm" onClick={() => removeGrant(g)}>
                          <Trash2 className="h-3.5 w-3.5 text-muted-foreground" />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
