"use client";
import api, { employeesApi, organizationApi } from "@/lib/api";
import type { Branch } from "@/lib/api/organization";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { UserPlus, Loader2, CheckCircle2, Copy, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { useEffect } from "react";

// Validation schema for adding an employee.
// `noEmail` switches between the email-invite flow (default) and the
// admin-issued-login flow (POST /employees/direct) for staff WITHOUT email.
const addEmployeeSchema = z
  .object({
    noEmail: z.boolean(),
    firstName: z.string().min(2, "First name is required"),
    lastName: z.string().min(2, "Last name is required"),
    email: z.string().optional(),
    phone: z.string().optional(),
    role: z.string().min(1, "Please select a role"),
    reportingManagerId: z.string().optional().nullable(),
    // Branch is the root org unit; '' means "not chosen" (the backend then
    // inherits the department's branch when a department is set).
    branchId: z.string().optional().nullable(),
    departmentId: z.string().optional().nullable(),
    designationId: z.string().optional().nullable(),
    uanNumber: z.string().optional().nullable(),
    esicIpNumber: z.string().optional().nullable(),
    establishmentId: z.string().optional().nullable(),
    employeeCode: z.string().optional(),
    loginUsername: z.string().optional(),
    password: z.string().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.noEmail) {
      // Invite flow — a valid email address is still required.
      if (!data.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["email"],
          message: "Please enter a valid email address",
        });
      }
    } else {
      // Direct-creation flow — password (if provided) must meet the backend minimum.
      if (data.password && data.password.length < 6) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["password"],
          message: "Password must be at least 6 characters",
        });
      }
    }
  });

interface CreatedCredentials {
  username: string;
  password: string | null;
  employeeCode?: string | null;
}

// Random 8-character password (unambiguous characters only).
function generatePassword(): string {
  const charset = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  let out = "";
  const cryptoObj = typeof window !== "undefined" ? window.crypto : undefined;
  if (cryptoObj?.getRandomValues) {
    const buf = new Uint32Array(8);
    cryptoObj.getRandomValues(buf);
    for (let i = 0; i < 8; i++) out += charset[buf[i] % charset.length];
  } else {
    for (let i = 0; i < 8; i++) out += charset[Math.floor(Math.random() * charset.length)];
  }
  return out;
}

export function AddEmployeeModal() {
  const [open, setOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [managers, setManagers] = useState<any[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [establishments, setEstablishments] = useState<any[]>([]);
  const [created, setCreated] = useState<CreatedCredentials | null>(null);
  const [copied, setCopied] = useState<"username" | "password" | null>(null);

  const form = useForm<z.infer<typeof addEmployeeSchema>>({
    resolver: zodResolver(addEmployeeSchema),
    defaultValues: {
      noEmail: false,
      firstName: "",
      lastName: "",
      email: "",
      phone: "",
      role: "",
      reportingManagerId: "",
      branchId: "",
      departmentId: "",
      designationId: "",
      uanNumber: "",
      esicIpNumber: "",
      establishmentId: "",
      employeeCode: "",
      loginUsername: "",
      password: "",
    },
  });

  const noEmail = form.watch("noEmail");
  // Watch the branch so Department options can be filtered to the chosen branch.
  const selectedBranchId = form.watch("branchId") || "";

  // v3.35.1 fix — show ALL departments. Previously the list was hard-filtered
  // to the selected branch, so departments of other branches and company-wide
  // departments (no branch) vanished and the dropdown looked empty on edit.
  // Branch-matching departments sort first; the rest stay selectable with a
  // branch label on the option.
  const visibleDepartments = selectedBranchId
    ? [
        ...departments.filter((d) => d.branch?.id === selectedBranchId),
        ...departments.filter((d) => d.branch?.id !== selectedBranchId),
      ]
    : departments;

  // On branch change, drop a selected department that belongs to another branch.
  function handleBranchChange(branchId: string | null) {
    form.setValue("branchId", branchId || "");
    if (!branchId) return;
    const currentDeptId = form.getValues("departmentId");
    if (currentDeptId && currentDeptId !== "none") {
      const dept = departments.find((d) => d.id === currentDeptId);
      if (dept?.branch?.id && dept.branch.id !== branchId) {
        form.setValue("departmentId", "none");
      }
    }
  }

  // v3.35.1 — picking a department from a different branch (options from all
  // branches are now visible) moves the branch to the department's branch so
  // the saved pair is always consistent.
  function handleDepartmentChange(deptId: string | null) {
    if (!deptId) return;
    form.setValue("departmentId", deptId);
    if (selectedBranchId) {
      const dept = departments.find((d) => d.id === deptId);
      if (dept?.branch?.id && dept.branch.id !== selectedBranchId) {
        form.setValue("branchId", dept.branch.id);
      }
    }
  }

  useEffect(() => {
    if (open) {
      api.get("/employees")
        .then((res) => setManagers(res.data))
        .catch((err) => console.error("Failed to load employees for managers list", err));

      organizationApi.getBranches()
        .then((list) => {
          setBranches(list || []);
          // Default to the HQ branch, falling back to the first branch.
          if (!form.getValues("branchId")) {
            const hq = (list || []).find((b) => b.isHeadquarters) || (list || [])[0];
            if (hq) form.setValue("branchId", hq.id);
          }
        })
        .catch((err) => console.error("Failed to load branches", err));

      api.get("/organization/departments")
        .then((res) => setDepartments(res.data))
        .catch((err) => console.error("Failed to load departments", err));

      api.get("/organization/designations")
        .then((res) => setDesignations(res.data))
        .catch((err) => console.error("Failed to load designations", err));

      api.get("/payroll/statutory/establishments")
        .then((res) => setEstablishments(res.data))
        .catch((err) => console.error("Failed to load establishments", err));
    }
  }, [open]);

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) {
      setCreated(null);
      setCopied(null);
      form.reset();
    }
  }

  async function copyText(text: string, which: "username" | "password") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard unavailable (e.g. insecure context) — ignore
    }
  }

  async function onSubmit(values: z.infer<typeof addEmployeeSchema>) {
    setIsSubmitting(true);
    try {
      if (!values.noEmail) {
        // === Existing email-invite flow (unchanged) ===
        const payload = {
          firstName: values.firstName,
          lastName: values.lastName,
          email: values.email!.trim(),
          role: values.role,
          // Omit branchId when not chosen so the backend can inherit the
          // department's branch instead.
          ...(values.branchId ? { branchId: values.branchId } : {}),
          departmentId: values.departmentId === "none" || !values.departmentId ? null : values.departmentId,
          reportingManagerId: values.reportingManagerId === "none" || !values.reportingManagerId ? null : values.reportingManagerId,
          establishmentId: values.establishmentId === "none" || !values.establishmentId ? null : values.establishmentId,
          uanNumber: values.uanNumber ? values.uanNumber.trim() : null,
          esicIpNumber: values.esicIpNumber ? values.esicIpNumber.trim() : null,
        };

        await employeesApi.invite(payload);

        setOpen(false);
        form.reset();

        alert("Invitation sent! The candidate has been added to the Onboarding Pipeline and will appear in the Employee Directory once onboarding is completed.");
        window.location.reload();
      } else {
        // === Admin-issued login for staff WITHOUT an email ===
        const payload = {
          firstName: values.firstName.trim(),
          lastName: values.lastName.trim(),
          phone: values.phone?.trim() || undefined,
          role: values.role || undefined,
          // Same branch semantics as the invite flow — omit when not chosen.
          ...(values.branchId ? { branchId: values.branchId } : {}),
          departmentId: values.departmentId === "none" || !values.departmentId ? null : values.departmentId,
          designationId: values.designationId === "none" || !values.designationId ? null : values.designationId,
          reportingManagerId: values.reportingManagerId === "none" || !values.reportingManagerId ? null : values.reportingManagerId,
          employeeCode: values.employeeCode?.trim() || undefined,
          loginUsername: values.loginUsername?.trim() || undefined,
          password: values.password || undefined,
        };

        const res = await employeesApi.createDirect(payload);

        setCreated({
          username:
            res?.loginUsername ||
            values.loginUsername?.trim() ||
            res?.employeeCode ||
            values.employeeCode?.trim() ||
            "",
          password: res?.generatedPassword ?? values.password ?? null,
          employeeCode: res?.employeeCode ?? values.employeeCode?.trim() ?? null,
        });
      }
    } catch (error: any) {
      console.error(error);
      alert(error.response?.data?.message || "Failed to add employee");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger className="inline-flex h-9 items-center justify-center rounded-[10px] bg-primary px-3.5 text-[14px] font-medium whitespace-nowrap text-primary-foreground transition-all hover:bg-primary/90 apple-shadow-sm active:scale-[0.98]">
          <UserPlus className="mr-2 h-4 w-4" /> Add Employee
      </DialogTrigger>
      <DialogContent className="sm:max-w-[500px] max-h-[90vh] overflow-y-auto">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                Login credentials created
              </DialogTitle>
              <DialogDescription>
                {created.employeeCode
                  ? `Employee ${created.employeeCode} was created and is active immediately.`
                  : "The employee was created and is active immediately."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 pt-2">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Login Username</p>
                    <p className="font-mono font-bold text-foreground truncate">{created.username || "—"}</p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 shrink-0 gap-1.5"
                    onClick={() => copyText(created.username, "username")}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copied === "username" ? "Copied!" : "Copy"}
                  </Button>
                </div>

                {created.password && (
                  <div className="flex items-center justify-between gap-3 border-t border-emerald-200/70 pt-3">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Password</p>
                      <p className="font-mono font-bold text-foreground truncate">{created.password}</p>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 shrink-0 gap-1.5"
                      onClick={() => copyText(created.password!, "password")}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copied === "password" ? "Copied!" : "Copy"}
                    </Button>
                  </div>
                )}
              </div>

              <p className="text-xs text-muted-foreground">
                Share these credentials with the employee directly — they can log in with this username or their employee ID.
              </p>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    handleOpenChange(false);
                    window.location.reload();
                  }}
                >
                  Done
                </Button>
              </div>
            </div>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Invite New Candidate</DialogTitle>
              <DialogDescription>
                Enter candidate details. They will be added to the Onboarding Pipeline and activated in the directory upon completion.
              </DialogDescription>
            </DialogHeader>

            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="firstName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>First Name</FormLabel>
                        <FormControl>
                          <Input placeholder="John" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="lastName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Last Name</FormLabel>
                        <FormControl>
                          <Input placeholder="Doe" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <FormField
                  control={form.control}
                  name="noEmail"
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <div className="flex items-start space-x-2.5 p-3 rounded-xl border border-border bg-muted/30">
                          <input
                            id="noEmailCheckbox"
                            type="checkbox"
                            checked={field.value}
                            onChange={(e) => field.onChange(e.target.checked)}
                            className="w-4 h-4 mt-0.5 text-primary"
                          />
                          <label htmlFor="noEmailCheckbox" className="text-xs font-semibold text-foreground cursor-pointer">
                            Employee has no email (issue login credentials instead)
                            <span className="block text-[11px] font-normal text-muted-foreground mt-0.5">
                              The employee is created immediately as active with an admin-issued login username and password, instead of an email invitation.
                            </span>
                          </label>
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {!noEmail && (
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Work Email</FormLabel>
                        <FormControl>
                          <Input placeholder="john@company.com" type="email" {...field} value={field.value ?? ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <FormField
                  control={form.control}
                  name="role"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>System Role</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || ""}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Select a role">
                              {(value) => {
                                const rolesMap: Record<string, string> = {
                                  EMPLOYEE: "Standard Employee",
                                  HR_HEAD: "HR Admin",
                                  MANAGER: "Manager",
                                  ACCOUNTANT: "Accountant",
                                  OWNER: "Owner",
                                };
                                return rolesMap[value as string] || value;
                              }}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="EMPLOYEE">Standard Employee</SelectItem>
                          <SelectItem value="HR_HEAD">HR Admin</SelectItem>
                          <SelectItem value="MANAGER">Manager</SelectItem>
                          <SelectItem value="ACCOUNTANT">Accountant</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="branchId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Branch</FormLabel>
                      {branches.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground">
                          Create branches under Organization settings
                        </p>
                      ) : (
                        <Select
                          key={`branch-${branches.length}`}
                          onValueChange={handleBranchChange}
                          value={field.value || ""}
                        >
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select a branch">
                                {(value) => {
                                  const b = branches.find((x) => x.id === value);
                                  if (!b) return "Select a branch";
                                  return b.isHeadquarters ? `${b.name} (HQ)` : b.name;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {branches.map((b) => {
                              const loc = [b.city, b.state].filter(Boolean).join(", ");
                              return (
                                <SelectItem key={b.id} value={b.id} className="min-h-[44px]">
                                  <span className="flex flex-col py-0.5">
                                    <span className="text-[13px] font-medium leading-tight">
                                      {b.name}
                                      {b.isHeadquarters ? " (HQ)" : ""}
                                    </span>
                                    {loc && (
                                      <span className="text-[11px] text-muted-foreground leading-tight mt-0.5 whitespace-normal">
                                        {loc}
                                      </span>
                                    )}
                                  </span>
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      )}
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="departmentId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Department</FormLabel>
                      <Select key={`dept-${departments.length}-${selectedBranchId}`} onValueChange={handleDepartmentChange} value={field.value || "none"}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Select a department (Optional)">
                              {(value) => {
                                if (value === "none" || !value) return "None";
                                return departments.find((d) => d.id === value)?.name || value;
                              }}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {visibleDepartments.map((dept) => (
                            <SelectItem key={dept.id} value={dept.id}>
                              {dept.name}
                              {selectedBranchId &&
                              dept.branch?.id &&
                              dept.branch.id !== selectedBranchId
                                ? ` — ${dept.branch.name}`
                                : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {noEmail && (
                  <FormField
                    control={form.control}
                    name="designationId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Designation</FormLabel>
                        <Select key={`desig-${designations.length}`} onValueChange={field.onChange} value={field.value || "none"}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select a designation (Optional)">
                                {(value) => {
                                  if (value === "none" || !value) return "None";
                                  return designations.find((d) => d.id === value)?.name || value;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">None</SelectItem>
                            {designations.map((designation) => (
                              <SelectItem key={designation.id} value={designation.id}>{designation.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                )}

                <FormField
                  control={form.control}
                  name="reportingManagerId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Reporting Manager</FormLabel>
                      <Select key={`mgr-${managers.length}`} onValueChange={field.onChange} value={field.value || "none"}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="Select a manager (Optional)">
                              {(value) => {
                                if (value === "none" || !value) return "None";
                                const mgr = managers.find((m) => m.id === value);
                                return mgr
                                  ? `${mgr.firstName} ${mgr.lastName} (${mgr.role.replace("_", " ").toLowerCase()})`
                                  : value;
                              }}
                            </SelectValue>
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          {managers.map((mgr) => (
                            <SelectItem key={mgr.id} value={mgr.id}>
                              {mgr.firstName} {mgr.lastName} ({mgr.role.replace("_", " ").toLowerCase()})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {noEmail && (
                  <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-4">
                    <p className="text-xs font-semibold text-foreground uppercase tracking-wider flex items-center gap-1.5">
                      <KeyRound className="h-3.5 w-3.5 text-primary" />
                      Login Credentials
                    </p>

                    <FormField
                      control={form.control}
                      name="phone"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Phone Number</FormLabel>
                          <FormControl>
                            <Input placeholder="e.g. +91 98765 43210" type="tel" {...field} value={field.value ?? ""} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="grid grid-cols-2 gap-3">
                      <FormField
                        control={form.control}
                        name="employeeCode"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Employee Code</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="e.g. EMP-SEC-014"
                                {...field}
                                value={field.value ?? ""}
                                onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                                className="font-mono uppercase"
                              />
                            </FormControl>
                            <p className="text-[11px] text-muted-foreground">Optional — auto-generated if left blank</p>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="loginUsername"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Login Username</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="e.g. ramesh.sec"
                                {...field}
                                value={field.value ?? ""}
                                className="font-mono"
                              />
                            </FormControl>
                            <p className="text-[11px] text-muted-foreground">Optional — defaults to the employee code</p>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                    <FormField
                      control={form.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Password</FormLabel>
                          <FormControl>
                            <div className="flex gap-2">
                              <Input
                                placeholder="Leave blank to auto-generate"
                                {...field}
                                value={field.value ?? ""}
                                className="font-mono"
                              />
                              <Button
                                type="button"
                                variant="outline"
                                className="shrink-0"
                                onClick={() => field.onChange(generatePassword())}
                              >
                                Generate
                              </Button>
                            </div>
                          </FormControl>
                          <p className="text-[11px] text-muted-foreground">Optional — leave blank to auto-generate. Minimum 6 characters if set.</p>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                )}

                {/* Statutory Compliance Details (email-invite flow only) */}
                {!noEmail && (
                  <div className="pt-2 border-t border-slate-200">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs font-semibold text-slate-700 uppercase tracking-wider">
                        Statutory Compliance (PF & ESI)
                      </p>
                      <span className="text-[11px] text-slate-400 font-normal">Optional for new joiners</span>
                    </div>
                    <p className="text-[11px] text-slate-500 mb-3">
                      If the employee is fresh/new and has not been allotted UAN or ESIC IP numbers yet, you can leave these blank. Either you or the employee can add them at any time after onboarding.
                    </p>

                    {establishments.length > 0 && (
                      <FormField
                        control={form.control}
                        name="establishmentId"
                        render={({ field }) => (
                          <FormItem className="mb-3">
                            <FormLabel className="text-xs">Registered Establishment</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value || "none"}>
                              <FormControl>
                                <SelectTrigger className="w-full text-xs">
                                  <SelectValue placeholder="Assign Establishment (Optional)">
                                    {(value) => {
                                      if (value === "none" || !value) return "Default Establishment";
                                      const est = establishments.find((e) => e.id === value);
                                      return est?.name || value;
                                    }}
                                  </SelectValue>
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="none">Default Establishment</SelectItem>
                                {establishments.map((est) => (
                                  <SelectItem key={est.id} value={est.id}>
                                    {est.name} ({est.epfoEstablishmentCode || "No EPFO Code"})
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <FormField
                        control={form.control}
                        name="uanNumber"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs">EPFO UAN</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="12-digit UAN"
                                maxLength={12}
                                value={field.value || ""}
                                onChange={field.onChange}
                                className="text-xs font-mono"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="esicIpNumber"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs">ESIC IP Number</FormLabel>
                            <FormControl>
                              <Input
                                placeholder="IP / ESI Number"
                                maxLength={17}
                                value={field.value || ""}
                                onChange={field.onChange}
                                className="text-xs font-mono"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </div>
                )}

                <div className="flex justify-end pt-4">
                  <Button type="submit" variant="default" size="default" disabled={isSubmitting}>
                    {isSubmitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        {noEmail ? "Creating..." : "Sending Invite..."}
                      </>
                    ) : noEmail ? (
                      "Create Employee & Issue Credentials"
                    ) : (
                      "Send Invitation"
                    )}
                  </Button>
                </div>
              </form>
            </Form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
