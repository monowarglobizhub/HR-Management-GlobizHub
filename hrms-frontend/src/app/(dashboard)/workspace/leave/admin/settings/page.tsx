"use client";

import api, { leavesApi, employeesApi } from "@/lib/api";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import {
  Settings, Plus, FileText, CheckCircle2,
  XCircle, Clock, ShieldAlert, Briefcase, Pencil, Trash2, Wallet
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { 
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogTrigger
} from "@/components/ui/dialog";
import { 
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue 
} from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ToastProvider";

export default function LeaveSettingsPage() {
  const queryClient = useQueryClient();
  const [isModalOpen, setIsModalOpen] = useState(false);
  
  // New Policy Form State
  const [form, setForm] = useState({
    name: "",
    type: "CASUAL",
    daysPerYear: 12,
    isPaid: true,
    requiresApproval: true,
    carryForward: false
  });

    const getToken = () => localStorage.getItem("hrms_token");
    const { toast } = useToast();

    // Edit-policy dialog state (updatePolicy → PATCH /leaves/policy/:id)
    const [editOpen, setEditOpen] = useState(false);
    const [editForm, setEditForm] = useState({ id: "", name: "", type: "CASUAL", daysPerYear: 12, isPaid: true, requiresApproval: true, carryForward: false });

    // Balance-adjustment dialog state (adjustBalance → POST /leaves/adjust-balance)
    const [adjustOpen, setAdjustOpen] = useState(false);
    const [adjustForm, setAdjustForm] = useState({ employeeId: "", type: "CASUAL", amount: "1", reason: "" });

    // Employees list for the balance-adjustment picker
    const { data: employees } = useQuery({
      queryKey: ["allEmployeesForLeaveAdjust"],
      queryFn: async () => {
        const d = await employeesApi.getAll({ limit: 500 });
        return Array.isArray(d) ? d : d?.data ?? d?.employees ?? [];
      },
      enabled: adjustOpen,
    });

    // Edit Policy Mutation
    const updateMutation = useMutation({
      mutationFn: async (patch: typeof editForm) => {
        const { id, ...data } = patch;
        await leavesApi.updatePolicy(id, {
          name: data.name,
          type: data.type,
          daysPerYear: Number(data.daysPerYear),
          isPaid: data.isPaid,
          requiresApproval: data.requiresApproval,
          carryForward: data.carryForward,
        });
      },
      onSuccess: () => {
        toast({ title: "Policy updated" });
        queryClient.invalidateQueries({ queryKey: ["leavePolicies"] });
        setEditOpen(false);
      },
      onError: (e: any) => toast({ title: "Could not update policy", description: e?.response?.data?.message ?? e?.message, variant: "destructive" }),
    });

    // Delete Policy Mutation (danger — server blocks policies still in use)
    const deleteMutation = useMutation({
      mutationFn: async (id: string) => leavesApi.deletePolicy(id),
      onSuccess: () => {
        toast({ title: "Policy deleted" });
        queryClient.invalidateQueries({ queryKey: ["leavePolicies"] });
      },
      onError: (e: any) => toast({ title: "Could not delete policy", description: e?.response?.data?.message ?? e?.message ?? "It may still be assigned to employees or used in requests.", variant: "destructive" }),
    });

    // Adjust Balance Mutation
    const adjustMutation = useMutation({
      mutationFn: async () =>
        leavesApi.adjustBalance({
          employeeId: adjustForm.employeeId,
          type: adjustForm.type,
          amount: Number(adjustForm.amount),
          reason: adjustForm.reason,
        }),
      onSuccess: () => {
        toast({ title: "Balance adjusted" });
        setAdjustOpen(false);
        setAdjustForm({ employeeId: "", type: "CASUAL", amount: "1", reason: "" });
      },
      onError: (e: any) => toast({ title: "Could not adjust balance", description: e?.response?.data?.message ?? e?.message, variant: "destructive" }),
    });

    const openEdit = (policy: any) => {
      setEditForm({
        id: policy.id,
        name: policy.name ?? "",
        type: policy.type ?? "CASUAL",
        daysPerYear: policy.daysPerYear ?? 12,
        isPaid: !!policy.isPaid,
        requiresApproval: !!policy.requiresApproval,
        carryForward: !!policy.carryForward,
      });
      setEditOpen(true);
    };

    const handleDeletePolicy = (policy: any) => {
      if (!confirm(`Delete leave policy "${policy.name}"? This cannot be undone.`)) return;
      deleteMutation.mutate(policy.id);
    };

  // Fetch Existing Policies
  const { data: policies, isLoading } = useQuery({
    queryKey: ["leavePolicies"],
    queryFn: async () => {
      const res = await api.get(`/leaves/policy`, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
      return res.data;
    }
  });

  // Create Policy Mutation
  const createMutation = useMutation({
    mutationFn: async (newPolicy: typeof form) => {
      await api.post(`/leaves/policy`, newPolicy, {
        headers: { Authorization: `Bearer ${getToken()}` }
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["leavePolicies"] });
      setIsModalOpen(false);
      setForm({ name: "", type: "CASUAL", daysPerYear: 12, isPaid: true, requiresApproval: true, carryForward: false });
    }
  });

  // UI Helpers
  const getTypeIcon = (type: string) => {
    switch (type) {
      case "CASUAL": return <Briefcase className="w-5 h-5 text-blue-500" />;
      case "MEDICAL": return <ShieldAlert className="w-5 h-5 text-rose-500" />;
      case "EARNED": return <CheckCircle2 className="w-5 h-5 text-emerald-500" />;
      case "UNPAID": return <XCircle className="w-5 h-5 text-slate-500" />;
      default: return <FileText className="w-5 h-5 text-indigo-500" />;
    }
  };

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8 font-sans min-h-screen bg-slate-50/50">
      
      {/* HEADER */}
      <div className="flex justify-between items-end gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight flex items-center">
            <Settings className="w-8 h-8 mr-3 text-indigo-600" />
            Leave Policies
          </h1>
          <p className="text-slate-500 mt-1">Configure company-wide Leave rules, accruals, and payroll impacts.</p>
        </div>

        {/* ADMIN ACTIONS — balance adjustment */}
        <div className="flex flex-col items-end gap-2">
          <Button
            variant="outline"
            className="border-indigo-200 text-indigo-700 hover:bg-indigo-50"
            onClick={() => setAdjustOpen(true)}
          >
            <Wallet className="w-4 h-4 mr-2" /> Adjust Balance
          </Button>
        </div>

        {/* CREATE POLICY BUTTON & MODAL */}
        <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
          <DialogTrigger render={
            <Button className="bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm">
              <Plus className="w-4 h-4 mr-2" /> Create Policy
            </Button>
          } />
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>New Leave Policy</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Policy Name</label>
                <Input 
                  placeholder="e.g., Annual Earned Leave" 
                  value={form.name} 
                  onChange={e => setForm({...form, name: e.target.value})}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-700">Leave Type</label>
                  <Select value={form.type} onValueChange={(val) => setForm({...form, type: val || "CASUAL"})}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CASUAL">Casual</SelectItem>
                      <SelectItem value="MEDICAL">Medical (Sick)</SelectItem>
                      <SelectItem value="EARNED">Earned</SelectItem>
                      <SelectItem value="MATERNITY">Maternity</SelectItem>
                      <SelectItem value="PATERNITY">Paternity</SelectItem>
                      <SelectItem value="UNPAID">Unpaid</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-medium text-slate-700">Days Per Year</label>
                  <Input 
                    type="number" 
                    value={form.daysPerYear} 
                    onChange={e => setForm({...form, daysPerYear: parseFloat(e.target.value)})}
                  />
                </div>
              </div>

              {/* Toggles (Using checkboxes styled nicely for simplicity) */}
              <div className="space-y-3 pt-2">
                <label className="flex items-center space-x-3 p-3 border border-slate-200 rounded-lg bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
                  <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={form.isPaid} onChange={e => setForm({...form, isPaid: e.target.checked})} />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Paid Leave</p>
                    <p className="text-xs text-slate-500">If unchecked, Payroll will deduct salary for these days.</p>
                  </div>
                </label>

                <label className="flex items-center space-x-3 p-3 border border-slate-200 rounded-lg bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
                  <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={form.requiresApproval} onChange={e => setForm({...form, requiresApproval: e.target.checked})} />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Requires Manager Approval</p>
                    <p className="text-xs text-slate-500">Employee must wait for a manager to approve the request.</p>
                  </div>
                </label>

                <label className="flex items-center space-x-3 p-3 border border-slate-200 rounded-lg bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
                  <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={form.carryForward} onChange={e => setForm({...form, carryForward: e.target.checked})} />
                  <div>
                    <p className="text-sm font-semibold text-slate-900">Carry Forward</p>
                    <p className="text-xs text-slate-500">Unused days roll over to the next year instead of expiring.</p>
                  </div>
                </label>
              </div>

            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
              <Button onClick={() => createMutation.mutate(form)} disabled={!form.name || createMutation.isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white">
                {createMutation.isPending ? "Saving..." : "Save Policy"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>

      {/* EXISTING POLICIES GRID */}
      {isLoading ? (
        <div className="flex justify-center p-12 text-indigo-500 animate-pulse">Loading policies...</div>
      ) : policies?.length === 0 ? (
        <div className="text-center p-16 border-2 border-dashed border-slate-200 rounded-2xl bg-white text-slate-500">
          <Settings className="w-12 h-12 mx-auto text-slate-300 mb-3" />
          <h3 className="text-lg font-bold text-slate-900 mb-1">No Leave Policies Found</h3>
          <p className="text-sm">Create your first policy (e.g., Casual Leave) to start tracking employee leaves.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {policies?.map((policy: any) => (
            <Card key={policy.id} className="border-slate-200 shadow-sm hover:shadow-md transition-all">
              <CardHeader className="pb-3 flex flex-row items-start justify-between space-y-0">
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-50 flex items-center justify-center border border-slate-100">
                    {getTypeIcon(policy.type)}
                  </div>
                  <div>
                    <CardTitle className="text-lg font-bold text-slate-900 leading-tight">{policy.name}</CardTitle>
                    <p className="text-xs font-semibold text-slate-500 tracking-wider mt-0.5">{policy.type}</p>
                  </div>
                </div>
                <div className="flex gap-1">
                  <Button variant="ghost" size="icon" title="Edit policy" onClick={() => openEdit(policy)}>
                    <Pencil className="w-4 h-4 text-slate-500" />
                  </Button>
                  <Button variant="ghost" size="icon" title="Delete policy" onClick={() => handleDeletePolicy(policy)}>
                    <Trash2 className="w-4 h-4 text-rose-500" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex items-end justify-between py-4 border-b border-slate-100">
                  <div>
                    <p className="text-sm font-medium text-slate-500 mb-1">Annual Quota</p>
                    <div className="flex items-baseline space-x-1">
                      <span className="text-2xl font-bold text-slate-900">{policy.daysPerYear}</span>
                      <span className="text-sm text-slate-500">days</span>
                    </div>
                  </div>
                  {policy.isPaid ? (
                    <Badge className="bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border-emerald-200">Paid Leave</Badge>
                  ) : (
                    <Badge variant="outline" className="bg-rose-50 text-rose-700 hover:bg-rose-100 border-rose-200">Unpaid Leave</Badge>
                  )}
                </div>
                
                <div className="pt-4 space-y-2">
                  <div className="flex items-center text-sm text-slate-600">
                    {policy.requiresApproval ? <CheckCircle2 className="w-4 h-4 mr-2 text-indigo-500" /> : <XCircle className="w-4 h-4 mr-2 text-slate-300" />}
                    Manager Approval Required
                  </div>
                  <div className="flex items-center text-sm text-slate-600">
                    {policy.carryForward ? <CheckCircle2 className="w-4 h-4 mr-2 text-indigo-500" /> : <XCircle className="w-4 h-4 mr-2 text-slate-300" />}
                    Carry Unused Days to Next Year
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* EDIT POLICY DIALOG (updatePolicy) */}
      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit Leave Policy</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Policy Name</label>
              <Input value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Leave Type</label>
                <Select value={editForm.type} onValueChange={(val) => setEditForm({ ...editForm, type: val || "CASUAL" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASUAL">Casual</SelectItem>
                    <SelectItem value="MEDICAL">Medical (Sick)</SelectItem>
                    <SelectItem value="EARNED">Earned</SelectItem>
                    <SelectItem value="MATERNITY">Maternity</SelectItem>
                    <SelectItem value="PATERNITY">Paternity</SelectItem>
                    <SelectItem value="UNPAID">Unpaid</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Days Per Year</label>
                <Input type="number" value={editForm.daysPerYear} onChange={(e) => setEditForm({ ...editForm, daysPerYear: parseFloat(e.target.value) || 0 })} />
              </div>
            </div>
            <div className="space-y-3">
              <label className="flex items-center space-x-3 p-3 border border-slate-200 rounded-lg bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
                <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={editForm.isPaid} onChange={(e) => setEditForm({ ...editForm, isPaid: e.target.checked })} />
                <span className="text-sm font-semibold text-slate-900">Paid Leave</span>
              </label>
              <label className="flex items-center space-x-3 p-3 border border-slate-200 rounded-lg bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
                <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={editForm.requiresApproval} onChange={(e) => setEditForm({ ...editForm, requiresApproval: e.target.checked })} />
                <span className="text-sm font-semibold text-slate-900">Requires Manager Approval</span>
              </label>
              <label className="flex items-center space-x-3 p-3 border border-slate-200 rounded-lg bg-slate-50 cursor-pointer hover:bg-slate-100 transition-colors">
                <input type="checkbox" className="w-4 h-4 accent-indigo-600" checked={editForm.carryForward} onChange={(e) => setEditForm({ ...editForm, carryForward: e.target.checked })} />
                <span className="text-sm font-semibold text-slate-900">Carry Forward</span>
              </label>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button onClick={() => updateMutation.mutate(editForm)} disabled={!editForm.name || updateMutation.isPending} className="bg-indigo-600 hover:bg-indigo-700 text-white">
              {updateMutation.isPending ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ADJUST BALANCE DIALOG (adjustBalance) */}
      <Dialog open={adjustOpen} onOpenChange={setAdjustOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Adjust Leave Balance</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Employee</label>
              <select
                className="h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"
                value={adjustForm.employeeId}
                onChange={(e) => setAdjustForm({ ...adjustForm, employeeId: e.target.value })}
              >
                <option value="">Select employee…</option>
                {(employees || []).map((emp: any) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.firstName} {emp.lastName}{emp.employeeCode ? ` (${emp.employeeCode})` : ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Leave Type</label>
                <Select value={adjustForm.type} onValueChange={(val) => setAdjustForm({ ...adjustForm, type: val || "CASUAL" })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="CASUAL">Casual</SelectItem>
                    <SelectItem value="MEDICAL">Medical (Sick)</SelectItem>
                    <SelectItem value="EARNED">Earned</SelectItem>
                    <SelectItem value="MATERNITY">Maternity</SelectItem>
                    <SelectItem value="PATERNITY">Paternity</SelectItem>
                    <SelectItem value="UNPAID">Unpaid</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <label className="text-sm font-medium text-slate-700">Days (+ credit / − debit)</label>
                <Input type="number" step="0.5" value={adjustForm.amount} onChange={(e) => setAdjustForm({ ...adjustForm, amount: e.target.value })} />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-slate-700">Reason *</label>
              <Input placeholder="e.g. Comp-off credit for weekend duty" value={adjustForm.reason} onChange={(e) => setAdjustForm({ ...adjustForm, reason: e.target.value })} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustOpen(false)}>Cancel</Button>
            <Button
              onClick={() => adjustMutation.mutate()}
              disabled={!adjustForm.employeeId || !adjustForm.reason.trim() || !adjustForm.amount || adjustMutation.isPending}
              className="bg-indigo-600 hover:bg-indigo-700 text-white"
            >
              {adjustMutation.isPending ? "Adjusting..." : "Adjust Balance"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}