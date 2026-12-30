export { default as api, API_BASE_URL } from "../api";
export { documentsApi } from "./documents";
export { employeesApi } from "./employees";
export { attendanceApi, adminAttendanceApi } from "./attendance";
export { leavesApi } from "./leaves";
export { payrollApi } from "./payroll";
export { authApi } from "./auth";
export { designationsApi } from "./designations";
export { settingsApi } from "./settings";
export { organizationApi } from "./organization";
export { scheduleApi } from "./schedule";
export { auditApi } from "./audit";
export { surveysApi } from "./surveys";
export { marqueeApi, platformMarqueeApi } from "./marquee";
export type {
  MarqueeItem,
  MarqueeTone,
  MarqueeAdminPayload,
  MarqueePlatformPayload,
} from "./marquee";
export { legalApi } from "./legal";
export type {
  LegalPageSummary,
  LegalPageDetail,
  LegalPlatformPage,
  LegalUpsertPayload,
} from "./legal";

export { credentialsApi, credentialTypeLabels } from "./credentials";
export type {
  CredentialRow,
  ComplianceDashboard,
} from "./credentials";
