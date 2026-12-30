"use client";

import api, { employeesApi, organizationApi } from "@/lib/api";
import type { Branch } from "@/lib/api/organization";
import { istDayKey } from "@/lib/ist";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Loader2, Pencil, Plus, Trash2, GraduationCap, ShieldAlert, User, Mail, Building, Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { Skeleton } from "@/components/ui/skeleton";

const employeeSchema = z.object({
  firstName: z.string().min(2, "First name is required"),
  lastName: z.string().min(2, "Last name is required"),
  // Email is optional now — some staff have no email and log in with an
  // admin-issued login username / employee code instead.
  email: z.union([z.string().email("Invalid email address"), z.literal("")]),
  role: z.enum(["SUPER_ADMIN", "HR_HEAD", "OWNER", "MANAGER", "EMPLOYEE"]),
  // v3.40.0 — multiple roles: additional system roles on top of the primary
  extraRoles: z.array(z.string()).optional(),
  reportingManagerId: z.string().optional().nullable(),
  // v3.40.0 — multiple reporting managers: ids beyond the primary manager
  additionalManagerIds: z.array(z.string()).optional(),
  // "auto" (the sentinel value in the select) means the branch comes from the
  // department; an explicit branch id assigns the branch directly.
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  designationId: z.string().optional().nullable(),
  // ---- Employment profile (v3.10.0) ----
  dateOfBirth: z.string().optional().nullable(),
  pastExperience: z.string().optional().nullable(),
  qualification: z.string().optional().nullable(),
  technicalQualifications: z.string().optional().nullable(),
  areaOfExpertise: z.string().optional().nullable(),
  dateOfMarriage: z.string().optional().nullable(),
  promotionDate: z.string().optional().nullable(),
  lastAppraisalDate: z.string().optional().nullable(),
  lastIncrementDate: z.string().optional().nullable(),
  skillUpgradeRequestDate: z.string().optional().nullable(),
});

// Sentinel for "inherit the branch from the department".
const BRANCH_AUTO = "auto";

// ISO timestamp → yyyy-mm-dd for <Input type="date">
function toDateInput(d: any): string {
  if (!d) return "";
  try {
    return istDayKey(new Date(d));
  } catch {
    return "";
  }
}

type EmployeeForEdit = z.infer<typeof employeeSchema> & { id: string };

export function EditEmployeeModal({ employee }: { employee: EmployeeForEdit }) {
  const [open, setOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [managers, setManagers] = useState<any[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const queryClient = useQueryClient();

  // Local state for skills and emergency contacts forms
  const [skillForm, setSkillForm] = useState({ name: "", proficiencyLevel: "INTERMEDIATE" });
  const [contactForm, setContactForm] = useState({ name: "", relationship: "", phone: "" });

  const form = useForm<z.infer<typeof employeeSchema>>({
    resolver: zodResolver(employeeSchema),
    defaultValues: employee,
  });

  useEffect(() => {
    if (open) {
      api.get("/employees")
        .then(res => {
          console.log("DEBUG: fetched managers list:", res.data);
          setManagers(res.data);
        })
        .catch(err => console.error("Failed to load employees for managers list", err));

      organizationApi.getBranches()
        .then(res => setBranches(res || []))
        .catch(err => console.error("Failed to load branches", err));

      api.get("/organization/departments")
        .then(res => {
          console.log("DEBUG: fetched departments list:", res.data);
          setDepartments(res.data);
        })
        .catch(err => console.error("Failed to load departments", err));

      api.get("/organization/designations")
        .then(res => {
          console.log("DEBUG: fetched designations list:", res.data);
          setDesignations(res.data);
        })
        .catch(err => console.error("Failed to load designations", err));
    }
  }, [open]);

  useEffect(() => {
    if (open && employee) {
      form.reset({
        firstName: employee.firstName || "",
        lastName: employee.lastName || "",
        email: employee.email || "",
        role: employee.role,
        // v3.40.0 — multiple roles (primary stays in `role`)
        extraRoles: ((employee as any).extraRoles || []) as string[],
        reportingManagerId: (employee as any).reportingManagerId || ((employee as any).reportingManager?.id) || "",
        branchId: (employee as any).branchId || BRANCH_AUTO,
        departmentId: (employee as any).departmentId || ((employee as any).department?.id) || "",
        designationId: (employee as any).designationId || ((employee as any).designation?.id) || "",
        dateOfBirth: toDateInput((employee as any).dateOfBirth),
        pastExperience: (employee as any).pastExperience || "",
        qualification: (employee as any).qualification || "",
        technicalQualifications: (employee as any).technicalQualifications || "",
        areaOfExpertise: (employee as any).areaOfExpertise || "",
        dateOfMarriage: toDateInput((employee as any).dateOfMarriage),
        promotionDate: toDateInput((employee as any).promotionDate),
        lastAppraisalDate: toDateInput((employee as any).lastAppraisalDate),
        lastIncrementDate: toDateInput((employee as any).lastIncrementDate),
        skillUpgradeRequestDate: toDateInput((employee as any).skillUpgradeRequestDate),
      });
    }
  }, [employee, form, open]);

  // Watch the branch so Department options can react to it. "auto" means the
  // branch is inherited from the department — show all departments then.
  const selectedBranchId = form.watch("branchId") || BRANCH_AUTO;
  // v3.35.1 fix — show ALL departments. Previously the list was hard-filtered
  // to the employee's/selected branch, so departments of other branches and
  // company-wide departments (no branch) vanished and the dropdown looked
  // empty while editing. Branch-matching departments sort first; the rest
  // stay selectable with a branch label on the option.
  const visibleDepartments =
    selectedBranchId && selectedBranchId !== BRANCH_AUTO
      ? [
          ...departments.filter((d) => d.branch?.id === selectedBranchId),
          ...departments.filter((d) => d.branch?.id !== selectedBranchId),
        ]
      : departments;

  // On branch change, drop a selected department that belongs to another branch.
  function handleBranchChange(value: string | null) {
    const branchId = value || BRANCH_AUTO;
    form.setValue("branchId", branchId);
    if (branchId === BRANCH_AUTO) return;
    const currentDeptId = form.getValues("departmentId");
    if (currentDeptId && currentDeptId !== "none") {
      const dept = departments.find((d) => d.id === currentDeptId);
      if (dept?.branch?.id && dept.branch.id !== branchId) {
        form.setValue("departmentId", "none");
      }
    }
  }

  // v3.35.1 — picking a department from a different branch (options from all
  // branches are now visible) switches the branch back to "inherit from
  // department" so the saved pair is always consistent.
  function handleDepartmentChange(deptId: string | null) {
    if (!deptId) return;
    form.setValue("departmentId", deptId);
    if (selectedBranchId && selectedBranchId !== BRANCH_AUTO) {
      const dept = departments.find((d) => d.id === deptId);
      if (dept?.branch?.id && dept.branch.id !== selectedBranchId) {
        form.setValue("branchId", BRANCH_AUTO);
      }
    }
  }

  // Query: Fetch full employee details including skills and emergency contacts
  const { data: fullEmployee, isLoading: isLoadingEmployee, refetch } = useQuery({
    queryKey: ["employeeDetails", employee.id],
    queryFn: () => employeesApi.getById(employee.id),
    enabled: open,
  });

  // v3.40.0 — multiple reporting managers: the directory-list employee prop
  // carries only the primary manager; once the full record (with the
  // reportingManagerLinks join rows) arrives, prefill the additional set.
  useEffect(() => {
    if (open && fullEmployee) {
      const links = ((fullEmployee as any).reportingManagerLinks || []) as any[];
      const primary = links.find((l) => l.isPrimary);
      form.setValue(
        "additionalManagerIds",
        links.filter((l) => !l.isPrimary).map((l) => l.managerId),
      );
      if (primary) form.setValue("reportingManagerId", primary.managerId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, fullEmployee]);

  // Mutation: Save standard details
  async function onSubmit(values: z.infer<typeof employeeSchema>) {
    setIsSubmitting(true);
    try {
      const { email, ...rest } = values;
      const payload = {
        ...rest,
        // Omit the email key when blank — employees without an email keep it null.
        ...(email && email.trim() ? { email: email.trim() } : {}),
        // "auto" (or empty) sends '' which clears the direct branch — the
        // employee's branch then comes from their department. An explicit
        // branch id assigns it directly.
        branchId: !values.branchId || values.branchId === BRANCH_AUTO ? "" : values.branchId,
        departmentId: values.departmentId === "none" || !values.departmentId ? null : values.departmentId,
        reportingManagerId: values.reportingManagerId === "none" || !values.reportingManagerId ? null : values.reportingManagerId,
        // v3.40.0 — multiple roles + multiple reporting managers. The
        // reporting-manager SET is sent ordered: primary first, then the
        // additional lines; the backend mirrors the first id into
        // reportingManagerId. extraRoles travels through the same
        // owner-only gate as the primary role on the backend.
        extraRoles: values.extraRoles ?? [],
        reportingManagerIds: [
          ...(values.reportingManagerId && values.reportingManagerId !== "none"
            ? [values.reportingManagerId]
            : []),
          ...((values.additionalManagerIds ?? []).filter(
            (id) => id && id !== values.reportingManagerId,
          ) as string[]),
        ],
        designationId: values.designationId === "none" || !values.designationId ? null : values.designationId,
        // Employment profile: blank dates clear the stored value (null)
        dateOfBirth: values.dateOfBirth || null,
        pastExperience: values.pastExperience?.trim() || null,
        qualification: values.qualification?.trim() || null,
        technicalQualifications: values.technicalQualifications?.trim() || null,
        areaOfExpertise: values.areaOfExpertise?.trim() || null,
        dateOfMarriage: values.dateOfMarriage || null,
        promotionDate: values.promotionDate || null,
        lastAppraisalDate: values.lastAppraisalDate || null,
        lastIncrementDate: values.lastIncrementDate || null,
        skillUpgradeRequestDate: values.skillUpgradeRequestDate || null,
      };
      await employeesApi.update(employee.id, payload);
      setOpen(false);
      window.location.reload();
    } catch (error: any) {
      console.error("Failed to update employee", error);
      alert(error.response?.data?.message || "Failed to update employee");
    } finally {
      setIsSubmitting(false);
    }
  }
  // Mutation: Add Skill
  const addSkillMutation = useMutation({
    mutationFn: async (data: any) => {
      await employeesApi.addSkill(employee.id, data);
    },
    onSuccess: () => {
      refetch();
      setSkillForm({ name: "", proficiencyLevel: "INTERMEDIATE" });
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employee.id] });
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || "Failed to add skill");
    }
  });

  // Mutation: Delete Skill
  const deleteSkillMutation = useMutation({
    mutationFn: async (skillId: string) => {
      await employeesApi.removeSkill(employee.id, skillId);
    },
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employee.id] });
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || "Failed to delete skill");
    }
  });

  // Mutation: Add Emergency Contact
  const addContactMutation = useMutation({
    mutationFn: async (data: any) => {
      await employeesApi.addEmergencyContact(employee.id, data);
    },
    onSuccess: () => {
      refetch();
      setContactForm({ name: "", relationship: "", phone: "" });
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employee.id] });
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || "Failed to add contact");
    }
  });

  // Mutation: Delete Emergency Contact
  const deleteContactMutation = useMutation({
    mutationFn: async (contactId: string) => {
      await employeesApi.removeEmergencyContact(employee.id, contactId);
    },
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employee.id] });
    },
    onError: (error: any) => {
      alert(error.response?.data?.message || "Failed to delete contact");
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="ghost" className="text-emerald-600 hover:text-emerald-700" />}>
        <Pencil className="size-4" /> Edit
      </DialogTrigger>
      <DialogContent className="sm:max-w-[550px]">
        <DialogHeader>
          <DialogTitle> yee</DialogTitle>
          <DialogDescription>Update directory information, system role, skills, and emergency contacts.</DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="details" className="w-full mt-2">
          <TabsList className="grid w-full grid-cols-3 h-10 bg-slate-100 mb-4">
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="skills" className="flex items-center gap-1">
              <GraduationCap className="h-4 w-4" /> Skills
            </TabsTrigger>
            <TabsTrigger value="contacts" className="flex items-center gap-1">
              <ShieldAlert className="h-4 w-4" /> Emergency
            </TabsTrigger>
          </TabsList>

          {/* TAB: DETAILS */}
          <TabsContent value="details" className="focus-visible:outline-none">
            <Form {...form}>
              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 pt-1">
                
                {/* SECTION 1: Personal Profile */}
                <div className="bg-slate-50/60 p-4 rounded-xl border border-slate-100/80 space-y-4">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2 mb-1">
                    <User className="h-4 w-4 text-emerald-600" />
                    <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Personal Profile</h3>
              </div>

                  <div className="grid grid-cols-2 gap-4">
                    <FormField control={form.control} name="firstName" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">First Name</FormLabel>
                        <FormControl>
                          <Input {...field} className="h-9 text-sm border-input focus-visible:ring-primary rounded-lg bg-background text-foreground" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="lastName" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Last Name</FormLabel>
                        <FormControl>
                          <Input {...field} className="h-9 text-sm border-input focus-visible:ring-primary rounded-lg bg-background text-foreground" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>

                  <FormField control={form.control} name="email" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs font-semibold text-slate-600">Work Email</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                          <Input type="email" {...field} className="h-9 pl-9 text-sm border-input focus-visible:ring-primary rounded-lg bg-background text-foreground" />
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>

                {/* SECTION 2: Employment & Org Hierarchy */}
                <div className="bg-slate-50/60 p-4 rounded-xl border border-slate-100/80 space-y-4">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-2 mb-1">
                    <Building className="h-4 w-4 text-emerald-600" />
                    <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">Employment & Org Hierarchy</h3>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <FormField control={form.control} name="role" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">System Role</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="h-9 text-sm border-slate-200 focus:ring-emerald-500 rounded-lg bg-white">
                              <SelectValue placeholder="Select a role">
                                {(value) => {
                                  const rolesMap: Record<string, string> = {
                                    HR_HEAD: "HR Admin",
                                    OWNER: "Owner",
                                    MANAGER: "Manager",
                                    ACCOUNTANT: "Accountant",
                                    EMPLOYEE: "Standard Employee",
                                  };
                                  return rolesMap[value as string] || value;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="HR_HEAD">HR Admin</SelectItem>
                            <SelectItem value="OWNER">Owner</SelectItem>
                            <SelectItem value="MANAGER">Manager</SelectItem>
                            <SelectItem value="ACCOUNTANT">Accountant</SelectItem>
                            <SelectItem value="EMPLOYEE">Standard Employee</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />

                    <FormField control={form.control} name="branchId" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Branch</FormLabel>
                        {branches.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground">Create branches under Organization settings</p>
                        ) : (
                          <Select key={`branch-${branches.length}`} value={field.value || BRANCH_AUTO} onValueChange={handleBranchChange}>
                            <FormControl>
                              <SelectTrigger className="h-9 text-sm border-slate-200 focus:ring-emerald-500 rounded-lg bg-white">
                                <SelectValue placeholder="Select branch">
                                  {(value) => {
                                    if (value === BRANCH_AUTO || !value) return "Auto (from department)";
                                    const b = branches.find((x) => x.id === value);
                                    if (!b) return value;
                                    return b.isHeadquarters ? `${b.name} (HQ)` : b.name;
                                  }}
                                </SelectValue>
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value={BRANCH_AUTO}>Auto (from department)</SelectItem>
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
                    )} />

                    <FormField control={form.control} name="departmentId" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Department</FormLabel>
                        <Select key={`dept-${departments.length}-${selectedBranchId}`} value={field.value || "none"} onValueChange={handleDepartmentChange}>
                          <FormControl>
                            <SelectTrigger className="h-9 text-sm border-slate-200 focus:ring-emerald-500 rounded-lg bg-white">
                              <SelectValue placeholder="Select department">
                                {(value) => {
                                  if (value === "none" || !value) return "None";
                                  return departments.find(d => d.id === value)?.name || value;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">None</SelectItem>
                            {visibleDepartments.map((dept) => (
                              <SelectItem key={dept.id} value={dept.id}>
                                {dept.name}
                                {selectedBranchId !== BRANCH_AUTO &&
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
                    )} />

                    <FormField control={form.control} name="designationId" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Designation</FormLabel>
                        <Select key={designations.length} value={field.value || "none"} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="h-9 text-sm border-slate-200 focus:ring-emerald-500 rounded-lg bg-white">
                              <SelectValue placeholder="Select designation">
                                {(value) => {
                                  if (value === "none" || !value) return "None";
                                  return designations.find(d => d.id === value)?.name || value;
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
                    )} />

                    <FormField control={form.control} name="reportingManagerId" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Reporting Manager (primary)</FormLabel>
                        <Select key={managers.length} value={field.value || "none"} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="h-9 text-sm border-slate-200 focus:ring-emerald-500 rounded-lg bg-white">
                              <SelectValue placeholder="Select manager">
                                {(value) => {
                                  if (value === "none" || !value) return "None";
                                  const mgr = managers.find(m => m.id === value);
                                  return mgr ? `${mgr.firstName} ${mgr.lastName} (${mgr.role.replace('_', ' ').toLowerCase()})` : value;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">None</SelectItem>
                            {managers.filter(mgr => mgr.id !== employee?.id).map((mgr) => (
                              <SelectItem key={mgr.id} value={mgr.id}>
                                {mgr.firstName} {mgr.lastName} ({mgr.role.replace('_', ' ').toLowerCase()})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />

                    {/* v3.40.0 — multiple roles: grant additional system roles
                        on top of the primary. OWNER / SUPER_ADMIN can never be
                        extras and assignment follows the same owner-only rule
                        as the primary role (enforced by the backend). */}
                    <div className="col-span-2">
                      <FormLabel className="text-xs font-semibold text-slate-600">
                        Additional Roles <span className="font-normal text-slate-400">— multiple roles per user</span>
                      </FormLabel>
                      <div className="flex flex-wrap gap-2 mt-1.5">
                        {(["HR_HEAD", "MANAGER", "EMPLOYEE"] as const)
                          .filter((r) => r !== form.watch("role"))
                          .map((r) => {
                            const checked = (form.watch("extraRoles") ?? []).includes(r);
                            return (
                              <button
                                key={r}
                                type="button"
                                onClick={() => {
                                  const cur = form.getValues("extraRoles") ?? [];
                                  form.setValue(
                                    "extraRoles",
                                    checked ? cur.filter((x) => x !== r) : [...cur, r],
                                  );
                                }}
                                className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
                                  checked
                                    ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                                    : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300"
                                }`}
                              >
                                <input type="checkbox" readOnly checked={checked} className="accent-emerald-600 pointer-events-none" />
                                {r === "HR_HEAD" ? "HR Admin" : r === "MANAGER" ? "Manager" : "Standard Employee"}
                              </button>
                            );
                          })}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Effective permissions = primary role + additional roles (applies without re-login). Owner-only setting.
                      </p>
                    </div>

                    {/* v3.40.0 — multiple reporting managers: the select above
                        stays the PRIMARY manager (approvals, org chart); tick
                        extra reporting lines here. */}
                    <div className="col-span-2">
                      <FormLabel className="text-xs font-semibold text-slate-600">
                        Additional Reporting Managers <span className="font-normal text-slate-400">— optional extra reporting lines</span>
                      </FormLabel>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        The primary and every additional manager can approve leave &amp; attendance for this employee.
                      </p>
                      {managers.filter((mgr) => mgr.id !== employee?.id).length === 0 ? (
                        <p className="text-[11px] text-slate-400 mt-1.5">No other employees available.</p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1.5 max-h-36 overflow-y-auto pr-1">
                          {managers
                            .filter((mgr) => mgr.id !== employee?.id && mgr.id !== form.watch("reportingManagerId"))
                            .map((mgr) => {
                              const checked = (form.watch("additionalManagerIds") ?? []).includes(mgr.id);
                              return (
                                <label
                                  key={mgr.id}
                                  className={`flex items-center gap-2 h-8 px-2.5 rounded-lg border text-xs cursor-pointer ${
                                    checked
                                      ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                                      : "border-slate-200 bg-white text-slate-600 hover:border-emerald-300"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      const cur = form.getValues("additionalManagerIds") ?? [];
                                      form.setValue(
                                        "additionalManagerIds",
                                        checked ? cur.filter((x) => x !== mgr.id) : [...cur, mgr.id],
                                      );
                                    }}
                                    className="accent-emerald-600"
                                  />
                                  <span className="truncate">
                                    {mgr.firstName} {mgr.lastName}
                                    <span className="text-slate-400"> · {mgr.role.replace('_', ' ').toLowerCase()}</span>
                                  </span>
                                </label>
                              );
                            })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* SECTION: Employment Profile (v3.10.0) */}
                <div className="border-t border-slate-100 pt-4 space-y-4">
                  <div className="flex items-center gap-2">
                    <Briefcase className="h-4 w-4 text-emerald-600" />
                    <h4 className="text-sm font-semibold text-slate-800">Employment Profile</h4>
                    <span className="text-[11px] text-slate-400">— career dates, qualifications & expertise</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <FormField control={form.control} name="dateOfBirth" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Date of Birth</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="dateOfMarriage" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Date of Marriage</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="promotionDate" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Promotion Date</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="lastAppraisalDate" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Last Appraisal On</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="lastIncrementDate" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Salary Increment Date</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="skillUpgradeRequestDate" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Skill Upgradation Request Date</FormLabel>
                        <FormControl><Input type="date" {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="qualification" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Qualification</FormLabel>
                        <FormControl><Input {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" placeholder="e.g. B.Com, DU 2019" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="pastExperience" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Past Experience</FormLabel>
                        <FormControl><Input {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" placeholder="e.g. 5 years at ABC Corp" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="technicalQualifications" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Technical Qualifications</FormLabel>
                        <FormControl><Input {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" placeholder="e.g. Tally, AWS CCP" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <FormField control={form.control} name="areaOfExpertise" render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-slate-600">Area of Operation / Expertise</FormLabel>
                        <FormControl><Input {...field} value={field.value ?? ""} className="h-9 text-sm border-slate-200 rounded-lg bg-white" placeholder="e.g. Payroll operations" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  </div>
                </div>


                <div className="flex justify-end pt-2">
                  <Button type="submit" disabled={isSubmitting} className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium px-6 py-2 rounded-lg transition-all shadow-sm">
                    {isSubmitting ? <><Loader2 className="mr-2 size-4 animate-spin" />Saving...</> : "Save changes"}
                  </Button>
                </div>
              </form>
            </Form>
          </TabsContent>

          {/* TAB: SKILLS */}
          <TabsContent value="skills" className="space-y-4 focus-visible:outline-none">
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-800">Current Skills & Certifications</h4>
              <div className="space-y-1.5 max-h-48 overflow-y-auto border rounded-md p-2 bg-slate-50 min-h-[80px]">
                {isLoadingEmployee ? (
                  <div className="space-y-1.5 p-1">
                    <Skeleton className="h-8 w-full rounded" />
                    <Skeleton className="h-8 w-full rounded" />
                  </div>
                ) : !fullEmployee?.skills?.length ? (
                  <p className="text-xs text-slate-500 py-4 text-center">No skills added yet.</p>
                ) : (
                  fullEmployee.skills.map((skill: any) => (
                    <div key={skill.id} className="flex justify-between items-center bg-white p-2 rounded border text-xs">
                      <div>
                        <span className="font-semibold text-slate-800">{skill.name}</span>
                        <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-medium capitalize text-[10px]">
                          {(skill.proficiencyLevel || "").toLowerCase()}
                        </span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 text-red-500 hover:text-red-700 hover:bg-red-50"
                        onClick={() => deleteSkillMutation.mutate(skill.id)}
                        disabled={deleteSkillMutation.isPending}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="flex gap-2 items-end bg-slate-50 p-3 rounded-md border text-xs">
              <div className="flex-1 space-y-1">
                <label className="text-xs font-medium text-slate-700">Skill Name</label>
                <Input
                  placeholder="React.js"
                  className="h-8 text-xs bg-white"
                  value={skillForm.name}
                  onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })}
                />
              </div>
              <div className="w-28 space-y-1">
                <label className="text-xs font-medium text-slate-700">Proficiency</label>
                <select
                  className="w-full h-8 border-slate-200 rounded-md p-1 bg-white border text-xs outline-none"
                  value={skillForm.proficiencyLevel}
                  onChange={(e) => setSkillForm({ ...skillForm, proficiencyLevel: e.target.value })}
                >
                  <option value="BEGINNER">Beginner</option>
                  <option value="INTERMEDIATE">Intermediate</option>
                  <option value="ADVANCED">Advanced</option>
                  <option value="EXPERT">Expert</option>
                </select>
              </div>
              <Button
                size="sm"
                className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs"
                onClick={() => addSkillMutation.mutate(skillForm)}
                disabled={!skillForm.name || addSkillMutation.isPending}
              >
                <Plus className="w-3.5 h-3.5 mr-1" /> Add
              </Button>
            </div>
          </TabsContent>

          {/* TAB: EMERGENCY */}
          <TabsContent value="contacts" className="space-y-4 focus-visible:outline-none">
            <div className="space-y-2">
              <h4 className="text-sm font-semibold text-slate-800">Current Emergency Contacts</h4>
              <div className="space-y-1.5 max-h-48 overflow-y-auto border rounded-md p-2 bg-slate-50 min-h-[80px]">
                {isLoadingEmployee ? (
                  <div className="space-y-1.5 p-1">
                    <Skeleton className="h-8 w-full rounded" />
                    <Skeleton className="h-8 w-full rounded" />
                  </div>
                ) : !fullEmployee?.emergencyContacts?.length ? (
                  <p className="text-xs text-slate-500 py-4 text-center">No emergency contacts added yet.</p>
                ) : (
                  fullEmployee.emergencyContacts.map((contact: any) => (
                    <div key={contact.id} className="flex justify-between items-center bg-white p-2 rounded border text-xs">
                      <div>
                        <span className="font-semibold text-slate-800">{contact.name}</span>
                        <span className="text-slate-400 mx-1">({contact.relationship})</span>
                        <span className="text-slate-500 font-mono ml-2">{contact.phone}</span>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0 text-red-500 hover:text-red-700 hover:bg-red-50"
                        onClick={() => deleteContactMutation.mutate(contact.id)}
                        disabled={deleteContactMutation.isPending}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 bg-slate-50 p-3 rounded-md border text-xs">
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">Full Name</label>
                  <Input
                    placeholder="Jane Doe"
                    className="h-8 text-xs bg-white"
                    value={contactForm.name}
                    onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">Relationship</label>
                  <Input
                    placeholder="Spouse"
                    className="h-8 text-xs bg-white"
                    value={contactForm.relationship}
                    onChange={(e) => setContactForm({ ...contactForm, relationship: e.target.value })}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700">Phone</label>
                  <Input
                    placeholder="+1 555-0123"
                    className="h-8 text-xs bg-white"
                    value={contactForm.phone}
                    onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex justify-end">
                <Button
                  size="sm"
                  className="h-8 bg-emerald-600 hover:bg-emerald-700 text-white text-xs mt-1"
                  onClick={() => addContactMutation.mutate(contactForm)}
                  disabled={!contactForm.name || !contactForm.phone || addContactMutation.isPending}
                >
                  <Plus className="w-3.5 h-3.5 mr-1" /> Add Contact
                </Button>
              </div>
            </div>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
