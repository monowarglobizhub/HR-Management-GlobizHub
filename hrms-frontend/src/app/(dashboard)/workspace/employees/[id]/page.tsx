"use client";

import React, { useState, useEffect, useRef } from "react";
import { useParams, useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import api, { resolveAssetUrl, employeesApi, organizationApi, API_BASE_URL } from "@/lib/api";
import { authApi } from "@/lib/api/auth";
import type { Branch } from "@/lib/api/organization";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import {
  ArrowLeft,
  Loader2,
  Save,
  CheckCircle2,
  AlertCircle,
  Plus,
  Trash2,
  GraduationCap,
  ShieldAlert,
  Briefcase,
  LogOut,
  User,
  Mail,
  Building,
  MapPin,
  FileText,
  IdCard,
  Phone,
  ExternalLink,
  Send,
  Clock,
  KeyRound,
  Copy,
  MessageCircle,
  RefreshCw,
  Landmark,
  Camera } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useModulePermission } from "@/context/PermissionContext";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ProfileSkeleton } from "@/components/skeletons";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import Link from "next/link";

const employeeEditSchema = z.object({
  firstName: z.string().min(2, "First name is required"),
  lastName: z.string().min(2, "Last name is required"),
  // Email is optional now — some staff (e.g. security guards) have no email
  // and log in with an admin-issued login username / employee code instead.
  email: z.union([z.string().email("Invalid email address"), z.literal("")]),
  role: z.enum(["SUPER_ADMIN", "HR_HEAD", "OWNER", "MANAGER", "EMPLOYEE", "ACCOUNTANT"]),
  reportingManagerId: z.string().optional().nullable(),
  // "auto" means the branch is inherited from the department; an explicit
  // branch id assigns it directly (branch is the root org unit).
  branchId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  designationId: z.string().optional().nullable(),
  employeeCode: z.string().optional().nullable(),
  uanNumber: z.string().optional().nullable(),
  esicIpNumber: z.string().optional().nullable(),
  establishmentId: z.string().optional().nullable(),
  // v3.43.0 — bank details (salary disbursement). Encrypted at rest; the
  // backend only accepts writes from owner / HR / platform-admin / accountant.
  bankName: z.string().optional().nullable(),
  accountNumber: z.string().optional().nullable(),
  ifscCode: z.string().optional().nullable(),
  panNumber: z.string().optional().nullable(),
  nationalId: z.string().optional().nullable(),
  pfAccountNumber: z.string().optional().nullable(),
  isFieldStaff: z.boolean().optional(),
  // ---- Employment profile (v3.10.0) — the CEO's 20-point record ----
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
  // v3.25.0 — Date of Joining (owner: everyone incl. self; HR: others only)
  joiningDate: z.string().optional().nullable(),
});

type EmployeeEditFormValues = z.infer<typeof employeeEditSchema>;

// Sentinel for "inherit the branch from the department".
const BRANCH_AUTO = "auto";

// "2026-05-04T00:00:00.000Z" → "2026-05-04" for <Input type="date">
function toDateInput(d: any): string {
  if (!d) return "";
  try {
    return new Date(d).toISOString().split("T")[0];
  } catch {
    return "";
  }
}

function formatDateIN(d: any): string {
  if (!d) return "—";
  try {
    return new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  } catch {
    return "—";
  }
}

// Employment type code → display label
const EMPLOYMENT_TYPE_LABELS: Record<string, string> = {
  FULL_TIME: "Full-time",
  PART_TIME: "Part-time",
  INTERN: "Intern",
  CONTRACT: "Contract",
};

// joiningDate + probationMonths → "YYYY-MM-DD" (null when either is missing)
function deriveProbationEnd(joiningDate: any, probationMonths: any): string | null {
  if (!joiningDate) return null;
  const months = Number(probationMonths);
  if (!Number.isFinite(months) || months < 0) return null;
  try {
    const d = new Date(joiningDate);
    if (isNaN(d.getTime())) return null;
    d.setMonth(d.getMonth() + months);
    return d.toISOString().split("T")[0];
  } catch {
    return null;
  }
}

export default function EmployeeDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const employeeId = params.id as string;
  const queryClient = useQueryClient();
  // v3.32.1 — admin photo upload for this employee
  const photoInputRef = useRef<HTMLInputElement>(null);
  const photoUploadMutation = useMutation({
    mutationFn: async (file: File) => {
      return employeesApi.uploadPhotoFor(employeeId, file);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.invalidateQueries({ queryKey: ["userProfileBase"] });
    },
  });

  const [feedbackMessage, setFeedbackMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Login Access card state (admin-issued logins for staff without email)
  const canManageEmployees = useModulePermission("employees", "edit");
  const [loginUsernameDraft, setLoginUsernameDraft] = useState("");
  const [passwordPanelOpen, setPasswordPanelOpen] = useState(false);
  const [passwordDraft, setPasswordDraft] = useState("");
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null);
  const [loginAccessCopied, setLoginAccessCopied] = useState(false);

  // v3.37.0 — WhatsApp sharing: staff without email get their login details
  // or a one-time password reset link (with expiry) straight on WhatsApp.
  const [waReset, setWaReset] = useState<{ resetUrl: string; expiresAt: string; expiresInMinutes: number; name: string; loginId: string | null } | null>(null);
  const [waResetLoading, setWaResetLoading] = useState(false);
  const [waResetError, setWaResetError] = useState<string | null>(null);
  const [waCopied, setWaCopied] = useState(false);
  // The password the admin just saved (typed, not auto-generated) — kept so
  // it can be shared on WhatsApp exactly once.
  const [lastSavedPassword, setLastSavedPassword] = useState<string | null>(null);
  const [waExpiryMinutes, setWaExpiryMinutes] = useState(60);

  // Journey & Salary card drafts (employment type / probation months)
  const [journeyTypeDraft, setJourneyTypeDraft] = useState("");
  const [journeyProbationDraft, setJourneyProbationDraft] = useState("");

  // Form states for supplementary tabs
  const [skillForm, setSkillForm] = useState({ name: "", proficiencyLevel: "INTERMEDIATE" });
  const [contactForm, setContactForm] = useState({ name: "", relationship: "", phone: "" });
  const [historyForm, setHistoryForm] = useState({
    companyName: "",
    jobTitle: "",
    startDate: "",
    endDate: "",
    reasonForLeaving: "",
  });
  const [exitForm, setExitForm] = useState({
    exitDate: "",
    reason: "RESIGNED",
    notes: "",
  });
  const [credentialForm, setCredentialForm] = useState({
    title: "",
    credentialType: "MEDICAL_COUNCIL_REGISTRATION",
    registrationNumber: "",
    issuingAuthority: "",
    issueDate: "",
    expiryDate: "",
    doesNotExpire: false,
  });

  // State for dropdown options
  const [managers, setManagers] = useState<any[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [designations, setDesignations] = useState<any[]>([]);
  const [establishments, setEstablishments] = useState<any[]>([]);

  // Fetch dropdown lookup data
  useEffect(() => {
    api
      .get("/employees")
      .then((res) => setManagers(res.data))
      .catch((err) => console.error("Failed to load managers", err));

    organizationApi
      .getBranches()
      .then((res) => setBranches(res || []))
      .catch((err) => console.error("Failed to load branches", err));

    api
      .get("/organization/departments")
      .then((res) => setDepartments(res.data))
      .catch((err) => console.error("Failed to load departments", err));

    api
      .get("/organization/designations")
      .then((res) => setDesignations(res.data))
      .catch((err) => console.error("Failed to load designations", err));

    api
      .get("/payroll/statutory/establishments")
      .then((res) => setEstablishments(res.data))
      .catch((err) => console.error("Failed to load establishments", err));
  }, []);

  // Fetch full employee details
  const {
    data: employee,
    isLoading: isLoadingEmployee,
    refetch,
  } = useQuery({
    queryKey: ["employeeDetails", employeeId],
    queryFn: () => employeesApi.getById(employeeId),
    enabled: Boolean(employeeId),
  });

  // Fetch login access (username / invite state) — admins/managers only
  const {
    data: loginAccess,
    isLoading: isLoadingLoginAccess,
    refetch: refetchLoginAccess,
  } = useQuery({
    queryKey: ["employeeLoginAccess", employeeId],
    queryFn: () => employeesApi.getLoginAccess(employeeId),
    enabled: Boolean(employeeId) && canManageEmployees,
  });

  // Prefill the login username input once login access data arrives
  useEffect(() => {
    if (loginAccess) {
      setLoginUsernameDraft(loginAccess.loginUsername || "");
    }
  }, [loginAccess]);

  // Journey & Salary — prefill the edit drafts once employee data arrives
  useEffect(() => {
    if (employee) {
      setJourneyTypeDraft((employee as any).employmentType || "");
      setJourneyProbationDraft(
        (employee as any).probationMonths != null ? String((employee as any).probationMonths) : ""
      );
    }
  }, [employee]);

  // Journey & Salary — derived probation timeline facts
  const journeyProbationEnd = deriveProbationEnd((employee as any)?.joiningDate, (employee as any)?.probationMonths);
  const journeyIsConfirmed = Boolean((employee as any)?.confirmationDate);
  const journeyOnProbation =
    !journeyIsConfirmed && journeyProbationEnd !== null && new Date(journeyProbationEnd) > new Date();

  // Journey & Salary — save guard (nothing to save, or probation months outside 0-36)
  const journeyMonths = Number(journeyProbationDraft);
  const journeySaveDisabled =
    (journeyTypeDraft === "" && journeyProbationDraft.trim() === "") ||
    (journeyProbationDraft.trim() !== "" &&
      (!Number.isFinite(journeyMonths) || journeyMonths < 0 || journeyMonths > 36));

  // Save login access changes (username and/or password)
  const updateLoginAccessMutation = useMutation({
    mutationFn: async (input: { loginUsername?: string; password?: string; autoGenerate?: boolean }) => {
      return employeesApi.updateLoginAccess(employeeId, input);
    },
    onSuccess: (data: any, variables: { loginUsername?: string; password?: string; autoGenerate?: boolean }) => {
      if (data?.generatedPassword) {
        setGeneratedPassword(data.generatedPassword);
      }
      // v3.37.0 — remember the password that was just saved so it can be
      // shared on WhatsApp once (typed passwords are never stored readable).
      if (variables?.password) {
        setLastSavedPassword(variables.password);
        setGeneratedPassword(null);
      } else if (!variables?.autoGenerate) {
        setLastSavedPassword(null);
      }
      setPasswordDraft("");
      setPasswordPanelOpen(false);
      setFeedbackMessage({
        type: "success",
        text: data?.generatedPassword
          ? "Login access updated — copy the generated password below, it is shown only once."
          : "Login access updated successfully!",
      });
      setTimeout(() => setFeedbackMessage(null), 6000);
      refetchLoginAccess();
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
    },
    onError: (error: any) => {
      setFeedbackMessage({
        type: "error",
        text: error.response?.data?.message || "Failed to update login access",
      });
      setTimeout(() => setFeedbackMessage(null), 5000);
    },
  });

  // ===================== v3.37.0 — WHATSAPP SHARING =====================
  // Staff without email get their login details / a one-time reset link on
  // WhatsApp. wa.me opens a chat with the ready-made message pre-filled; a
  // copy fallback covers profiles without a mobile number.
  const waPhoneDigits = String((employee as any)?.phone || "").replace(/\D/g, "");
  const waTarget = waPhoneDigits.length === 10 ? `91${waPhoneDigits}` : waPhoneDigits;
  const waLoginId = loginAccess?.loginUsername || (employee as any)?.employeeCode || "";
  const waPortalUrl = typeof window !== "undefined" ? `${window.location.origin}/login` : "/login";
  const waSharedPassword = lastSavedPassword || generatedPassword;

  const waBuildUrl = (message: string) =>
    waTarget ? `https://wa.me/${waTarget}?text=${encodeURIComponent(message)}` : null;

  const waLoginMessage = [
    `Hi ${(employee as any)?.firstName || "there"} 👋`,
    "",
    `Your HR portal login details:`,
    `🔗 Login page: ${waPortalUrl}`,
    `👤 Login ID: ${waLoginId || "(your Employee ID)"}`,
    ...(waSharedPassword ? [`🔑 Password: ${waSharedPassword}`] : []),
    "",
    `Please change your password after first login.`,
  ].join("\n");

  const waCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setWaCopied(true);
      setTimeout(() => setWaCopied(false), 2000);
    } catch {
      // Clipboard unavailable — ignore
    }
  };

  const waGenerateResetLink = async () => {
    setWaResetLoading(true);
    setWaResetError(null);
    try {
      const res = await employeesApi.whatsappResetLink(employeeId, waExpiryMinutes);
      setWaReset(res);
    } catch (e: any) {
      setWaResetError(e?.response?.data?.message || "Could not generate a reset link.");
    } finally {
      setWaResetLoading(false);
    }
  };

  const waResetMessage = waReset
    ? [
        `Hi ${waReset.name || (employee as any)?.firstName || "there"},`,
        "",
        `Reset your HR portal password using this one-time link:`,
        `${waReset.resetUrl}`,
        "",
        `⏳ Valid until: ${new Date(waReset.expiresAt).toLocaleString()}`,
        `👤 Login ID: ${waReset.loginId || waLoginId || "(your Employee ID)"}`,
        "",
        `If you didn't ask for this, please ignore this message.`,
      ].join("\n")
    : null;
  // =====================================================================

  // Mutation: Update journey (employment type / probation length)
  const updateJourneyMutation = useMutation({
    mutationFn: async (input: { employmentType?: string; probationMonths?: number }) => {
      return employeesApi.update(employeeId, input);
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      refetch();
      setFeedbackMessage({ type: "success", text: data?.message || "Journey updated" });
      setTimeout(() => setFeedbackMessage(null), 4000);
    },
    onError: (error: any) => {
      setFeedbackMessage({
        type: "error",
        text: error.response?.data?.message || "Failed to update journey",
      });
      setTimeout(() => setFeedbackMessage(null), 5000);
    },
  });

  // Mutation: Confirm probation (PATCH /employees/:id/confirm-probation — 400 when already confirmed)
  const confirmProbationMutation = useMutation({
    mutationFn: async () => {
      return api.patch(`/employees/${employeeId}/confirm-probation`);
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      refetch();
      setFeedbackMessage({ type: "success", text: data?.message || "Probation confirmed" });
      setTimeout(() => setFeedbackMessage(null), 4000);
    },
    onError: (error: any) => {
      setFeedbackMessage({
        type: "error",
        text: error.response?.data?.message || "Failed to confirm probation",
      });
      setTimeout(() => setFeedbackMessage(null), 5000);
    },
  });

  const form = useForm<EmployeeEditFormValues>({
    resolver: zodResolver(employeeEditSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      role: "EMPLOYEE",
      reportingManagerId: "none",
      branchId: "auto",
      departmentId: "none",
      designationId: "none",
      employeeCode: "",
      uanNumber: "",
      esicIpNumber: "",
      establishmentId: "none",
      bankName: "",
      accountNumber: "",
      ifscCode: "",
      panNumber: "",
      nationalId: "",
      pfAccountNumber: "",
      isFieldStaff: false,
      dateOfBirth: "",
      pastExperience: "",
      qualification: "",
      technicalQualifications: "",
      areaOfExpertise: "",
      dateOfMarriage: "",
      promotionDate: "",
      lastAppraisalDate: "",
      lastIncrementDate: "",
      skillUpgradeRequestDate: "",
      joiningDate: "",
    },
  });

  // Additional Reporting Managers state (multi-manager support)
  const [additionalManagerIds, setAdditionalManagerIds] = useState<string[]>([]);
  const [managerPickerSearch, setManagerPickerSearch] = useState("");

  // Populate edit form once employee data arrives
  useEffect(() => {
    if (employee) {
      const links = Array.isArray((employee as any).reportingManagerLinks)
        ? (employee as any).reportingManagerLinks
        : [];
      const primaryId = employee.reportingManagerId || "";
      setAdditionalManagerIds(
        links
          .map((l: any) => l.managerId || l.manager?.id)
          .filter((id: string) => !!id && id !== primaryId && id !== employeeId),
      );
      const activeStatProfile = employee.statutoryProfiles?.[0];
      form.reset({
        firstName: employee.firstName || "",
        lastName: employee.lastName || "",
        email: employee.email || "",
        role: employee.role || "EMPLOYEE",
        reportingManagerId: employee.reportingManagerId || employee.reportingManager?.id || "none",
        branchId: employee.branchId || "auto",
        departmentId: employee.departmentId || employee.department?.id || "none",
        designationId: employee.designationId || employee.designation?.id || "none",
        employeeCode: employee.employeeCode || "",
        uanNumber: employee.uanNumber || activeStatProfile?.epfoUan || "",
        esicIpNumber: activeStatProfile?.esicIpNumber || "",
        establishmentId: activeStatProfile?.establishmentId || "none",
        bankName: employee.bankName || "",
        accountNumber: employee.accountNumber || "",
        ifscCode: employee.ifscCode || "",
        panNumber: employee.panNumber || "",
        nationalId: employee.nationalId || "",
        pfAccountNumber: employee.pfAccountNumber || "",
        isFieldStaff: (employee as any).isFieldStaff ?? false,
        dateOfBirth: toDateInput(employee.dateOfBirth),
        pastExperience: employee.pastExperience || "",
        qualification: employee.qualification || "",
        technicalQualifications: employee.technicalQualifications || "",
        areaOfExpertise: employee.areaOfExpertise || "",
        dateOfMarriage: toDateInput(employee.dateOfMarriage),
        promotionDate: toDateInput(employee.promotionDate),
        lastAppraisalDate: toDateInput(employee.lastAppraisalDate),
        lastIncrementDate: toDateInput(employee.lastIncrementDate),
        skillUpgradeRequestDate: toDateInput(employee.skillUpgradeRequestDate),
        joiningDate: employee.joiningDate ? String(employee.joiningDate).slice(0, 10) : "",
      });
    }
  }, [employee, form]);

  // Watch the branch so Department options can react to it. "auto" means the
  // branch is inherited from the department — show all departments then.
  // v3.35.1 fix — ALL departments stay visible when a branch is picked
  // (branch-matching sort first, others carry a branch label). The old hard
  // filter emptied the dropdown whenever the employee's branch had no
  // matching departments — the "department list not showing" bug.
  const selectedBranchId = form.watch("branchId") || "auto";
  const visibleDepartments =
    selectedBranchId && selectedBranchId !== "auto"
      ? [
          ...departments.filter((d) => d.branch?.id === selectedBranchId),
          ...departments.filter((d) => d.branch?.id !== selectedBranchId),
        ]
      : departments;

  // On branch change, drop a selected department that belongs to another branch.
  function handleBranchChange(value: string | null) {
    const branchId = value || "auto";
    form.setValue("branchId", branchId);
    if (branchId === "auto") return;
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
    if (selectedBranchId && selectedBranchId !== "auto") {
      const dept = departments.find((d) => d.id === deptId);
      if (dept?.branch?.id && dept.branch.id !== selectedBranchId) {
        form.setValue("branchId", "auto");
      }
    }
  }

  // v3.25.0 — DOJ edit permission: the owner/platform-admin may set it for
  // everyone including themselves; HR may set it for everyone EXCEPT
  // themselves; every other role sees it read-only.
  const { data: meProfile } = useQuery({
    queryKey: ["authMe", employeeId],
    queryFn: authApi.getMe as any,
    staleTime: 60_000,
  });
  const canEditDOJ =
    !!meProfile &&
    ((meProfile as any).role === "OWNER" ||
      (meProfile as any).role === "SUPER_ADMIN" ||
      ((meProfile as any).role === "HR_HEAD" &&
        (meProfile as any).id !== employeeId));

  // v3.45.0 — bank details are encrypted PII: only owner / HR / platform-admin
  // / accountant (primary role OR extraRoles) may view the full values and save them.
  const canEditBank =
    !!meProfile &&
    (() => {
      const roles = new Set<string>([
        ...((meProfile as any).role ? [(meProfile as any).role] : []),
        ...(Array.isArray((meProfile as any).extraRoles)
          ? (meProfile as any).extraRoles
          : []),
      ]);
      return ["OWNER", "SUPER_ADMIN", "HR_HEAD", "ACCOUNTANT"].some((r) =>
        roles.has(r),
      );
    })();

  // Mutation: Update Employee Details
  const updateDetailsMutation = useMutation({
    mutationFn: async (values: EmployeeEditFormValues) => {
      const { email, ...restValues } = values;
      const payload = {
        ...restValues,
        // Employees without an email keep email null — omit the key when blank
        // instead of sending an invalid empty address.
        ...(email && email.trim() ? { email: email.trim() } : {}),
        // "auto" (or empty) sends '' which clears the direct branch — the
        // employee's branch then comes from their department.
        branchId: !values.branchId || values.branchId === "auto" ? "" : values.branchId,
        departmentId: values.departmentId === "none" || !values.departmentId ? null : values.departmentId,
        reportingManagerId: values.reportingManagerId === "none" || !values.reportingManagerId ? null : values.reportingManagerId,
        // Persist FULL reporting-manager set (primary first + additional managers)
        reportingManagerIds: Array.from(
          new Set(
            [
              values.reportingManagerId && values.reportingManagerId !== "none"
                ? values.reportingManagerId
                : null,
              ...additionalManagerIds,
            ].filter((id): id is string => !!id && id !== employeeId),
          ),
        ),
        designationId: values.designationId === "none" || !values.designationId ? null : values.designationId,
        employeeCode: values.employeeCode ? values.employeeCode.trim() : null,
        uanNumber: values.uanNumber ? values.uanNumber.trim() : null,
        esicIpNumber: values.esicIpNumber ? values.esicIpNumber.trim() : null,
        establishmentId: values.establishmentId === "none" || !values.establishmentId ? null : values.establishmentId,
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
        // v3.25.0 — send DOJ only when the viewer is allowed to change it
        joiningDate:
          canEditDOJ && values.joiningDate ? values.joiningDate : undefined,
        // v3.43.0 — bank details: send ONLY when the viewer may edit them and
        // a value actually changed — masked placeholders must never round-trip
        // over the real encrypted values.
        ...(canEditBank &&
        (() => {
          const prev = employee as any;
          const bank: Record<string, string | null> = {
            bankName: values.bankName?.trim() || null,
            accountNumber: values.accountNumber?.trim() || null,
            ifscCode: values.ifscCode?.trim().toUpperCase() || null,
            panNumber: values.panNumber?.trim().toUpperCase() || null,
            nationalId: values.nationalId?.trim() || null,
            pfAccountNumber: values.pfAccountNumber?.trim() || null,
          };
          const changed = Object.entries(bank).some(
            ([k, v]) => (prev[k] ?? "") !== (v ?? ""),
          );
          return changed ? bank : {};
        })()),
      };
      return await employeesApi.update(employeeId, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      refetch();
      setFeedbackMessage({ type: "success", text: "Employee details updated successfully!" });
      setTimeout(() => setFeedbackMessage(null), 4000);
    },
    onError: (error: any) => {
      setFeedbackMessage({
        type: "error",
        text: error.response?.data?.message || "Failed to update employee details",
      });
    },
  });

  // Mutation: Add Skill
  const addSkillMutation = useMutation({
    mutationFn: async (data: any) => {
      await employeesApi.addSkill(employeeId, data);
    },
    onSuccess: () => {
      refetch();
      setSkillForm({ name: "", proficiencyLevel: "INTERMEDIATE" });
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Skill added successfully!" });
      setTimeout(() => setFeedbackMessage(null), 3000);
    },
    onError: (error: any) => {
      setFeedbackMessage({ type: "error", text: error.response?.data?.message || "Failed to add skill" });
    },
  });

  // Mutation: Delete Skill
  const deleteSkillMutation = useMutation({
    mutationFn: async (skillId: string) => {
      await employeesApi.removeSkill(employeeId, skillId);
    },
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Skill removed successfully!" });
      setTimeout(() => setFeedbackMessage(null), 3000);
    },
  });

  // Mutation: Add Emergency Contact
  const addContactMutation = useMutation({
    mutationFn: async (data: any) => {
      await employeesApi.addEmergencyContact(employeeId, data);
    },
    onSuccess: () => {
      refetch();
      setContactForm({ name: "", relationship: "", phone: "" });
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Emergency contact added successfully!" });
      setTimeout(() => setFeedbackMessage(null), 3000);
    },
    onError: (error: any) => {
      setFeedbackMessage({ type: "error", text: error.response?.data?.message || "Failed to add contact" });
    },
  });

  // Mutation: Delete Emergency Contact
  const deleteContactMutation = useMutation({
    mutationFn: async (contactId: string) => {
      await employeesApi.removeEmergencyContact(employeeId, contactId);
    },
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Emergency contact removed!" });
      setTimeout(() => setFeedbackMessage(null), 3000);
    },
  });

  // Mutation: Add Employment History
  const addHistoryMutation = useMutation({
    mutationFn: async (data: any) => {
      await api.post(`/employees/${employeeId}/history`, data);
    },
    onSuccess: () => {
      refetch();
      setHistoryForm({ companyName: "", jobTitle: "", startDate: "", endDate: "", reasonForLeaving: "" });
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Employment history record added!" });
      setTimeout(() => setFeedbackMessage(null), 3000);
    },
    onError: (error: any) => {
      setFeedbackMessage({ type: "error", text: error.response?.data?.message || "Failed to record history" });
    },
  });

  // Mutation: Delete Employment History
  const deleteHistoryMutation = useMutation({
    mutationFn: async (historyId: string) => {
      await employeesApi.removeHistory(employeeId, historyId);
    },
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Employment history record removed!" });
      setTimeout(() => setFeedbackMessage(null), 3000);
    },
    onError: (error: any) => {
      setFeedbackMessage({ type: "error", text: error.response?.data?.message || "Failed to remove history" });
    },
  });

  // Mutation: Add Professional Credential
  const addCredentialMutation = useMutation({
    mutationFn: async (data: any) => {
      await api.post("/credentials", {
        ...data,
        employeeId,
        issueDate: data.issueDate ? new Date(data.issueDate).toISOString() : undefined,
        expiryDate: data.expiryDate && !data.doesNotExpire ? new Date(data.expiryDate).toISOString() : undefined,
      });
    },
    onSuccess: () => {
      refetch();
      setCredentialForm({
        title: "",
        credentialType: "MEDICAL_COUNCIL_REGISTRATION",
        registrationNumber: "",
        issuingAuthority: "",
        issueDate: "",
        expiryDate: "",
        doesNotExpire: false,
      });
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Professional credential added successfully!" });
      setTimeout(() => setFeedbackMessage(null), 3000);
    },
    onError: (error: any) => {
      setFeedbackMessage({ type: "error", text: error.response?.data?.message || "Failed to add credential" });
    },
  });

  // Mutation: Delete Professional Credential
  const deleteCredentialMutation = useMutation({
    mutationFn: async (credentialId: string) => {
      await api.delete(`/credentials/${credentialId}`);
    },
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Credential removed successfully!" });
      setTimeout(() => setFeedbackMessage(null), 3000);
    },
    onError: (error: any) => {
      setFeedbackMessage({ type: "error", text: error.response?.data?.message || "Failed to remove credential" });
    },
  });

  // Mutation: Process Offboarding / Exit
  const exitMutation = useMutation({
    mutationFn: async (data: any) => {
      await employeesApi.processExit(employeeId, data);
    },
    onSuccess: () => {
      refetch();
      queryClient.invalidateQueries({ queryKey: ["employeeDetails", employeeId] });
      setFeedbackMessage({ type: "success", text: "Offboarding processed and access updated." });
      setTimeout(() => setFeedbackMessage(null), 4000);
    },
    onError: (error: any) => {
      setFeedbackMessage({ type: "error", text: error.response?.data?.message || "Failed to process exit" });
    },
  });

  // Mutation: Resend Onboarding Invitation
  const resendInviteMutation = useMutation({
    mutationFn: async () => {
      return employeesApi.resendInvite(employeeId);
    },
    onSuccess: (data: any) => {
      setFeedbackMessage({
        type: "success",
        text: data?.message || `Invitation email resent successfully to ${employee.email}`,
      });
      setTimeout(() => setFeedbackMessage(null), 5000);
    },
    onError: (error: any) => {
      setFeedbackMessage({
        type: "error",
        text: error.response?.data?.message || "Failed to resend invitation email",
      });
      setTimeout(() => setFeedbackMessage(null), 5000);
    },
  });

  const getProfilePhotoUrl = (photoPath?: string) => {
    // v3.32.1 — delegate to resolveAssetUrl: prefixes the API origin AND
    // re-anchors legacy localhost-absolute rows that used to 404.
    return resolveAssetUrl(photoPath);
  };

  const getInitials = (firstName?: string, lastName?: string) => {
    if (!firstName) return "E";
    return `${firstName.charAt(0)}${lastName?.charAt(0) || ""}`.toUpperCase();
  };

  const getBadgeStyle = (role: string, designationColor?: string) => {
    if (designationColor) {
      return {
        backgroundColor: `${designationColor}15`,
        color: designationColor,
        borderColor: `${designationColor}30`,
      };
    }
    const roleColors: Record<string, string> = {
      SUPER_ADMIN: "#EA580C",
      HR_HEAD: "#DB2777",
      OWNER: "#7C3AED",
      MANAGER: "#2563EB",
      EMPLOYEE: "#059669",
    };
    const color = roleColors[role] || "#4B5563";
    return {
      backgroundColor: `${color}15`,
      color: color,
      borderColor: `${color}30`,
    };
  };

  if (isLoadingEmployee) {
    return <ProfileSkeleton />;
  }

  if (!employee) {
    return (
      <div className="p-8 max-w-5xl mx-auto text-center space-y-4">
        <AlertCircle className="h-12 w-12 text-destructive mx-auto" />
        <h2 className="text-2xl font-bold text-foreground">Employee Not Found</h2>
        <p className="text-muted-foreground">The requested employee could not be found or you do not have permission.</p>
        <Link href="/workspace/employees">
          <Button variant="outline" className="mt-2">
            <ArrowLeft className="h-4 w-4 mr-2" /> Back to Directory
          </Button>
        </Link>
      </div>
    );
  }

  const roleBadgeStyle = getBadgeStyle(employee.role, employee.designation?.color);
  const designationName = employee.designation?.name || employee.role?.replace("_", " ").toLowerCase();

  return (
    <div className="p-6 md:p-8 max-w-6xl mx-auto space-y-6">
      {/* Top Navigation & Back Link */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <Link
          href="/workspace/employees"
          className="inline-flex items-center text-sm font-medium text-muted-foreground hover:text-foreground transition-colors group"
        >
          <ArrowLeft className="h-4 w-4 mr-2 transition-transform group-hover:-translate-x-1" />
          Back to Employee Directory
        </Link>

        <div className="flex items-center gap-3">
          {employee.employmentStatus === "INVITED" && (
            <Button
              variant="outline"
              size="sm"
              className="gap-2 border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 shadow-sm cursor-pointer"
              onClick={() => resendInviteMutation.mutate()}
              disabled={resendInviteMutation.isPending}
            >
              {resendInviteMutation.isPending ? (
                <Loader2 className="h-4 w-4 animate-spin text-amber-600" />
              ) : (
                <Send className="h-4 w-4 text-amber-600" />
              )}
              Resend Invitation
            </Button>
          )}
          <Link href={`/workspace/employees/${employeeId}/documents`}>
            <Button variant="outline" size="sm" className="gap-2 border-border shadow-sm cursor-pointer">
              <FileText className="h-4 w-4 text-primary" />
              Documents
              <ExternalLink className="h-3 w-3 opacity-60" />
            </Button>
          </Link>
          <Link href="/workspace/attendance" title="View company attendance register">
            <Button variant="outline" size="sm" className="gap-2 border-border shadow-sm cursor-pointer">
              Attendance
            </Button>
          </Link>
          <Link href="/workspace/leave/admin" title="View leave requests & balances">
            <Button variant="outline" size="sm" className="gap-2 border-border shadow-sm cursor-pointer">
              Leave
            </Button>
          </Link>
          <Link href="/workspace/payroll/admin" title="View payroll & generate payslip">
            <Button variant="outline" size="sm" className="gap-2 border-border shadow-sm cursor-pointer">
              Payroll
            </Button>
          </Link>
          {employee.email ? (
            <a href={`mailto:${employee.email}`}>
              <Button variant="secondary" size="sm" className="gap-2 cursor-pointer">
                <Mail className="h-4 w-4" />
                Email Employee
              </Button>
            </a>
          ) : (
            <Button
              variant="secondary"
              size="sm"
              className="gap-2 cursor-not-allowed opacity-60"
              disabled
              title="No email on file — the employee logs in with admin-issued credentials"
            >
              <Mail className="h-4 w-4" />
              No Email
            </Button>
          )}
        </div>
      </div>

      {/* Profile Header Hero Card */}
      <div className="bg-card border border-border rounded-2xl p-6 shadow-sm relative overflow-hidden">
        <div className="flex flex-col md:flex-row items-start md:items-center gap-6">
          {/* v3.32.1 — admins/HR can upload the employee's photo right here */}
          <div className="relative shrink-0 group">
            <Avatar className="h-24 w-24 border-4 border-background shadow-md">
              <AvatarImage
                src={getProfilePhotoUrl(employee.profilePhoto)}
                alt={`${employee.firstName} ${employee.lastName}`}
                className="object-cover"
              />
              <AvatarFallback className="bg-primary/20 text-foreground font-bold text-2xl">
                {getInitials(employee.firstName, employee.lastName)}
              </AvatarFallback>
            </Avatar>
            <label
              className="absolute bottom-0 right-0 flex items-center justify-center h-8 w-8 rounded-full bg-primary text-primary-foreground shadow-md cursor-pointer hover:bg-primary/90 transition-colors"
              title="Upload photo"
            >
              <Camera className="h-4 w-4" />
              <input
                ref={photoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) photoUploadMutation.mutate(f);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl md:text-3xl font-bold text-foreground truncate">
                {employee.firstName} {employee.lastName}
              </h1>
              <span
                className="px-3 py-0.5 rounded-full text-xs font-semibold border capitalize"
                style={roleBadgeStyle}
              >
                {designationName}
              </span>
              {/* v3.40.0 — additional roles: one compact badge per extra role */}
              {((employee as any).extraRoles || []).map((r: string) => (
                <span
                  key={r}
                  className="px-2 py-0.5 rounded-full text-[10px] font-semibold border capitalize text-muted-foreground"
                  title={`Additional role: ${r}`}
                >
                  + {r.replace("_", " ").toLowerCase()}
                </span>
              ))}
              {employee.employmentStatus && (
                <Badge variant="outline" className="text-[11px] font-mono tracking-wider uppercase">
                  {employee.employmentStatus}
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs md:text-sm text-muted-foreground pt-1">
              <div className="flex items-center gap-1.5">
                <IdCard className="h-4 w-4 text-muted-foreground/70 shrink-0" />
                <span className="font-semibold text-foreground/80">ID:</span>
                <span className="font-mono bg-muted px-1.5 py-0.5 rounded border border-border text-foreground text-xs">
                  {employee.employeeCode || "N/A"}
                </span>
              </div>
              <div className="flex items-center gap-1.5 truncate">
                <Mail className="h-4 w-4 text-muted-foreground/70 shrink-0" />
                {employee.email ? (
                  <span className="truncate">{employee.email}</span>
                ) : (
                  <span className="truncate">
                    {employee.loginUsername || employee.employeeCode || "—"}
                    <span className="ml-1.5 italic text-muted-foreground/60">No email</span>
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Building className="h-4 w-4 text-muted-foreground/70 shrink-0" />
                <span>{employee.department?.name || "Unassigned Dept"}</span>
              </div>
              {(employee.branch?.name || employee.department?.branch?.name) && (
                <div className="flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-muted-foreground/70 shrink-0" />
                  <span className="inline-flex items-center gap-1 bg-muted px-2 py-0.5 rounded-full border border-border text-foreground text-xs font-medium">
                    {employee.branch?.name || employee.department?.branch?.name}
                    {employee.branch?.isHeadquarters && (
                      <span className="text-[10px] uppercase tracking-wider text-primary font-semibold">HQ</span>
                    )}
                  </span>
                </div>
              )}
              {(employee.reportingManager || (employee as any).reportingManagerLinks?.length) && (
                <div className="flex items-center gap-1.5">
                  <User className="h-4 w-4 text-muted-foreground/70 shrink-0" />
                  <span>
                    Manager:{" "}
                    <strong className="text-foreground">
                      {employee.reportingManager
                        ? `${employee.reportingManager.firstName} ${employee.reportingManager.lastName}`
                        : "None"}
                    </strong>
                    {/* v3.40.0 — additional reporting managers (join table) */}
                    {((employee as any).reportingManagerLinks || [])
                      .filter((l: any) => !l.isPrimary)
                      .map((l: any) => (
                        <span key={l.id} className="text-muted-foreground">
                          , {l.manager?.firstName} {l.manager?.lastName}
                        </span>
                      ))}
                  </span>
                </div>
              )}

              {/* UAN & ESIC & Bank Header Badges */}
              <div className="flex items-center gap-2">
                <span className="text-xs bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 px-2 py-0.5 rounded border border-indigo-200 text-[11px] font-mono">
                  UAN: {employee.uanNumber || employee.statutoryProfiles?.[0]?.epfoUan || "Not Added"}
                </span>
                <span className="text-xs bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 px-2 py-0.5 rounded border border-emerald-200 text-[11px] font-mono">
                  ESIC: {employee.statutoryProfiles?.[0]?.esicIpNumber || "Not Added"}
                </span>
                <span className="text-xs bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300 px-2 py-0.5 rounded border border-sky-200 text-[11px] font-mono">
                  {employee.bankName
                    ? `${employee.bankName}${
                        employee.accountNumber
                          ? ` ••${String(employee.accountNumber).slice(-4)}`
                          : ""
                      }`
                    : "Bank Not Added"}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Invited Onboarding Status Banner */}
        {employee.employmentStatus === "INVITED" && (
          <div className="mt-4 p-3.5 bg-amber-50/80 border border-amber-200/90 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
            <div className="flex items-center gap-2.5">
              <Clock className="h-4 w-4 text-amber-600 shrink-0" />
              <div>
                <span className="font-bold">Onboarding Invitation Pending:</span> This employee has not completed their initial password setup and onboarding checklist.
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => resendInviteMutation.mutate()}
              disabled={resendInviteMutation.isPending}
              className="h-8 border-amber-300 text-amber-800 bg-white hover:bg-amber-50 font-semibold gap-1.5 shrink-0"
            >
              {resendInviteMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-600" />
              ) : (
                <Send className="h-3.5 w-3.5 text-amber-600" />
              )}
              Resend Invite Link
            </Button>
          </div>
        )}

        {/* Global Feedback Banner */}
        {feedbackMessage && (
          <div
            className={`mt-4 p-3 rounded-xl flex items-center gap-2 text-sm font-medium border ${
              feedbackMessage.type === "success"
                ? "bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                : "bg-destructive/10 text-destructive border-destructive/20"
            }`}
          >
            {feedbackMessage.type === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedbackMessage.text}</span>
          </div>
        )}
      </div>

      {/* Main Tabs Container */}
      <Tabs defaultValue="details" className="w-full space-y-6">
        <TabsList className="flex w-full items-center gap-1 overflow-x-auto h-auto bg-muted/60 p-1 rounded-xl border border-border">
          <TabsTrigger value="details" className="rounded-lg font-medium text-xs sm:text-sm">
            <User className="h-4 w-4 mr-1.5" /> Details & Role
          </TabsTrigger>
          <TabsTrigger value="skills" className="rounded-lg font-medium text-xs sm:text-sm">
            <GraduationCap className="h-4 w-4 mr-1.5" /> Skills
          </TabsTrigger>
          <TabsTrigger value="credentials" className="rounded-lg font-medium text-xs sm:text-sm">
            <IdCard className="h-4 w-4 mr-1.5" /> Credentials
          </TabsTrigger>
          <TabsTrigger value="contacts" className="rounded-lg font-medium text-xs sm:text-sm">
            <ShieldAlert className="h-4 w-4 mr-1.5" /> Emergency
          </TabsTrigger>
          <TabsTrigger value="history" className="rounded-lg font-medium text-xs sm:text-sm">
            <Briefcase className="h-4 w-4 mr-1.5" /> History
          </TabsTrigger>
          <TabsTrigger value="exit" className="rounded-lg font-medium text-xs sm:text-sm text-destructive data-[state=active]:text-destructive">
            <LogOut className="h-4 w-4 mr-1.5" /> Offboarding
          </TabsTrigger>
        </TabsList>

        {/* ========================================================================= */}
        {/* TAB 1: DETAILS & ROLE (EDIT FORM) */}
        {/* ========================================================================= */}
        <TabsContent value="details" className="space-y-6 focus-visible:outline-none">
          <Form {...form}>
            <form onSubmit={form.handleSubmit((v) => updateDetailsMutation.mutate(v))} className="space-y-6">
              
              {/* SECTION: Personal Information */}
              <Card className="border-border shadow-sm rounded-2xl">
                <CardHeader className="border-b border-border bg-muted/20 pb-4">
                  <div className="flex items-center gap-2">
                    <User className="h-5 w-5 text-primary" />
                    <div>
                      <CardTitle className="text-base font-bold text-foreground">Personal Information</CardTitle>
                      <CardDescription className="text-xs">Update legal name and work contact information.</CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  <FormField
                    control={form.control}
                    name="firstName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-foreground">First Name</FormLabel>
                        <FormControl>
                          <Input {...field} className="h-10 rounded-lg bg-card border-border" placeholder="e.g. John" />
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
                        <FormLabel className="text-xs font-semibold text-foreground">Last Name</FormLabel>
                        <FormControl>
                          <Input {...field} className="h-10 rounded-lg bg-card border-border" placeholder="e.g. Doe" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-foreground">Work Email Address</FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/60" />
                            <Input {...field} type="email" className="pl-9 h-10 rounded-lg bg-card border-border" placeholder="john.doe@company.com" />
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="employeeCode"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-foreground">Employee ID</FormLabel>
                        <FormControl>
                          <div className="relative">
                            <IdCard className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/60" />
                            <Input
                              {...field}
                              value={field.value ?? ""}
                              onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                              className="pl-9 h-10 rounded-lg bg-card border-border font-mono uppercase"
                              placeholder="e.g. EMP-HR-001"
                            />
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>

              {/* SECTION: Organization & Hierarchy */}
              <Card className="border-border shadow-sm rounded-2xl">
                <CardHeader className="border-b border-border bg-muted/20 pb-4">
                  <div className="flex items-center gap-2">
                    <Building className="h-5 w-5 text-primary" />
                    <div>
                      <CardTitle className="text-base font-bold text-foreground">Organization & Hierarchy</CardTitle>
                      <CardDescription className="text-xs">Configure system permissions, team assignment, and reporting structure.</CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-6 grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <FormField
                    control={form.control}
                    name="role"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-foreground">System Access Role</FormLabel>
                        <Select value={field.value} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="h-10 rounded-lg bg-card border-border">
                              <SelectValue placeholder="Select system role">
                                {(val) => {
                                  const rolesMap: Record<string, string> = {
                                    HR_HEAD: "HR Head / Admin",
                                    OWNER: "Owner",
                                    MANAGER: "Manager",
                                    ACCOUNTANT: "Accountant",
                                    EMPLOYEE: "Standard Employee",
                                  };
                                  return rolesMap[val as string] || val;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="HR_HEAD">HR Head / Admin</SelectItem>
                            <SelectItem value="OWNER">Owner</SelectItem>
                            <SelectItem value="MANAGER">Manager</SelectItem>
                            <SelectItem value="ACCOUNTANT">Accountant</SelectItem>
                            <SelectItem value="EMPLOYEE">Standard Employee</SelectItem>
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
                        <FormLabel className="text-xs font-semibold text-foreground">Branch</FormLabel>
                        {branches.length === 0 ? (
                          <p className="text-[11px] text-muted-foreground">
                            Create branches under Organization settings
                          </p>
                        ) : (
                          <Select
                            key={`branch-${branches.length}`}
                            value={field.value || "auto"}
                            onValueChange={handleBranchChange}
                          >
                            <FormControl>
                              <SelectTrigger className="h-10 rounded-lg bg-card border-border">
                                <SelectValue placeholder="Select branch">
                                  {(val) => {
                                    if (val === "auto" || !val) return "Auto (from department)";
                                    const b = branches.find((x) => x.id === val);
                                    if (!b) return val;
                                    return b.isHeadquarters ? `${b.name} (HQ)` : b.name;
                                  }}
                                </SelectValue>
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="auto">Auto (from department)</SelectItem>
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
                        <FormLabel className="text-xs font-semibold text-foreground">Department</FormLabel>
                        <Select key={`dept-${departments.length}-${selectedBranchId}`} value={field.value || "none"} onValueChange={handleDepartmentChange}>
                          <FormControl>
                            <SelectTrigger className="h-10 rounded-lg bg-card border-border">
                              <SelectValue placeholder="Select department">
                                {(val) => {
                                  if (val === "none" || !val) return "Unassigned / None";
                                  return departments.find((d) => d.id === val)?.name || val;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">Unassigned / None</SelectItem>
                            {visibleDepartments.map((dept) => (
                              <SelectItem key={dept.id} value={dept.id}>
                                {dept.name}
                                {selectedBranchId !== "auto" &&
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

                  <FormField
                    control={form.control}
                    name="designationId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-foreground">Designation / Title</FormLabel>
                        <Select value={field.value || "none"} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="h-10 rounded-lg bg-card border-border">
                              <SelectValue placeholder="Select designation">
                                {(val) => {
                                  if (val === "none" || !val) return "Unassigned / None";
                                  return designations.find((d) => d.id === val)?.name || val;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">Unassigned / None</SelectItem>
                            {designations.map((designation) => (
                              <SelectItem key={designation.id} value={designation.id}>
                                {designation.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="reportingManagerId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-foreground">Primary Reporting Manager</FormLabel>
                        <Select value={field.value || "none"} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="h-10 rounded-lg bg-card border-border">
                              <SelectValue placeholder="Select reporting manager">
                                {(val) => {
                                  if (val === "none" || !val) return "No Manager";
                                  const mgr = managers.find((m) => m.id === val);
                                  return mgr ? `${mgr.firstName} ${mgr.lastName} (${mgr.role.replace("_", " ").toLowerCase()})` : val;
                                }}
                              </SelectValue>
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="none">No Manager</SelectItem>
                            {managers
                              .filter((m) => m.id !== employeeId)
                              .map((mgr) => (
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

                  {/* Additional Reporting Managers (Multi-manager matrix reporting) */}
                  <div className="md:col-span-2 rounded-lg border border-border bg-muted/20 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-foreground">
                          Additional Reporting Managers (Optional)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Select one or more extra managers (e.g. dotted-line, project, or branch co-manager). Leave requests &amp; alerts route to ALL selected managers.
                        </p>
                      </div>
                      <Badge variant="secondary" className="text-[10px]">
                        {additionalManagerIds.length} selected
                      </Badge>
                    </div>
                    <Input
                      placeholder="Filter managers by name or role..."
                      value={managerPickerSearch}
                      onChange={(e) => setManagerPickerSearch(e.target.value)}
                      className="h-8 text-xs bg-background"
                    />
                    <div className="max-h-40 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 pr-1">
                      {managers
                        .filter((m) => {
                          if (m.id === employeeId) return false;
                          if (m.id === form.watch("reportingManagerId")) return false;
                          const q = managerPickerSearch.trim().toLowerCase();
                          if (!q) return true;
                          return `${m.firstName} ${m.lastName} ${m.role}`.toLowerCase().includes(q);
                        })
                        .map((mgr) => {
                          const checked = additionalManagerIds.includes(mgr.id);
                          return (
                            <label
                              key={mgr.id}
                              className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${
                                checked
                                  ? "border-primary bg-primary/10 text-foreground"
                                  : "border-border bg-background hover:bg-muted/40 text-foreground/90"
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  setAdditionalManagerIds((prev) =>
                                    e.target.checked
                                      ? Array.from(new Set([...prev, mgr.id]))
                                      : prev.filter((id) => id !== mgr.id),
                                  );
                                }}
                                className="h-3.5 w-3.5 accent-primary"
                              />
                              <span className="truncate">
                                {mgr.firstName} {mgr.lastName}
                                <span className="ml-1 text-[10px] text-muted-foreground">
                                  ({mgr.role.replace("_", " ").toLowerCase()})
                                </span>
                              </span>
                            </label>
                          );
                        })}
                    </div>
                  </div>

                  <FormField
                    control={form.control}
                    name="isFieldStaff"
                    render={({ field }) => (
                      <FormItem className="sm:col-span-2">
                        <FormControl>
                          <div className="flex items-start space-x-2.5 p-3 rounded-xl border border-border bg-muted/30">
                            <input
                              id="isFieldStaffCheckbox"
                              type="checkbox"
                              checked={field.value ?? false}
                              onChange={(e) => field.onChange(e.target.checked)}
                              className="w-4 h-4 mt-0.5 text-primary"
                            />
                            <label htmlFor="isFieldStaffCheckbox" className="text-xs font-semibold text-foreground cursor-pointer">
                              Field staff — allowed to log in from any location
                              <span className="block text-[11px] font-normal text-muted-foreground mt-0.5">
                                Field staff are exempt from the GPS geofence / Wi-Fi restriction when clocking in
                                (unless disabled company-wide in Settings → Attendance).
                              </span>
                            </label>
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>

              {/* SECTION: Employment Profile (v3.10.0 — the 20-point record) */}
              <Card className="border-border shadow-sm rounded-2xl">
                <CardHeader className="border-b border-border bg-muted/20 pb-4">
                  <div className="flex items-center gap-2">
                    <Briefcase className="h-5 w-5 text-primary" />
                    <div>
                      <CardTitle className="text-base font-bold text-foreground">Employment Profile</CardTitle>
                      <CardDescription className="text-xs">
                        Salary, statutory IDs, career dates and expertise — the complete HR record for this employee.
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-6 space-y-6">
                  {/* Money summary — live from payroll / loans / expenses.
                      v3.40.1 — prefers the salary-structure-derived summary
                      (CTC / gross / net incl. ESIC & loan deductions). */}
                  {(employee as any)?.salarySummary?.monthlyGross != null && (
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 p-3 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="text-xs">
                        <span className="text-muted-foreground">Annual CTC: </span>
                        <strong className="font-mono text-foreground">
                          ₹{Number((employee as any).salarySummary.annualCtc).toLocaleString("en-IN")}
                        </strong>
                      </span>
                      <span className="text-xs">
                        <span className="text-muted-foreground">Monthly gross: </span>
                        <strong className="font-mono text-foreground">
                          ₹{Number((employee as any).salarySummary.monthlyGross).toLocaleString("en-IN")}
                        </strong>
                      </span>
                      <span className="text-xs">
                        <span className="text-muted-foreground">Monthly deductions: </span>
                        <strong className="font-mono text-foreground">
                          ₹{Number((employee as any).salarySummary.monthlyDeductions).toLocaleString("en-IN")}
                        </strong>
                      </span>
                      <span className="text-[10px] text-muted-foreground/70">
                        From the active salary structure (gross → PF/ESIC/PT/TDS/loan → net)
                      </span>
                    </div>
                  )}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-emerald-50/60 border border-emerald-100">
                      <p className="text-[11px] font-semibold text-emerald-700 uppercase tracking-wide">Gross Salary</p>
                      <p className="text-lg font-bold text-emerald-950 mt-1 font-mono">
                        {(employee as any)?.salarySummary?.monthlyGross != null
                          ? `₹${Number((employee as any).salarySummary.monthlyGross).toLocaleString("en-IN")}`
                          : (employee as any)?.employmentProfile?.grossSalary != null
                            ? `₹${Number((employee as any).employmentProfile.grossSalary).toLocaleString("en-IN")}`
                            : "—"}
                      </p>
                      <p className="text-[10px] text-emerald-600/80 mt-0.5">
                        {(employee as any)?.employmentProfile?.salaryPeriod
                          ? `Paid month ${(employee as any).employmentProfile.salaryPeriod}`
                          : "From configured salary structure"}
                      </p>
                    </div>
                    <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-100">
                      <p className="text-[11px] font-semibold text-blue-700 uppercase tracking-wide">Net Salary</p>
                      <p className="text-lg font-bold text-blue-950 mt-1 font-mono">
                        {(employee as any)?.salarySummary?.monthlyNet != null
                          ? `₹${Number((employee as any).salarySummary.monthlyNet).toLocaleString("en-IN")}`
                          : (employee as any)?.employmentProfile?.netSalary != null
                            ? `₹${Number((employee as any).employmentProfile.netSalary).toLocaleString("en-IN")}`
                            : "—"}
                      </p>
                      <p className="text-[10px] text-blue-600/80 mt-0.5">After all deductions</p>
                    </div>
                    <Link href="/workspace/loans" className="block">
                      <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-100 hover:bg-amber-50 transition h-full">
                        <p className="text-[11px] font-semibold text-amber-700 uppercase tracking-wide">Loans Availed / Deductions</p>
                        <p className="text-lg font-bold text-amber-950 mt-1 font-mono">
                          {(employee as any)?.employmentProfile?.loansAvailed ?? 0}
                          <span className="text-xs font-medium text-amber-700"> loan(s)</span>
                        </p>
                        <p className="text-[10px] text-amber-600/80 mt-0.5">
                          {(employee as any)?.employmentProfile?.activeLoans > 0
                            ? `${(employee as any).employmentProfile.activeLoans} active · Outstanding ₹${Number((employee as any).employmentProfile.loanOutstanding).toLocaleString("en-IN")} · EMI ₹${Number((employee as any).employmentProfile.loanMonthlyDeduction).toLocaleString("en-IN")}/mo`
                            : "No active loans"}
                        </p>
                      </div>
                    </Link>
                    <Link href="/workspace/expenses" className="block">
                      <div className="p-3 rounded-xl bg-violet-50/60 border border-violet-100 hover:bg-violet-50 transition h-full">
                        <p className="text-[11px] font-semibold text-violet-700 uppercase tracking-wide">Expenses Raised</p>
                        <p className="text-lg font-bold text-violet-950 mt-1 font-mono">
                          {(employee as any)?.employmentProfile?.expensesRaised ?? 0}
                          <span className="text-xs font-medium text-violet-700"> claim(s)</span>
                        </p>
                        <p className="text-[10px] text-violet-600/80 mt-0.5">
                          Total ₹{Number((employee as any)?.employmentProfile?.expensesTotal ?? 0).toLocaleString("en-IN")}
                        </p>
                      </div>
                    </Link>
                  </div>

                  {/* On-record items (read-only) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3 p-4 rounded-xl bg-muted/30 border border-border text-sm">
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Date of Joining</span>
                      <span className="font-medium text-foreground">{formatDateIN((employee as any)?.joiningDate)}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Department</span>
                      <span className="font-medium text-foreground">{(employee as any)?.department?.name || "—"}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Current Designation</span>
                      <span className="font-medium text-foreground">{(employee as any)?.designation?.name || "—"}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">PF UAN No.</span>
                      <span className="font-medium text-foreground font-mono">{(employee as any)?.uanNumber || "—"}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">ESIC No.</span>
                      <span className="font-medium text-foreground font-mono">{(employee as any)?.esicIpNumber || "—"}</span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-muted-foreground">Skills</span>
                      <span className="font-medium text-foreground text-right">
                        {((employee as any)?.skills || []).length > 0
                          ? (employee as any).skills.map((s: any) => s.name).join(", ")
                          : "—"}
                      </span>
                    </div>
                  </div>

                  {/* Editable profile fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                    {canEditDOJ && (
                      <FormField
                        control={form.control}
                        name="joiningDate"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-foreground">
                              Date of Joining
                              {(meProfile as any)?.role === "HR_HEAD"
                                ? " (your reports only)"
                                : ""}
                            </FormLabel>
                            <FormControl>
                              <Input
                                type="date"
                                {...field}
                                value={field.value ?? ""}
                                className="h-10 rounded-lg bg-card border-border"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    )}
                    <FormField
                      control={form.control}
                      name="dateOfBirth"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Date of Birth</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="dateOfMarriage"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Date of Marriage</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="promotionDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Promotion Date</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="lastAppraisalDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Last Appraisal On</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="lastIncrementDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Salary Increment Date</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="skillUpgradeRequestDate"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Skill Upgradation Request Date</FormLabel>
                          <FormControl>
                            <Input type="date" {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="qualification"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Qualification</FormLabel>
                          <FormControl>
                            <Input {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" placeholder="e.g. B.Com, Delhi University 2019" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="pastExperience"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Past Experience</FormLabel>
                          <FormControl>
                            <Input {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" placeholder="e.g. 5 years at ABC Corp" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="technicalQualifications"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Technical Qualifications</FormLabel>
                          <FormControl>
                            <Input {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" placeholder="e.g. Tally certified, AWS CCP" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="areaOfExpertise"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-xs font-semibold text-foreground">Area of Operation / Expertise</FormLabel>
                          <FormControl>
                            <Input {...field} value={field.value ?? ""} className="h-10 rounded-lg bg-card border-border" placeholder="e.g. Payroll operations, North region" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </CardContent>
              </Card>

              {/* SECTION: Statutory Compliance (EPFO & ESIC) */}
              <Card className="border-border shadow-sm rounded-2xl">
                <CardHeader className="border-b border-border bg-muted/20 pb-4">
                  <div className="flex items-center gap-2">
                    <Building className="h-5 w-5 text-indigo-600" />
                    <div>
                      <CardTitle className="text-base font-bold text-foreground">Statutory Compliance (EPFO & ESIC)</CardTitle>
                      <CardDescription className="text-xs">
                        Configure Indian statutory compliance numbers for monthly return filings and challans. (Optional for new joiners)
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-6 grid grid-cols-1 sm:grid-cols-3 gap-5">
                  <FormField
                    control={form.control}
                    name="establishmentId"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-foreground">Registered Establishment</FormLabel>
                        <Select value={field.value || "none"} onValueChange={field.onChange}>
                          <FormControl>
                            <SelectTrigger className="h-10 rounded-lg bg-card border-border">
                              <SelectValue placeholder="Select establishment">
                                {(val) => {
                                  if (val === "none" || !val) return "Default Establishment";
                                  return establishments.find((e) => e.id === val)?.name || val;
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

                  <FormField
                    control={form.control}
                    name="uanNumber"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-semibold text-foreground">EPFO UAN Number</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            value={field.value ?? ""}
                            maxLength={12}
                            className="h-10 rounded-lg bg-card border-border font-mono text-xs"
                            placeholder="12-digit UAN (Optional)"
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
                        <FormLabel className="text-xs font-semibold text-foreground">ESIC IP Number</FormLabel>
                        <FormControl>
                          <Input
                            {...field}
                            value={field.value ?? ""}
                            maxLength={17}
                            className="h-10 rounded-lg bg-card border-border font-mono text-xs"
                            placeholder="10-digit / 17-digit IP (Optional)"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </CardContent>
              </Card>

              {/* SECTION: Bank Details (Salary Disbursement) — v3.43.0 */}
              <Card className="border-border shadow-sm rounded-2xl">
                <CardHeader className="border-b border-border bg-muted/20 pb-4">
                  <div className="flex items-center gap-2">
                    <Landmark className="h-5 w-5 text-sky-600" />
                    <div>
                      <CardTitle className="text-base font-bold text-foreground">Bank Details (Salary Disbursement)</CardTitle>
                      <CardDescription className="text-xs">
                        The account salary is credited to — printed on payslips and used for bank transfers. Encrypted at rest.
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="pt-6">
                  {canEditBank ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
                      <FormField
                        control={form.control}
                        name="bankName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-foreground">Bank Name</FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                value={field.value ?? ""}
                                maxLength={100}
                                className="h-10 rounded-lg bg-card border-border"
                                placeholder="e.g. HDFC Bank, State Bank of India"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="accountNumber"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-foreground">Account Number</FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                value={field.value ?? ""}
                                maxLength={50}
                                className="h-10 rounded-lg bg-card border-border font-mono text-xs"
                                placeholder="e.g. 50100234567890"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="ifscCode"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-foreground">IFSC Code</FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                value={field.value ?? ""}
                                maxLength={11}
                                className="h-10 rounded-lg bg-card border-border font-mono text-xs uppercase"
                                placeholder="e.g. HDFC0000123"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="panNumber"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-foreground">PAN Number</FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                value={field.value ?? ""}
                                maxLength={10}
                                className="h-10 rounded-lg bg-card border-border font-mono text-xs uppercase"
                                placeholder="e.g. ABCDE1234F"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="nationalId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-foreground">Aadhaar / National ID</FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                value={field.value ?? ""}
                                maxLength={50}
                                className="h-10 rounded-lg bg-card border-border font-mono text-xs"
                                placeholder="12-digit Aadhaar (Optional)"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="pfAccountNumber"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-xs font-semibold text-foreground">PF Account Number</FormLabel>
                            <FormControl>
                              <Input
                                {...field}
                                value={field.value ?? ""}
                                maxLength={30}
                                className="h-10 rounded-lg bg-card border-border font-mono text-xs"
                                placeholder="e.g. AA/AAA/0000000/000/0000000"
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
                      Bank details are private (encrypted). Only the owner, HR and the accountant can view or edit them.
                      {(employee as any).bankName
                        ? ` On file: ${(employee as any).bankName}${
                            (employee as any).accountNumber
                              ? ` ••${String((employee as any).accountNumber).slice(-4)}`
                              : ""
                          }`
                        : " No bank details recorded yet."}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Save Action Button */}
              <div className="flex justify-end pt-2">
                <Button
                  type="submit"
                  disabled={updateDetailsMutation.isPending}
                  className="h-11 px-8 rounded-xl font-semibold shadow-sm gap-2 cursor-pointer"
                >
                  {updateDetailsMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving Changes...
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      Save Employee Details
                    </>
                  )}
                </Button>
              </div>
            </form>
          </Form>

          {/* ========================================================================= */}
          {/* JOURNEY & SALARY CARD (joining → probation → confirmation)                */}
          {/* ========================================================================= */}
          <Card className="border-border shadow-sm rounded-2xl">
            <CardHeader className="border-b border-border bg-muted/20 pb-4">
              <div className="flex items-center gap-2">
                <Clock className="h-5 w-5 text-primary" />
                <div>
                  <CardTitle className="text-base font-bold text-foreground">Journey & Salary</CardTitle>
                  <CardDescription className="text-xs">Joining → probation → confirmation</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-6 space-y-5">
              {/* Read-only journey facts */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 p-4 rounded-xl bg-muted/30 border border-border text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Employment type</span>
                  <span className="font-medium text-foreground">
                    {EMPLOYMENT_TYPE_LABELS[(employee as any)?.employmentType] || "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Probation length</span>
                  <span className="font-medium text-foreground">
                    {(employee as any)?.probationMonths != null ? `${(employee as any).probationMonths} months` : "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Probation ends</span>
                  <span className="font-medium text-foreground font-mono">{journeyProbationEnd || "—"}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Journey phase</span>
                  <Badge
                    variant="outline"
                    className={`text-[11px] font-semibold uppercase tracking-wide ${
                      journeyOnProbation
                        ? "bg-amber-50 text-amber-800 border-amber-300"
                        : "bg-emerald-50 text-emerald-800 border-emerald-300"
                    }`}
                  >
                    {journeyOnProbation ? "On probation" : "Confirmed"}
                  </Badge>
                </div>
                {journeyIsConfirmed && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">Confirmed On</span>
                    <span className="font-medium text-foreground">{formatDateIN((employee as any)?.confirmationDate)}</span>
                  </div>
                )}
                {(employee as any)?.pfEnrolled != null && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground">PF enrolled</span>
                    <span className="font-medium text-foreground">{(employee as any).pfEnrolled ? "Yes" : "No"}</span>
                  </div>
                )}
              </div>

              {/* Edit journey — admins only; every control is disabled for viewers */}
              <div className="border-t border-border pt-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <p className="text-xs font-semibold text-foreground mb-1.5">Employment Type</p>
                    <Select
                      value={journeyTypeDraft || undefined}
                      onValueChange={(value) => setJourneyTypeDraft(value || "")}
                      disabled={!canManageEmployees}
                    >
                      <SelectTrigger className="h-10 rounded-lg bg-card border-border w-full">
                        <SelectValue placeholder="Not set" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="FULL_TIME">Full-time</SelectItem>
                        <SelectItem value="PART_TIME">Part-time</SelectItem>
                        <SelectItem value="INTERN">Intern</SelectItem>
                        <SelectItem value="CONTRACT">Contract</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-foreground mb-1.5">Probation Length (months)</p>
                    <Input
                      type="number"
                      min={0}
                      max={36}
                      value={journeyProbationDraft}
                      onChange={(e) => setJourneyProbationDraft(e.target.value)}
                      disabled={!canManageEmployees}
                      className="h-10 rounded-lg bg-card border-border"
                      placeholder="e.g. 6"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    className="gap-2"
                    disabled={!canManageEmployees || updateJourneyMutation.isPending || journeySaveDisabled}
                    onClick={() => {
                      // Omitted keys keep the stored values ("keep current")
                      const payload: { employmentType?: string; probationMonths?: number } = {};
                      if (journeyTypeDraft) payload.employmentType = journeyTypeDraft;
                      if (journeyProbationDraft.trim() !== "" && Number.isFinite(journeyMonths)) {
                        payload.probationMonths = journeyMonths;
                      }
                      updateJourneyMutation.mutate(payload);
                    }}
                  >
                    {updateJourneyMutation.isPending ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )}
                    Save
                  </Button>
                  {!journeyIsConfirmed && (
                    <Button
                      type="button"
                      className="gap-2 bg-emerald-600 text-white hover:bg-emerald-700"
                      disabled={!canManageEmployees || confirmProbationMutation.isPending}
                      onClick={() => confirmProbationMutation.mutate()}
                    >
                      {confirmProbationMutation.isPending ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      Confirm Employee
                    </Button>
                  )}
                  {!canManageEmployees && (
                    <span className="text-xs text-muted-foreground italic">
                      You don't have permission to edit journey details.
                    </span>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* ========================================================================= */}
          {/* LOGIN ACCESS CARD (admins/managers only — admin-issued logins)            */}
          {/* ========================================================================= */}
          {canManageEmployees && (
            <Card className="border-border shadow-sm rounded-2xl">
              <CardHeader className="border-b border-border bg-muted/20 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <KeyRound className="h-5 w-5 text-primary" />
                  <div>
                    <CardTitle className="text-base font-bold text-foreground">Login Access</CardTitle>
                    <CardDescription className="text-xs">
                      The employee logs in with this username or their Employee ID.
                    </CardDescription>
                  </div>
                  {loginAccess?.pendingInvite && (
                    <Badge
                      variant="outline"
                      className="ml-auto bg-amber-50 text-amber-800 border-amber-300 text-[11px] font-semibold uppercase tracking-wide"
                      title="Setting credentials will activate the account"
                    >
                      Pending invite
                    </Badge>
                  )}
                </div>
              </CardHeader>
              <CardContent className="pt-6 space-y-5">
                {isLoadingLoginAccess ? (
                  <div className="flex items-center justify-center py-6 text-muted-foreground text-sm gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Loading login access...
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <div>
                        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Email</p>
                        {employee.email ? (
                          <p className="text-sm text-foreground font-medium break-all">{employee.email}</p>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">No email — uses admin-issued credentials</p>
                        )}
                      </div>
                      <div>
                        <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Employee ID</p>
                        <p className="text-sm font-mono font-semibold text-foreground bg-muted/60 px-2 py-1 rounded border border-border w-fit">
                          {employee.employeeCode || "Not assigned"}
                        </p>
                      </div>
                    </div>

                    <div>
                      <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider mb-1.5">Login Username</p>
                      <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                        <Input
                          value={loginUsernameDraft}
                          onChange={(e) => setLoginUsernameDraft(e.target.value)}
                          placeholder={loginAccess?.suggestedUsername || "e.g. ramesh.sec"}
                          className="h-10 rounded-lg bg-card border-border font-mono sm:max-w-xs"
                        />
                        <Button
                          type="button"
                          variant="outline"
                          className="h-10 shrink-0"
                          disabled={
                            updateLoginAccessMutation.isPending ||
                            !loginUsernameDraft.trim() ||
                            loginUsernameDraft.trim() === (loginAccess?.loginUsername || "")
                          }
                          onClick={() => updateLoginAccessMutation.mutate({ loginUsername: loginUsernameDraft.trim() })}
                        >
                          {updateLoginAccessMutation.isPending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Save className="h-4 w-4" />
                          )}
                          Save Username
                        </Button>
                      </div>
                      {loginAccess?.suggestedUsername && !loginAccess?.loginUsername && (
                        <p className="text-[11px] text-muted-foreground mt-1.5">
                          Suggested: <span className="font-mono">{loginAccess.suggestedUsername}</span>
                        </p>
                      )}
                    </div>

                    {loginAccess?.pendingInvite && (
                      <div className="flex items-center gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl p-3">
                        <Clock className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>
                          An email invitation is still pending — setting credentials here will activate the account immediately.
                        </span>
                      </div>
                    )}

                    {/* Generated password — shown once after save */}
                    {generatedPassword && (
                      <div className="rounded-xl border border-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 p-4 space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                          Generated password (shown once)
                        </p>
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono font-bold text-foreground text-lg break-all">{generatedPassword}</span>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 shrink-0 gap-1.5"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(generatedPassword);
                                setLoginAccessCopied(true);
                                setTimeout(() => setLoginAccessCopied(false), 2000);
                              } catch {
                                // Clipboard unavailable — ignore
                              }
                            }}
                          >
                            <Copy className="h-3.5 w-3.5" />
                            {loginAccessCopied ? "Copied!" : "Copy"}
                          </Button>
                        </div>
                        <p className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80">
                          Share this with the employee directly — they can log in with their username or Employee ID.
                        </p>
                      </div>
                    )}

                    {/* Set / Reset Password */}
                    <div className="border-t border-border pt-4">
                      {!passwordPanelOpen ? (
                        <Button
                          type="button"
                          variant="outline"
                          className="gap-2"
                          onClick={() => {
                            setPasswordPanelOpen(true);
                            setPasswordDraft("");
                          }}
                        >
                          <KeyRound className="h-4 w-4" />
                          Set / Reset Password
                        </Button>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
                            <Input
                              type="text"
                              value={passwordDraft}
                              onChange={(e) => setPasswordDraft(e.target.value)}
                              placeholder="New password (min 6 characters)"
                              className="h-10 rounded-lg bg-card border-border font-mono sm:max-w-xs"
                              autoComplete="new-password"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              className="h-10 shrink-0 gap-1.5"
                              onClick={() => {
                                const charset = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
                                let out = "";
                                const buf = new Uint32Array(8);
                                window.crypto.getRandomValues(buf);
                                for (let i = 0; i < 8; i++) out += charset[buf[i] % charset.length];
                                setPasswordDraft(out);
                              }}
                            >
                              <RefreshCw className="h-4 w-4" />
                              Generate
                            </Button>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button
                              type="button"
                              className="gap-2"
                              disabled={updateLoginAccessMutation.isPending || passwordDraft.length < 6}
                              onClick={() => updateLoginAccessMutation.mutate({ password: passwordDraft })}
                            >
                              {updateLoginAccessMutation.isPending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Save className="h-4 w-4" />
                              )}
                              Save Password
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              className="text-muted-foreground"
                              onClick={() => {
                                setPasswordPanelOpen(false);
                                setPasswordDraft("");
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* v3.37.0 — Share via WhatsApp: staff without email get
                        their login details or a one-time reset link (with
                        expiry) straight on their mobile number. */}
                    <div className="border-t border-border pt-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <MessageCircle className="h-4 w-4 text-emerald-600" />
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Share via WhatsApp
                        </p>
                        {waPhoneDigits ? (
                          <span className="ml-auto text-[11px] text-muted-foreground font-mono">
                            {waTarget}
                          </span>
                        ) : null}
                      </div>

                      {!waPhoneDigits && (
                        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
                          No mobile number on this profile — add a phone number to open
                          WhatsApp directly. You can still copy the message and paste it
                          anywhere.
                        </p>
                      )}

                      {waSharedPassword && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 space-y-2">
                          <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                            Fresh password ready — share it now (it is not stored readable):
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {waBuildUrl(waLoginMessage) && (
                              <Button
                                type="button"
                                size="sm"
                                className="gap-1.5 bg-[#25D366] hover:bg-[#1fbf5b] text-white border-0"
                                onClick={() => window.open(waBuildUrl(waLoginMessage)!, "_blank")}
                              >
                                <Send className="h-3.5 w-3.5" />
                                Open WhatsApp
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="gap-1.5"
                              onClick={() => waCopy(waLoginMessage)}
                            >
                              <Copy className="h-3.5 w-3.5" />
                              {waCopied ? "Copied!" : "Copy message"}
                            </Button>
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={waExpiryMinutes}
                          onChange={(e) => setWaExpiryMinutes(Number(e.target.value))}
                          className="h-9 rounded-lg border border-border bg-card px-2 text-xs"
                          title="How long the reset link stays valid"
                        >
                          <option value={15}>15 minutes</option>
                          <option value={60}>1 hour</option>
                          <option value={360}>6 hours</option>
                          <option value={1440}>24 hours</option>
                        </select>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="gap-1.5"
                          onClick={waGenerateResetLink}
                          disabled={waResetLoading}
                        >
                          {waResetLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <KeyRound className="h-3.5 w-3.5" />
                          )}
                          Generate password reset link
                        </Button>
                      </div>

                      {waResetError && (
                        <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                          {waResetError}
                        </p>
                      )}

                      {waReset && waResetMessage && (
                        <div className="rounded-xl border border-sky-200 bg-sky-50/60 dark:bg-sky-950/30 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-sky-900 dark:text-sky-300">
                              One-time reset link ready
                            </p>
                            <span className="text-[11px] text-sky-800/80 dark:text-sky-300/80">
                              Expires {new Date(waReset.expiresAt).toLocaleString()} ({waReset.expiresInMinutes} min)
                            </span>
                          </div>
                          <p className="font-mono text-[11px] text-sky-900 dark:text-sky-200 break-all bg-background rounded border border-sky-200 px-2 py-1.5">
                            {waReset.resetUrl}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {waBuildUrl(waResetMessage) && (
                              <Button
                                type="button"
                                size="sm"
                                className="gap-1.5 bg-[#25D366] hover:bg-[#1fbf5b] text-white border-0"
                                onClick={() => window.open(waBuildUrl(waResetMessage)!, "_blank")}
                              >
                                <Send className="h-3.5 w-3.5" />
                                Open WhatsApp
                              </Button>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="gap-1.5"
                              onClick={() => waCopy(waResetMessage)}
                            >
                              <Copy className="h-3.5 w-3.5" />
                              {waCopied ? "Copied!" : "Copy message"}
                            </Button>
                          </div>
                          <p className="text-[10px] text-sky-900/70 dark:text-sky-300/70">
                            The message arrives pre-filled with the employee's name, the link,
                            its expiry and their login ID — just press send. Generating a new
                            link invalidates the previous one.
                          </p>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 2: SKILLS & CERTIFICATIONS */}
        {/* ========================================================================= */}
        <TabsContent value="skills" className="space-y-6 focus-visible:outline-none">
          <Card className="border-border shadow-sm rounded-2xl">
            <CardHeader className="border-b border-border bg-muted/20">
              <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                <GraduationCap className="h-5 w-5 text-primary" />
                Skills & Competencies
              </CardTitle>
              <CardDescription className="text-xs">
                Track technical skills, languages, and certifications for project allocation and role matching.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              {/* Existing Skills List */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Current Skills</h4>
                {!employee?.skills?.length ? (
                  <div className="p-8 text-center border border-dashed border-border rounded-xl text-muted-foreground text-sm">
                    No skills recorded for this employee yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {employee.skills.map((skill: any) => (
                      <div
                        key={skill.id}
                        className="flex items-center justify-between p-3 rounded-xl border border-border bg-muted/30 shadow-xs hover:border-primary/40 transition-colors"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-semibold text-sm text-foreground truncate">{skill.name}</p>
                          <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-primary/10 text-primary border border-primary/20 capitalize">
                            {(skill.proficiencyLevel || "").toLowerCase()}
                          </span>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer rounded-lg shrink-0"
                          onClick={() => deleteSkillMutation.mutate(skill.id)}
                          disabled={deleteSkillMutation.isPending}
                          title="Delete skill"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add New Skill Form */}
              <div className="bg-muted/40 p-5 rounded-xl border border-border space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">Add New Skill</h4>
                <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                  <div className="flex-1 space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Skill / Certification Name</label>
                    <Input
                      placeholder="e.g. React.js, TypeScript, AWS Solutions Architect"
                      className="h-10 rounded-lg bg-card border-border"
                      value={skillForm.name}
                      onChange={(e) => setSkillForm({ ...skillForm, name: e.target.value })}
                    />
                  </div>
                  <div className="w-full sm:w-48 space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Proficiency Level</label>
                    <select
                      className="w-full h-10 px-3 rounded-lg border border-border bg-card text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-primary"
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
                    onClick={() => addSkillMutation.mutate(skillForm)}
                    disabled={!skillForm.name || addSkillMutation.isPending}
                    className="h-10 px-5 rounded-lg font-semibold gap-1.5 cursor-pointer shrink-0"
                  >
                    {addSkillMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    Add Skill
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB: CREDENTIALS & LICENSES */}
        {/* ========================================================================= */}
        <TabsContent value="credentials" className="space-y-6 focus-visible:outline-none">
          <Card className="border-border shadow-sm rounded-2xl">
            <CardHeader className="border-b border-border bg-muted/20">
              <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                <IdCard className="h-5 w-5 text-primary" />
                Specialized Licenses & Professional Credentials
              </CardTitle>
              <CardDescription className="text-xs">
                Medical council registrations, clinical certifications, and compliance license tracking.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              {/* Existing Credentials List */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Registered Licenses</h4>
                {!employee?.credentials?.length ? (
                  <div className="p-8 text-center border border-dashed border-border rounded-xl text-muted-foreground text-sm">
                    No professional credentials or specialized licenses registered yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {employee.credentials.map((cred: any) => (
                      <div
                        key={cred.id}
                        className="flex flex-col justify-between p-4 rounded-xl border border-border bg-muted/30 shadow-xs hover:border-primary/40 transition-colors gap-3"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <h5 className="font-semibold text-sm text-foreground">{cred.title}</h5>
                              <p className="text-xs text-muted-foreground">{cred.issuingAuthority}</p>
                            </div>
                            <Badge
                              variant="outline"
                              className={`text-[10px] uppercase font-semibold ${
                                cred.verificationStatus === "VERIFIED"
                                  ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                                  : cred.verificationStatus === "REJECTED"
                                  ? "bg-rose-500/10 text-rose-600 border-rose-500/20"
                                  : "bg-amber-500/10 text-amber-600 border-amber-500/20"
                              }`}
                            >
                              {cred.verificationStatus || "PENDING"}
                            </Badge>
                          </div>
                          <div className="text-xs font-mono bg-card px-2 py-1 rounded border border-border/80 inline-block">
                            Reg #: {cred.registrationNumber}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-muted-foreground pt-1">
                            <Clock className="h-3 w-3" />
                            <span>
                              {cred.doesNotExpire
                                ? "Permanent (Does Not Expire)"
                                : cred.expiryDate
                                ? `Expires: ${new Date(cred.expiryDate).toLocaleDateString("en-US", { month: "short", year: "numeric" })}`
                                : "No expiry date set"}
                            </span>
                          </div>
                        </div>
                        <div className="flex justify-end pt-1 border-t border-border/60">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer rounded-lg"
                            onClick={() => deleteCredentialMutation.mutate(cred.id)}
                            disabled={deleteCredentialMutation.isPending}
                          >
                            <Trash2 className="h-3.5 w-3.5 mr-1" />
                            Delete
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add New Credential Form */}
              <div className="bg-muted/40 p-5 rounded-xl border border-border space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">Add Professional Credential</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Credential Title</label>
                    <Input
                      placeholder="e.g. State Medical Council Registration"
                      className="h-10 rounded-lg bg-card border-border"
                      value={credentialForm.title}
                      onChange={(e) => setCredentialForm({ ...credentialForm, title: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Credential Type</label>
                    <select
                      className="w-full h-10 px-3 rounded-lg border border-border bg-card text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                      value={credentialForm.credentialType}
                      onChange={(e) => setCredentialForm({ ...credentialForm, credentialType: e.target.value })}
                    >
                      <option value="MEDICAL_COUNCIL_REGISTRATION">Medical Council Registration</option>
                      <option value="NURSING_COUNCIL_REGISTRATION">Nursing Council Registration</option>
                      <option value="PHARMACY_COUNCIL_REGISTRATION">Pharmacy Council Registration</option>
                      <option value="DENTAL_COUNCIL_REGISTRATION">Dental Council Registration</option>
                      <option value="LIFE_SUPPORT_BLS">Basic Life Support (BLS)</option>
                      <option value="LIFE_SUPPORT_ACLS">Advanced Life Support (ACLS)</option>
                      <option value="OTHER">Other Professional License</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Registration / License #</label>
                    <Input
                      placeholder="e.g. DMC/R/10492"
                      className="h-10 rounded-lg bg-card border-border"
                      value={credentialForm.registrationNumber}
                      onChange={(e) => setCredentialForm({ ...credentialForm, registrationNumber: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Issuing Authority</label>
                    <Input
                      placeholder="e.g. Delhi Medical Council"
                      className="h-10 rounded-lg bg-card border-border"
                      value={credentialForm.issuingAuthority}
                      onChange={(e) => setCredentialForm({ ...credentialForm, issuingAuthority: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Issue Date (Optional)</label>
                    <Input
                      type="date"
                      className="h-10 rounded-lg bg-card border-border"
                      value={credentialForm.issueDate}
                      onChange={(e) => setCredentialForm({ ...credentialForm, issueDate: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Expiry Date</label>
                    <Input
                      type="date"
                      disabled={credentialForm.doesNotExpire}
                      className="h-10 rounded-lg bg-card border-border disabled:opacity-50"
                      value={credentialForm.expiryDate}
                      onChange={(e) => setCredentialForm({ ...credentialForm, expiryDate: e.target.value })}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    id="doesNotExpire"
                    checked={credentialForm.doesNotExpire}
                    onChange={(e) => setCredentialForm({ ...credentialForm, doesNotExpire: e.target.checked })}
                    className="h-4 w-4 rounded border-border text-primary focus:ring-primary"
                  />
                  <label htmlFor="doesNotExpire" className="text-xs text-muted-foreground cursor-pointer">
                    This credential / license is permanent and does not expire
                  </label>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    onClick={() => addCredentialMutation.mutate(credentialForm)}
                    disabled={!credentialForm.title || !credentialForm.registrationNumber || !credentialForm.issuingAuthority || addCredentialMutation.isPending}
                    className="h-10 px-5 rounded-lg font-semibold gap-1.5 cursor-pointer"
                  >
                    {addCredentialMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    Add Credential
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 3: EMERGENCY CONTACTS */}
        {/* ========================================================================= */}
        <TabsContent value="contacts" className="space-y-6 focus-visible:outline-none">
          <Card className="border-border shadow-sm rounded-2xl">
            <CardHeader className="border-b border-border bg-muted/20">
              <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                <ShieldAlert className="h-5 w-5 text-primary" />
                Emergency Contacts
              </CardTitle>
              <CardDescription className="text-xs">
                Designated emergency contacts to reach in case of urgent incidents or medical emergencies.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              {/* Existing Contacts List */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Registered Contacts</h4>
                {!employee?.emergencyContacts?.length ? (
                  <div className="p-8 text-center border border-dashed border-border rounded-xl text-muted-foreground text-sm">
                    No emergency contacts registered yet.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {employee.emergencyContacts.map((contact: any) => (
                      <div
                        key={contact.id}
                        className="flex items-center justify-between p-4 rounded-xl border border-border bg-muted/30 shadow-xs hover:border-primary/40 transition-colors"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-foreground">{contact.name}</span>
                            <Badge variant="secondary" className="text-[10px] uppercase font-semibold">
                              {contact.relationship}
                            </Badge>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-mono">
                            <Phone className="h-3 w-3 text-muted-foreground/70" />
                            <span>{contact.phone}</span>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer rounded-lg shrink-0"
                          onClick={() => deleteContactMutation.mutate(contact.id)}
                          disabled={deleteContactMutation.isPending}
                          title="Delete contact"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add Emergency Contact Form */}
              <div className="bg-muted/40 p-5 rounded-xl border border-border space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">Add Emergency Contact</h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Contact Full Name</label>
                    <Input
                      placeholder="e.g. Jane Doe"
                      className="h-10 rounded-lg bg-card border-border"
                      value={contactForm.name}
                      onChange={(e) => setContactForm({ ...contactForm, name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Relationship</label>
                    <Input
                      placeholder="e.g. Spouse, Parent, Sibling"
                      className="h-10 rounded-lg bg-card border-border"
                      value={contactForm.relationship}
                      onChange={(e) => setContactForm({ ...contactForm, relationship: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Phone Number</label>
                    <Input
                      placeholder="e.g. +1 555-0199"
                      className="h-10 rounded-lg bg-card border-border"
                      value={contactForm.phone}
                      onChange={(e) => setContactForm({ ...contactForm, phone: e.target.value })}
                    />
                  </div>
                </div>
                <div className="flex justify-end pt-1">
                  <Button
                    onClick={() => addContactMutation.mutate(contactForm)}
                    disabled={!contactForm.name || !contactForm.phone || addContactMutation.isPending}
                    className="h-10 px-5 rounded-lg font-semibold gap-1.5 cursor-pointer"
                  >
                    {addContactMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    Add Emergency Contact
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 4: EMPLOYMENT HISTORY */}
        {/* ========================================================================= */}
        <TabsContent value="history" className="space-y-6 focus-visible:outline-none">
          <Card className="border-border shadow-sm rounded-2xl">
            <CardHeader className="border-b border-border bg-muted/20">
              <CardTitle className="text-base font-bold text-foreground flex items-center gap-2">
                <Briefcase className="h-5 w-5 text-primary" />
                Employment History
              </CardTitle>
              <CardDescription className="text-xs">
                Log prior job titles, organizations, and tenure records.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-6">
              {/* Existing History List */}
              <div className="space-y-3">
                <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Recorded Prior Positions</h4>
                {!employee?.employmentHistory?.length ? (
                  <div className="p-8 text-center border border-dashed border-border rounded-xl text-muted-foreground text-sm">
                    No prior employment history recorded yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {employee.employmentHistory.map((hist: any) => (
                      <div
                        key={hist.id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between p-4 rounded-xl border border-border bg-muted/30 shadow-xs hover:border-primary/40 transition-colors gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-sm text-foreground">{hist.jobTitle}</span>
                            <span className="text-xs text-muted-foreground">at</span>
                            <span className="font-medium text-sm text-foreground">{hist.companyName}</span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Clock className="h-3 w-3 text-muted-foreground/70" />
                              {new Date(hist.startDate).toLocaleDateString("en-US", { month: "short", year: "numeric" })}
                              {" — "}
                              {hist.endDate
                                ? new Date(hist.endDate).toLocaleDateString("en-US", { month: "short", year: "numeric" })
                                : "Present"}
                            </span>
                            {hist.reasonForLeaving && (
                              <>
                                <span>•</span>
                                <span className="italic">{hist.reasonForLeaving}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer rounded-lg shrink-0 self-end sm:self-center"
                          onClick={() => deleteHistoryMutation.mutate(hist.id)}
                          disabled={deleteHistoryMutation.isPending}
                          title="Delete history entry"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Add History Form */}
              <div className="bg-muted/40 p-5 rounded-xl border border-border space-y-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-foreground">Record Past Employment</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Company Name</label>
                    <Input
                      placeholder="e.g. Acme Corp"
                      className="h-10 rounded-lg bg-card border-border"
                      value={historyForm.companyName}
                      onChange={(e) => setHistoryForm({ ...historyForm, companyName: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Job Title</label>
                    <Input
                      placeholder="e.g. Senior Frontend Engineer"
                      className="h-10 rounded-lg bg-card border-border"
                      value={historyForm.jobTitle}
                      onChange={(e) => setHistoryForm({ ...historyForm, jobTitle: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">Start Date</label>
                    <Input
                      type="date"
                      className="h-10 rounded-lg bg-card border-border"
                      value={historyForm.startDate}
                      onChange={(e) => setHistoryForm({ ...historyForm, startDate: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-foreground">End Date (Optional)</label>
                    <Input
                      type="date"
                      className="h-10 rounded-lg bg-card border-border"
                      value={historyForm.endDate}
                      onChange={(e) => setHistoryForm({ ...historyForm, endDate: e.target.value })}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">Reason for Leaving / Role Summary</label>
                  <Input
                    placeholder="e.g. Career growth, relocation"
                    className="h-10 rounded-lg bg-card border-border"
                    value={historyForm.reasonForLeaving}
                    onChange={(e) => setHistoryForm({ ...historyForm, reasonForLeaving: e.target.value })}
                  />
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    onClick={() => addHistoryMutation.mutate(historyForm)}
                    disabled={!historyForm.companyName || !historyForm.jobTitle || !historyForm.startDate || addHistoryMutation.isPending}
                    className="h-10 px-5 rounded-lg font-semibold gap-1.5 cursor-pointer"
                  >
                    {addHistoryMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                    Record Employment History
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* ========================================================================= */}
        {/* TAB 5: OFFBOARDING / EXIT */}
        {/* ========================================================================= */}
        <TabsContent value="exit" className="space-y-6 focus-visible:outline-none">
          <Card className="border-destructive/30 shadow-sm rounded-2xl overflow-hidden">
            <CardHeader className="bg-destructive/10 border-b border-destructive/20 pb-4">
              <CardTitle className="text-base font-bold text-destructive flex items-center gap-2">
                <LogOut className="h-5 w-5" />
                Initiate Employee Offboarding & Exit
              </CardTitle>
              <CardDescription className="text-xs text-muted-foreground">
                Formalize employee departure, set official exit date, and archive access privileges.
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-6 space-y-4">
              {/* Recorded Exit Record */}
              {employee?.exitRecord && (
                <div className="p-5 rounded-xl border border-destructive/30 bg-destructive/5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="destructive" className="uppercase font-semibold text-xs">
                        Offboarded ({employee.exitRecord.reason})
                      </Badge>
                      <span className="text-xs font-medium text-foreground">
                        Official Exit Date: {new Date(employee.exitRecord.exitDate).toLocaleDateString("en-US", { dateStyle: "long" })}
                      </span>
                    </div>
                    <span className="text-[11px] text-muted-foreground">
                      Status: Offboarding Record Finalized
                    </span>
                  </div>
                  {employee.exitRecord.exitInterviewNotes && (
                    <div className="text-xs text-muted-foreground bg-card/80 p-3 rounded-lg border border-border">
                      <strong className="text-foreground">Exit Notes: </strong>
                      {employee.exitRecord.exitInterviewNotes}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Official Exit Date</label>
                  <Input
                    type="date"
                    className="h-10 rounded-lg bg-card border-border"
                    value={exitForm.exitDate}
                    onChange={(e) => setExitForm({ ...exitForm, exitDate: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Departure Reason</label>
                  <select
                    className="w-full h-10 px-3 rounded-lg border border-border bg-card text-foreground text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                    value={exitForm.reason}
                    onChange={(e) => setExitForm({ ...exitForm, reason: e.target.value })}
                  >
                    <option value="RESIGNED">Resigned / Voluntary Separation</option>
                    <option value="TERMINATED">Terminated / Involuntary</option>
                    <option value="RETIRED">Retired</option>
                    <option value="CONTRACT_END">End of Contract</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">HR Exit Interview & Transition Notes (Optional)</label>
                <textarea
                  className="w-full rounded-lg border border-border bg-card p-3 text-sm focus:outline-none focus:ring-1 focus:ring-primary min-h-[120px]"
                  placeholder="Record handover status, equipment return checklist, severance notes, or feedback from exit interview..."
                  value={exitForm.notes}
                  onChange={(e) => setExitForm({ ...exitForm, notes: e.target.value })}
                />
              </div>

              <div className="pt-2">
                <Button
                  variant="destructive"
                  className="w-full h-11 font-semibold rounded-xl cursor-pointer"
                  onClick={() => exitMutation.mutate(exitForm)}
                  disabled={!exitForm.exitDate || exitMutation.isPending}
                >
                  {exitMutation.isPending ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                      Processing Offboarding...
                    </>
                  ) : (
                    "Process Exit & Finalize Offboarding"
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}