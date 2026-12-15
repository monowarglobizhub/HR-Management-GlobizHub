"use client";

// Employee portal "My Profile" (CEO requirement, Dec 2026).
// A single self-service page showing the employee's personal + employment
// data, statutory identifiers, latest payroll figures, SKILLS and
// COURSES & CERTIFICATIONS — everything an EMPLOYEE-role user was previously
// missing (only attendance was visible before). All data comes from the
// existing self endpoints: /auth/me (extended with the employment profile,
// skills and credentials) and /payroll/my-payslips (latest gross/net salary).

import { useRef, useState } from "react";
import { User, Briefcase, ShieldCheck, Banknote, GraduationCap, Award, CalendarDays, Camera, Loader2 } from "lucide-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { TableSkeleton } from "@/components/skeletons";
import api, { API_BASE_URL, resolveAssetUrl } from "@/lib/api";
import { employeesApi } from "@/lib/api/employees";

const PROFICIENCY_STYLES: Record<string, string> = {
  BEGINNER: "bg-slate-100 text-slate-700 border-slate-200",
  INTERMEDIATE: "bg-blue-50 text-blue-700 border-blue-200",
  ADVANCED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  EXPERT: "bg-amber-50 text-amber-700 border-amber-200",
};

const CREDENTIAL_STATUS_STYLES: Record<string, string> = {
  VERIFIED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  REJECTED: "bg-rose-50 text-rose-700 border-rose-200",
};

const fmtDate = (d?: string | null) =>
  d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";

const fmtCurrency = (v?: number | string | null) =>
  v === null || v === undefined || v === ""
    ? "—"
    : `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

const humanize = (s?: string | null) =>
  (s || "")
    .split("_")
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(" ");

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-2.5 border-b last:border-0 border-slate-100">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <span className="text-sm font-medium text-slate-800 sm:text-right">{value || "—"}</span>
    </div>
  );
}

export default function MyProfilePage() {
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // 1. Self profile — /auth/me now carries the employment profile fields,
  //    skills (EmployeeSkill[]) and credentials (ProfessionalCredential[]).
  const { data: user, isLoading } = useQuery({
    queryKey: ["myProfileSelf"],
    queryFn: async () => {
      const token = localStorage.getItem("hrms_token");
      const res = await api.get(`/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      return res.data;
    },
  });

  // v3.16.0: self-service profile photo upload — POST /employees/me/photo
  // (multipart FormData, field "file"). On success the self-profile query is
  // invalidated so the new photo renders here and in the navbar immediately.
  const photoM = useMutation({
    mutationFn: async (file: File) => employeesApi.uploadPhoto(file),
    onSuccess: () => {
      setPhotoError(null);
      queryClient.invalidateQueries({ queryKey: ["myProfileSelf"] });
      queryClient.invalidateQueries({ queryKey: ["userProfileBase"] });
      queryClient.invalidateQueries({ queryKey: ["userProfile"] });
    },
    onError: (e: any) => {
      setPhotoError(e?.response?.data?.message ?? e?.message ?? "Upload failed — please try again.");
    },
  });

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ""; // allow re-picking the same file
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setPhotoError("Please choose an image file (JPG or PNG).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError("Image is too large — please pick one under 2 MB.");
      return;
    }
    setPhotoError(null);
    photoM.mutate(file);
  };

  // 2. Latest approved/paid payslip for gross/net salary (plan-gated module —
  //    fetched defensively so the page renders even when payroll is off-plan).
  const { data: payslips } = useQuery({
    queryKey: ["myProfileLatestPayslip"],
    queryFn: async () => {
      try {
        const token = localStorage.getItem("hrms_token");
        const res = await api.get(`/payroll/my-payslips`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        return res.data;
      } catch {
        return null;
      }
    },
  });

  if (isLoading) {
    return (
      <div className="p-6 md:p-8 max-w-5xl mx-auto">
        <TableSkeleton rowCount={5} columnCount={2} title="My Profile" subtitle="Loading your personal & employment profile..." showAvatar={true} />
      </div>
    );
  }

  const latestPayslip = Array.isArray(payslips) && payslips.length > 0 ? payslips[0] : null;
  const monthName = latestPayslip
    ? new Date(latestPayslip.year, (latestPayslip.month || 1) - 1).toLocaleString("default", { month: "long" })
    : null;
  const gross =
    latestPayslip
      ? Number(latestPayslip.grossEarnings ?? (Number(latestPayslip.basicPay ?? 0) + Number(latestPayslip.allowances ?? 0)))
      : null;
  const skills = Array.isArray(user?.skills) ? user.skills : [];
  const credentials = Array.isArray(user?.credentials) ? user.credentials : [];

  const fullName = `${user?.firstName || ""} ${user?.lastName || ""}`.trim();
  const initials = fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase())
    .join("");

  return (
    <div className="p-6 md:p-8 max-w-5xl mx-auto space-y-6">
      {/* Profile header */}
      <Card className="border-slate-200 shadow-sm">
        <CardContent className="p-6 flex flex-col sm:flex-row items-center sm:items-start gap-5">
          {/* v3.16.0: avatar + camera upload button (POST /employees/me/photo) */}
          <div className="relative shrink-0">
            <Avatar className="h-20 w-20 border-4 border-white shadow-md">
              <AvatarImage src={resolveAssetUrl(user?.profileImage) || ""} />
              <AvatarFallback className="bg-emerald-100 text-emerald-700 text-2xl font-bold">
                {initials || <User className="w-8 h-8" />}
              </AvatarFallback>
            </Avatar>
            <input
              type="file"
              ref={fileInputRef}
              accept="image/png, image/jpeg, image/jpg, image/webp"
              className="hidden"
              onChange={handlePhotoChange}
            />
            <button
              type="button"
              title="Change profile photo"
              aria-label="Change profile photo"
              disabled={photoM.isPending}
              onClick={() => fileInputRef.current?.click()}
              className="absolute -bottom-1 -right-1 flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-md transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {photoM.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Camera className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <div className="text-center sm:text-left space-y-1.5">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{fullName || "My Profile"}</h1>
            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs">
              {user?.designation?.name ? (
                <Badge variant="outline" className="bg-primary/5 text-primary border-primary/20">
                  {user.designation.name}
                </Badge>
              ) : null}
              {user?.department?.name ? (
                <Badge variant="secondary">{user.department.name}</Badge>
              ) : null}
              {user?.employeeCode ? (
                <Badge variant="outline" className="bg-slate-50 text-slate-600 border-slate-200 font-mono">
                  {user.employeeCode}
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-slate-500">
              {user?.email || `Login: ${user?.loginUsername || user?.employeeCode || "—"}`}
            </p>
            {photoM.isPending && (
              <p className="text-xs text-slate-500">Uploading your photo…</p>
            )}
            {photoError && (
              <p className="text-xs font-semibold text-rose-600">{photoError}</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Employment & personal data */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="bg-slate-50/75 border-b border-slate-100 py-4">
          <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-indigo-500" /> Employment & Personal Details
          </CardTitle>
          <CardDescription className="text-xs">
            Maintained by your HR team. Contact HR for any correction requests.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4 grid grid-cols-1 md:grid-cols-2 gap-x-10">
          <div>
            <InfoRow label="Employee ID" value={user?.employeeCode} />
            <InfoRow label="Date of Joining" value={fmtDate(user?.joiningDate)} />
            <InfoRow label="Department" value={user?.department?.name} />
            <InfoRow label="Designation" value={user?.designation?.name} />
            <InfoRow
              label="Reporting Manager"
              value={user?.reportingManager ? `${user.reportingManager.firstName} ${user.reportingManager.lastName}` : "—"}
            />
            <InfoRow label="Branch" value={user?.branch?.name} />
            <InfoRow label="Date of Birth" value={fmtDate(user?.dateOfBirth)} />
            <InfoRow label="Gender" value={humanize(user?.gender)} />
          </div>
          <div>
            <InfoRow label="Qualification" value={user?.qualification} />
            <InfoRow label="Technical Qualifications" value={user?.technicalQualifications} />
            <InfoRow label="Past Experience" value={user?.pastExperience} />
            <InfoRow label="Area of Expertise" value={user?.areaOfExpertise} />
            <InfoRow label="Blood Group" value={humanize(user?.bloodGroup)} />
            <InfoRow label="Phone" value={user?.phone} />
            <InfoRow label="Email" value={user?.email} />
          </div>
        </CardContent>
      </Card>

      {/* Statutory identifiers + latest payroll */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="bg-slate-50/75 border-b border-slate-100 py-4">
            <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" /> Statutory Identifiers
            </CardTitle>
            <CardDescription className="text-xs">
              EPFO / ESIC numbers mapped to your company filings.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <InfoRow label="PF UAN (Universal Account Number)" value={user?.uanNumber} />
            <InfoRow label="PF Account Number" value={user?.pfAccountNumber} />
            <InfoRow label="ESIC IP (Insurance Number)" value={user?.esicIpNumber} />
          </CardContent>
        </Card>

        <Card className="border-slate-200 shadow-sm">
          <CardHeader className="bg-slate-50/75 border-b border-slate-100 py-4">
            <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
              <Banknote className="w-4 h-4 text-emerald-600" /> Latest Salary
            </CardTitle>
            <CardDescription className="text-xs">
              {latestPayslip && monthName
                ? `${monthName} ${latestPayslip.year} payroll (${humanize(latestPayslip.status)})`
                : "No approved payslip published yet."}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <InfoRow label="Gross Salary" value={latestPayslip ? fmtCurrency(gross) : "—"} />
            <InfoRow label="Net Salary" value={latestPayslip ? fmtCurrency(latestPayslip.netSalary) : "—"} />
            <InfoRow label="Payroll Month" value={latestPayslip && monthName ? `${monthName} ${latestPayslip.year}` : "—"} />
            <div className="pt-3 text-xs text-slate-500">
              Full payslip history and PDF downloads live in{" "}
              <span className="font-semibold text-slate-700">My Payslips</span>.
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Skills */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="bg-slate-50/75 border-b border-slate-100 py-4">
          <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-indigo-500" /> My Skills
          </CardTitle>
          <CardDescription className="text-xs">
            {skills.length > 0
              ? `${skills.length} skill(s) on record.`
              : "No skills added yet — your manager or HR can add them, or request an addition."}
          </CardDescription>
        </CardHeader>
        {skills.length > 0 && (
          <CardContent className="pt-4 flex flex-wrap gap-2">
            {skills.map((skill: any) => (
              <span
                key={skill.id}
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold border ${
                  PROFICIENCY_STYLES[skill.proficiencyLevel] || PROFICIENCY_STYLES.INTERMEDIATE
                }`}
              >
                {skill.name}
                <span className="text-[10px] font-bold opacity-75">{humanize(skill.proficiencyLevel)}</span>
              </span>
            ))}
          </CardContent>
        )}
      </Card>

      {/* Courses & Certifications */}
      <Card className="border-slate-200 shadow-sm">
        <CardHeader className="bg-slate-50/75 border-b border-slate-100 py-4">
          <CardTitle className="text-base font-semibold text-slate-800 flex items-center gap-2">
            <Award className="w-4 h-4 text-amber-500" /> Courses &amp; Certifications
          </CardTitle>
          <CardDescription className="text-xs">
            Professional credentials, licenses and courses attended on record.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {credentials.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              No courses or certifications recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {credentials.map((c: any) => (
                <div key={c.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 hover:bg-slate-50/60">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{c.title}</span>
                      <Badge variant="outline" className={`text-[10px] font-bold ${CREDENTIAL_STATUS_STYLES[c.verificationStatus] || ""}`}>
                        {humanize(c.verificationStatus)}
                      </Badge>
                    </div>
                    <div className="text-xs text-slate-500">
                      {humanize(c.credentialType)}
                      {c.issuingAuthority ? ` • ${c.issuingAuthority}` : ""}
                      {c.registrationNumber ? ` • Reg/Lic: ${c.registrationNumber}` : ""}
                    </div>
                    <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-x-3">
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="w-3 h-3" /> Issued: {c.doesNotExpire ? "Permanent" : fmtDate(c.issueDate)}
                      </span>
                      {c.expiryDate && !c.doesNotExpire && (
                        <span className="inline-flex items-center gap-1">
                          <CalendarDays className="w-3 h-3" /> Expires: {fmtDate(c.expiryDate)}
                        </span>
                      )}
                    </div>
                  </div>
                  {c.documentUrl && (
                    <a
                      href={`${API_BASE_URL}${c.documentUrl}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-primary hover:underline self-start sm:self-center"
                    >
                      View Certificate
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="text-center text-[11px] text-slate-400 pb-2">
        Data shown comes from your HR records as of today.
      </div>
    </div>
  );
}
