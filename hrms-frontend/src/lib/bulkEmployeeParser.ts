import * as XLSX from "xlsx";

// v3.22: bulk employee file parser with flexible column aliases, a
// user-adjustable column mapping (consumed by BulkImportEmployeesModal) and
// tolerant joining-date parsing (ISO / day-first / month-first / Excel serial).
// The wizard's Step10InviteEmployees also builds ParsedEmployeeRow/ParseResult
// literals, so every field added here stays OPTIONAL to keep that file
// compiling without changes.

export interface ParsedEmployeeRow {
  id: string;
  sheetName?: string; // v3.24.0 — source sheet for multi-sheet workbooks // temporary key for UI
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  department: string;
  designation: string;
  role: string;
  // v3.22 enrichment columns (optional for wizard compatibility)
  employeeCode?: string;
  branch?: string;
  joiningDate?: string; // ISO yyyy-mm-dd, or "" when absent/unrecognized
  employmentType?: string;
  // Journey & salary columns (optional for wizard compatibility); salary is
  // the quoted figure as written in the file — the backend's salaryBasis
  // decides how it is expanded into the full structure.
  salary?: string;
  salaryBasis?: string; // per-row override: GROSS | BASIC | CTC_ANNUAL | NONE
  // v3.39.0 — salary-template component values as written in the file
  // (monthly INR amounts, ctcAnnual yearly); the backend maps them through
  // the selected salary template with per-component overrides.
  ctcAnnual?: string;
  monthlyBasic?: string;
  monthlyHra?: string;
  monthlyDa?: string;
  monthlyConveyance?: string;
  monthlyMedical?: string;
  monthlySpecial?: string;
  pfEmployerMonthly?: string;
  professionalTaxMonthly?: string;
  tdsMonthly?: string;
  // v3.40.1 - statutory + deduction lines from the branch-wise workbook
  pfEmployeeMonthly?: string;
  esicEmployeeMonthly?: string;
  esicEmployerMonthly?: string;
  loanDeductionMonthly?: string;
  probationMonths?: string;
  uanNumber?: string;
  pfAccountNumber?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  panNumber?: string;
  gender?: string;
  warnings?: string[]; // client-side parse warnings (unrecognized dates, ...)
  isValid: boolean;
  validationError?: string;
}

export interface ParseResult {
  rows: ParsedEmployeeRow[];
  totalCount: number;
  validCount: number;
  invalidCount: number;
  fileName: string;
  fileSize: number;
  // v3.22: raw file contents kept so the modal can re-map columns live
  columns?: string[]; // file column headers, in file order
  rawRows?: Record<string, string>[]; // formatted cell values keyed by header
  rawCellValues?: Record<string, string>[]; // unformatted values (serials preserved)
  autoMapping?: ColumnMapping; // alias-matcher's suggested mapping
  // v3.24.0 — ALL sheets of a workbook, so branch-wise files (one sheet per
  // branch) import in a single upload with per-sheet branch assignment.
  sheets?: SheetParse[];
}

export interface SheetParse {
  sheetName: string;
  rows: ParsedEmployeeRow[];
  validCount: number;
  invalidCount: number;
  columns: string[];
  rawRows: Record<string, string>[];
  rawCellValues: Record<string, string>[];
  autoMapping: ColumnMapping;
}

// System field (modal row) → selected file column header ("" = not mapped)
export interface ColumnMapping {
  firstName: string;
  lastName: string;
  fullName: string; // v3.28.0 — auto-split into first/last name
  email: string;
  phone: string;
  department: string;
  designation: string;
  branch: string;
  role: string;
  employeeCode: string;
  joiningDate: string;
  employmentType: string;
  salary: string;
  salaryBasis: string;
  // v3.39.0 — salary-template component columns. Each maps to a file column
  // holding a monthly INR amount (ctcAnnual is yearly); values override the
  // selected salary template's computed percentages per component.
  ctcAnnual: string;
  monthlyBasic: string;
  monthlyHra: string;
  monthlyDa: string;
  monthlyConveyance: string;
  monthlyMedical: string;
  monthlySpecial: string;
  pfEmployerMonthly: string;
  professionalTaxMonthly: string;
  tdsMonthly: string;
  // v3.40.1 - statutory + deduction lines (branch-wise workbook)
  pfEmployeeMonthly: string;
  esicEmployeeMonthly: string;
  esicEmployerMonthly: string;
  loanDeductionMonthly: string;
  probationMonths: string;
  uanNumber: string;
  pfAccountNumber: string;
  // v3.43.0 — bank details (round-trip with the export template columns)
  bankName: string;
  accountNumber: string;
  ifscCode: string;
  panNumber: string;
  gender: string;
}

export interface SystemFieldDef {
  key: keyof ColumnMapping;
  label: string;
  required: boolean;
  aliases: string[]; // normalized (via normalizeKey) header aliases
}

export const SYSTEM_FIELDS: SystemFieldDef[] = [
  { key: "firstName", label: "First Name", required: true, aliases: ["firstname", "fname", "givenname"] },
  { key: "lastName", label: "Last Name", required: true, aliases: ["lastname", "lname", "surname"] },
  { key: "fullName", label: "Full Name (auto-split)", required: false, aliases: ["fullname", "name", "employeename", "employeefullname", "empname", "empfullname", "staffname", "candidatename", "employeesname", "employeename1"] },
  { key: "email", label: "Email", required: false, aliases: ["email", "emailaddress", "workemail", "mail"] },
  { key: "phone", label: "Phone", required: false, aliases: ["phone", "phonenumber", "mobile", "contact", "cell"] },
  { key: "department", label: "Department", required: false, aliases: ["department", "dept", "division"] },
  { key: "designation", label: "Designation", required: false, aliases: ["designation", "jobtitle", "position", "title"] },
  { key: "branch", label: "Branch", required: false, aliases: ["branch", "location", "office", "site", "officebranch"] },
  { key: "role", label: "Role", required: false, aliases: ["role", "systemrole"] },
  { key: "employeeCode", label: "Employee ID", required: false, aliases: ["employeeid", "employeecode", "empid", "empcode", "code"] },
  { key: "joiningDate", label: "Date of Joining", required: false, aliases: ["dateofjoining", "doj", "joiningdate", "joining"] },
  { key: "employmentType", label: "Employment Type", required: false, aliases: ["employmenttype", "employeetype", "workertype", "type"] },
  { key: "salary", label: "Salary", required: false, aliases: ["monthlysalary", "salary", "grosssalary", "monthlygross", "grossamount", "gross"] },
  { key: "salaryBasis", label: "Salary Basis", required: false, aliases: ["salarybasis", "basis"] },
  // v3.39.0 — salary-template component columns (monthly INR amounts;
  // ctcAnnual is the yearly CTC). Values override the selected template.
  { key: "ctcAnnual", label: "Annual CTC", required: false, aliases: ["annualctc", "ctcannual", "ctc", "annualcosttocompany"] },
  { key: "monthlyBasic", label: "Monthly Basic", required: false, aliases: ["monthlybasic", "basic", "basicpay", "basicsalary", "basicmonthly", "fixedbasic", "basicwage", "basicwages"] },
  { key: "monthlyHra", label: "Monthly HRA", required: false, aliases: ["monthlyhra", "hra", "hramonthly", "houserentallowance"] },
  { key: "monthlyDa", label: "Monthly DA", required: false, aliases: ["monthlyda", "da", "dearnessallowance", "dearness"] },
  { key: "monthlyConveyance", label: "Monthly Conveyance", required: false, aliases: ["monthlyconveyance", "conveyance", "conveyanceallowance", "transportallowance"] },
  { key: "monthlyMedical", label: "Monthly Medical", required: false, aliases: ["monthlymedical", "medical", "medicalallowance"] },
  { key: "monthlySpecial", label: "Monthly Special Allowance", required: false, aliases: ["monthlyspecial", "specialallowance", "special", "otherspecialallowance", "bonus", "monthlybonus", "attendancebonus"] },
  { key: "pfEmployerMonthly", label: "PF Employer (Monthly)", required: false, aliases: ["pfemployermonthly", "pfemployer", "employerpf", "pfemployercontribution", "epfemployer"] },
  { key: "professionalTaxMonthly", label: "Professional Tax (Monthly)", required: false, aliases: ["professionaltaxmonthly", "professionaltax", "ptmonthly", "ptax"] },
  { key: "tdsMonthly", label: "TDS (Monthly)", required: false, aliases: ["tdsmonthly", "tds", "monthlytds", "incometaxdeduction"] },
  // v3.40.1 - statutory + deduction lines (branch-wise payroll workbook)
  { key: "pfEmployeeMonthly", label: "PF Employee (Monthly)", required: false, aliases: ["pfemployeemonthly", "pfemployee", "employeepf", "pfemployeecontribution", "epfemployee", "employeepfdeduction"] },
  { key: "esicEmployeeMonthly", label: "ESIC Employee (Monthly)", required: false, aliases: ["esicemployeemonthly", "esicemployee", "employeeesic", "esicemployeededuction"] },
  { key: "esicEmployerMonthly", label: "ESIC Employer (Monthly)", required: false, aliases: ["esicemployermonthly", "esicemployer", "employeresic", "esicemployercontribution"] },
  { key: "loanDeductionMonthly", label: "Loan Deduction (Monthly)", required: false, aliases: ["loandeductionmonthly", "loandeduction", "loan", "loanemi", "monthlyloandeduction"] },
  { key: "probationMonths", label: "Probation Months", required: false, aliases: ["probationmonths", "probation"] },
  { key: "uanNumber", label: "UAN Number", required: false, aliases: ["uan", "uannumber", "uanno"] },
  { key: "pfAccountNumber", label: "PF Account Number", required: false, aliases: ["pfnumber", "pfaccount", "pfaccountnumber"] },
  // v3.43.0 — bank details columns (aliases cover the export template's
  // "Bank A/C" / "IFSC" / "PAN" headers plus common variants)
  { key: "bankName", label: "Bank Name", required: false, aliases: ["bankname", "bank", "bankdetails", "bankbranch", "salarybank"] },
  { key: "accountNumber", label: "Bank A/C", required: false, aliases: ["bankac", "bankaccount", "accountnumber", "accountno", "acno", "bankaccountnumber", "salaryaccount", "bankacno"] },
  { key: "ifscCode", label: "IFSC", required: false, aliases: ["ifsc", "ifsccode", "ifscno"] },
  { key: "panNumber", label: "PAN", required: false, aliases: ["pan", "pannumber", "panno", "pancard", "pancardnumber"] },
  { key: "gender", label: "Gender", required: false, aliases: ["gender", "sex"] },
];

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Normalizes headers to known fields
 */
function normalizeKey(key: string): string {
  return key.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

// ---------------------------------------------------------------
// Joining-date parsing (mirrors the backend's parseFlexibleDate)
// ---------------------------------------------------------------

function buildIsoDate(year: number, month: number, day: number): string | null {
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null; // e.g. 31-02-2026
  }
  return date.toISOString().split("T")[0];
}

// Excel serial day number → ISO date (1899-12-30 epoch, per spec)
function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2958465) return null;
  return new Date(Date.UTC(1899, 11, 30) + serial * 86400000)
    .toISOString()
    .split("T")[0];
}

/**
 * Accepts 'YYYY-MM-DD', 'DD-MM-YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY' (the
 * month-first reading only when the day part is > 12 — otherwise day-first
 * wins), bare Excel serial numbers and 8-digit YYYYMMDD runs. Returns an ISO
 * string or null when the value is not a real calendar date.
 */
export function parseFlexibleDateString(value: unknown): string | null {
  if (value instanceof Date) {
    if (isNaN(value.getTime())) return null;
    return buildIsoDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }
  const raw = value === null || value === undefined ? "" : String(value).trim();
  if (!raw) return null;

  // Bare digits: an 8-digit run reads as YYYYMMDD, otherwise an Excel serial
  if (/^\d+$/.test(raw)) {
    if (raw.length === 8) {
      return buildIsoDate(
        Number(raw.slice(0, 4)),
        Number(raw.slice(4, 6)),
        Number(raw.slice(6, 8)),
      );
    }
    const serial = Number(raw);
    if (serial >= 1000 && serial <= 2958465) {
      return excelSerialToIso(serial);
    }
    return null;
  }

  // ISO first: YYYY-MM-DD (slash/dot variants tolerated)
  let m = raw.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (m) {
    return buildIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // D/M/Y or M/D/Y — MM/DD only when the day part is > 12, else prefer DD/MM
  m = raw.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const year = Number(m[3]);
    if (b > 12) {
      return buildIsoDate(year, a, b); // must be MM/DD/YYYY
    }
    return buildIsoDate(year, b, a); // DD/MM/YYYY preferred
  }

  return null;
}

/**
 * Resolves the joining-date cell: the formatted display string is tried
 * first, then the raw underlying cell value (which preserves Excel serial
 * numbers and 8-digit runs). Returns the ISO date, or null plus the
 * unrecognized display text for the row warning.
 */
function resolveJoiningDate(
  displayValue: string,
  rawValue: string,
): { iso: string | null; unrecognized: string | null } {
  const display = (displayValue ?? "").trim();
  for (const candidate of [display, rawValue ?? ""]) {
    if (!candidate) continue;
    const iso = parseFlexibleDateString(candidate);
    if (iso) return { iso, unrecognized: null };
  }
  if (!display) return { iso: null, unrecognized: null };
  return { iso: null, unrecognized: display };
}

// ---------------------------------------------------------------
// Column matching + row building
// ---------------------------------------------------------------

function pickColumn(columns: string[], aliases: string[]): string {
  for (const column of columns) {
    if (aliases.includes(normalizeKey(column))) return column;
  }
  return "";
}

/**
 * Suggests a ColumnMapping for the file's columns via the alias matcher.
 */
export function autoDetectMapping(columns: string[]): ColumnMapping {
  const mapping = {} as ColumnMapping;
  for (const field of SYSTEM_FIELDS) {
    mapping[field.key] = pickColumn(columns, field.aliases);
  }
  return mapping;
}

function mapCell(row: Record<string, string>, column: string): string {
  if (!column) return "";
  return (row[column] ?? "").toString().trim();
}

function normalizeRole(raw: string): string {
  const upper = (raw || "").toUpperCase();
  if (upper.includes("HR")) return "HR_HEAD";
  if (upper.includes("MANAGE")) return "MANAGER";
  return "EMPLOYEE";
}

/**
 * v3.28.0 — smart full-name splitter used when the CSV carries a single
 * "Full Name" column instead of First/Last.
 *
 * Handles the real-world mess:
 *  • honorifics and suffixes are stripped (Mr./Mrs./Dr./Er./Prof./Jr./Sr./III…)
 *  • "Surname, Given" comma format is recognised (the part BEFORE the comma
 *    is the surname)
 *  • "Amit Kumar Sharma" → first "Amit", last "Kumar Sharma" (everything
 *    after the first token becomes the last name — the convention Indian
 *    payroll files follow)
 *  • single-word names keep the word as the first name
 */
export function splitFullName(raw: string): { firstName: string; lastName: string } {
  let value = (raw ?? "").toString().trim().replace(/\s+/g, " ");
  if (!value) return { firstName: "", lastName: "" };

  const HONORIFICS = new Set([
    "mr", "mr.", "mrs", "mrs.", "ms", "ms.", "miss", "dr", "dr.", "er", "er.",
    "prof", "prof.", "rev", "shri", "smt", "smt.", "md", "esq",
  ]);
  const SUFFIXES = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv", "phd", "ph.d"]);

  // "Sharma, Amit Kumar" → surname before the comma
  if (value.includes(",")) {
    const [before, after] = value.split(",");
    const firstPart = (after ?? "").trim();
    const lastPart = (before ?? "").trim();
    if (firstPart && lastPart) {
      const f = firstPart.split(" ").filter(Boolean);
      return { firstName: f[0] ?? "", lastName: [f.slice(1).join(" "), lastPart].filter(Boolean).join(" ") };
    }
  }

  let tokens = value.split(" ").filter(Boolean);
  // strip leading honorifics
  while (tokens.length > 1 && HONORIFICS.has(tokens[0].toLowerCase())) tokens = tokens.slice(1);
  // strip trailing suffixes
  while (tokens.length > 1 && SUFFIXES.has(tokens[tokens.length - 1].toLowerCase().replace(/\./g, ""))) tokens = tokens.slice(0, -1);
  if (tokens.length === 0) return { firstName: "", lastName: "" };
  if (tokens.length === 1) return { firstName: tokens[0], lastName: "" };
  return { firstName: tokens[0], lastName: tokens.slice(1).join(" ") };
}

function buildRow(
  displayRow: Record<string, string>,
  rawRow: Record<string, string>,
  mapping: ColumnMapping,
  index: number,
  seenEmails: Set<string>,
): ParsedEmployeeRow {
  let firstName = mapCell(displayRow, mapping.firstName);
  let lastName = mapCell(displayRow, mapping.lastName);

  // v3.28.0 — mapped "Full Name" column: smart split into first/last.
  // Explicit First/Last columns win when they carry values; the split only
  // fills what is missing.
  const fullNameValue = mapping.fullName ? mapCell(displayRow, mapping.fullName) : "";
  if (fullNameValue && (!firstName || !lastName)) {
    const split = splitFullName(fullNameValue);
    if (!firstName) firstName = split.firstName;
    if (!lastName) lastName = split.lastName;
  }

  // Fallback when a full name is provided under a Name / Full Name column
  // that the mapper did not pick up (same smart splitter)
  if (!firstName && !lastName) {
    for (const [key, val] of Object.entries(displayRow)) {
      const normalized = normalizeKey(key);
      const value = (val ?? "").toString().trim();
      if (
        value &&
        [
          "name",
          "fullname",
          "employeename",
          "employeefullname",
          "empname",
          "empfullname",
          "staffname",
          "candidatename",
          "employeesname",
        ].includes(normalized)
      ) {
        const split = splitFullName(value);
        firstName = split.firstName;
        lastName = split.lastName;
        break;
      }
    }
  }

  const email = mapCell(displayRow, mapping.email).toLowerCase();
  const phone = mapCell(displayRow, mapping.phone);
  const department = mapCell(displayRow, mapping.department);
  const designation = mapCell(displayRow, mapping.designation);
  const role = mapCell(displayRow, mapping.role) || "EMPLOYEE";
  const employeeCode = mapCell(displayRow, mapping.employeeCode);
  const branch = mapCell(displayRow, mapping.branch);
  const employmentType = mapCell(displayRow, mapping.employmentType);
  const salary = mapCell(displayRow, mapping.salary);
  const salaryBasis = mapCell(displayRow, mapping.salaryBasis);
  // v3.39.0 — salary-template component columns
  const ctcAnnual = mapCell(displayRow, mapping.ctcAnnual);
  const monthlyBasic = mapCell(displayRow, mapping.monthlyBasic);
  const monthlyHra = mapCell(displayRow, mapping.monthlyHra);
  const monthlyDa = mapCell(displayRow, mapping.monthlyDa);
  const monthlyConveyance = mapCell(displayRow, mapping.monthlyConveyance);
  const monthlyMedical = mapCell(displayRow, mapping.monthlyMedical);
  const monthlySpecial = mapCell(displayRow, mapping.monthlySpecial);
  const pfEmployerMonthly = mapCell(displayRow, mapping.pfEmployerMonthly);
  const professionalTaxMonthly = mapCell(displayRow, mapping.professionalTaxMonthly);
  const tdsMonthly = mapCell(displayRow, mapping.tdsMonthly);
  // v3.40.1 - statutory + deduction lines (branch-wise workbook)
  const pfEmployeeMonthly = mapCell(displayRow, mapping.pfEmployeeMonthly);
  const esicEmployeeMonthly = mapCell(displayRow, mapping.esicEmployeeMonthly);
  const esicEmployerMonthly = mapCell(displayRow, mapping.esicEmployerMonthly);
  const loanDeductionMonthly = mapCell(displayRow, mapping.loanDeductionMonthly);
  const probationMonths = mapCell(displayRow, mapping.probationMonths);
  const uanNumber = mapCell(displayRow, mapping.uanNumber);
  const pfAccountNumber = mapCell(displayRow, mapping.pfAccountNumber);
  const bankName = mapCell(displayRow, mapping.bankName);
  const accountNumber = mapCell(displayRow, mapping.accountNumber);
  const ifscCode = mapCell(displayRow, mapping.ifscCode);
  const panNumber = mapCell(displayRow, mapping.panNumber);
  const gender = mapCell(displayRow, mapping.gender);

  const warnings: string[] = [];
  let joiningDate = "";
  if (mapping.joiningDate) {
    const resolved = resolveJoiningDate(
      mapCell(displayRow, mapping.joiningDate),
      mapCell(rawRow, mapping.joiningDate),
    );
    if (resolved.iso) {
      joiningDate = resolved.iso;
    } else if (resolved.unrecognized) {
      warnings.push(
        `Joining date "${resolved.unrecognized}" not recognized — defaulted to today`,
      );
    }
  }

  // Validation
  let isValid = true;
  let validationError = "";

  if (!email) {
    // v3.24.0 — email is optional: rows without one still import. The
    // backend mints a unique @noemail.local placeholder, skips the invite
    // email, and auto-generates the Employee ID.
    warnings.push(
      "No email — a placeholder address will be assigned and the Employee ID auto-generated",
    );
  } else if (!EMAIL_REGEX.test(email)) {
    isValid = false;
    validationError = "Invalid email format";
  } else if (seenEmails.has(email)) {
    isValid = false;
    validationError = "Duplicate email in file";
  }

  if (isValid && email) {
    seenEmails.add(email);
  }

  // Default names if missing (mirrors the backend's behavior)
  if (!firstName && email) {
    firstName = email.split("@")[0] || "Team";
  }
  if (!lastName) {
    lastName = "Member";
  }

  return {
    id: `row-${index}-${Date.now()}`,
    firstName,
    lastName,
    email,
    phone,
    department,
    designation,
    role: normalizeRole(role),
    employeeCode,
    branch,
    joiningDate,
    employmentType,
    salary,
    salaryBasis,
    ctcAnnual,
    monthlyBasic,
    monthlyHra,
    monthlyDa,
    monthlyConveyance,
    monthlyMedical,
    monthlySpecial,
    pfEmployerMonthly,
    professionalTaxMonthly,
    tdsMonthly,
    pfEmployeeMonthly,
    esicEmployeeMonthly,
    esicEmployerMonthly,
    loanDeductionMonthly,
    probationMonths,
    uanNumber,
    pfAccountNumber,
    bankName,
    accountNumber,
    ifscCode,
    panNumber,
    gender,
    warnings,
    isValid,
    validationError,
  };
}

function buildRows(
  displayRows: Record<string, string>[],
  rawRows: Record<string, string>[],
  mapping: ColumnMapping,
  sharedSeenEmails?: Set<string>, // v3.24.0 — dedupe across all sheets
): {
  rows: ParsedEmployeeRow[];
  validCount: number;
  invalidCount: number;
} {
  const seenEmails = sharedSeenEmails ?? new Set<string>();
  const parsedRows = displayRows.map((displayRow, i) =>
    buildRow(displayRow, rawRows[i] ?? {}, mapping, i, seenEmails),
  );
  return {
    rows: parsedRows,
    validCount: parsedRows.filter((r) => r.isValid).length,
    invalidCount: parsedRows.filter((r) => !r.isValid).length,
  };
}

/**
 * Re-runs the mapping when the user changes a column select in the modal.
 * Requires a ParseResult produced by parseEmployeeFile (rawRows present);
 * otherwise returns the result untouched.
 */
export function applyColumnMapping(
  result: ParseResult,
  mapping: ColumnMapping,
): ParseResult {
  if (!result.rawRows) return result;
  const first = buildRows(
    result.rawRows,
    result.rawCellValues ?? [],
    mapping,
  );
  // v3.40.1 — rebuild EVERY sheet: the mapping UI edits the first sheet;
  // the other sheets keep their own auto-mapping so a re-map no longer
  // wipes the remaining sheets from the import.
  const sheets = result.sheets?.map((sh, idx) => {
    if (idx === 0) {
      const rebuilt = buildRows(sh.rawRows, sh.rawCellValues ?? [], mapping);
      rebuilt.rows.forEach((r) => {
        r.sheetName = sh.sheetName;
      });
      return { ...sh, ...rebuilt, autoMapping: mapping };
    }
    const rebuilt = buildRows(sh.rawRows, sh.rawCellValues ?? [], sh.autoMapping);
    rebuilt.rows.forEach((r) => {
      r.sheetName = sh.sheetName;
    });
    return { ...sh, ...rebuilt };
  });
  const validCount = sheets
    ? sheets.reduce((s, sh) => s + sh.validCount, 0)
    : first.validCount;
  const invalidCount = sheets
    ? sheets.reduce((s, sh) => s + sh.invalidCount, 0)
    : first.invalidCount;
  return {
    ...result,
    rows: first.rows,
    validCount,
    invalidCount,
    autoMapping: mapping,
    ...(sheets ? { sheets } : {}),
  };
}

function stringifyRow(row: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(row)) {
    out[key] = val === null || val === undefined ? "" : String(val).trim();
  }
  return out;
}

// Blank Excel headers surface as "__EMPTY" keys — hide them from the mapper
function isUsableColumn(header: string): boolean {
  const label = header.trim();
  return !!label && !/^__EMPTY/i.test(label);
}

/**
 * Parses an Excel (.xlsx, .xls) or CSV (.csv) file into structured employee
 * records with validation. The raw columns/cells are returned alongside the
 * auto-mapped rows so the modal's column-mapping step can re-map live.
 */
export async function parseEmployeeFile(
  file: File,
  opts?: { headerRowIndex?: number },
): Promise<ParseResult> {
  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: "array" });

  // v3.28.0 — the user picks which row holds the headers (some exports carry
  // title/meta rows above the real header). sheet_to_json's `range` option
  // starts reading headers from that 0-based row, skipping everything above.
  const headerRow = opts?.headerRowIndex ?? 0;
  const parseRange = headerRow > 0 ? headerRow : undefined;

  // v3.24.0 — read EVERY sheet: branch-wise workbooks carry one sheet per
  // branch. The first sheet still populates the top-level fields for
  // backwards compatibility.
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error("The uploaded file does not contain any readable sheets.");
  }

  const seenEmails = new Set<string>();
  const sheets: SheetParse[] = [];
  // Grid readers: header:1 returns an array-of-arrays so we can slice rows in
  // JS (v3.28.0 — deterministic header-row selection, no sheet_to_json range
  // semantics). Two passes: formatted values for display, raw values (Excel
  // serials preserved) for the joining-date resolver.
  const readGrid = (worksheet: any, raw: boolean): string[][] =>
    (XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "", raw }) as any[][]).map(
      (cells) => (cells ?? []).map((c) => (c === null || c === undefined ? "" : String(c)))
    );

  /** Grid rows → row objects keyed by the CHOSEN header row's cells. */
  const rowsFromGrid = (
    grid: string[][],
    headerIdx: number
  ): { displayRows: Record<string, string>[]; columns: string[] } => {
    const headerCells = (grid[headerIdx] ?? []).map((c) => c.trim());
    const columns: string[] = [];
    const seenCols = new Set<string>();
    headerCells.forEach((h) => {
      if (!seenCols.has(h)) {
        seenCols.add(h);
        if (isUsableColumn(h)) columns.push(h);
      }
    });
    const width = headerCells.length;
    const displayRows: Record<string, string>[] = [];
    for (let i = headerIdx + 1; i < grid.length; i++) {
      const cells = grid[i] ?? [];
      // skip fully empty rows (title/blank separators below the header)
      if (cells.every((c) => !c.trim())) continue;
      const row: Record<string, string> = {};
      for (let c = 0; c < width; c++) {
        const key = headerCells[c] || `__EMPTY_${c}`;
        row[key] = cells[c] ?? "";
      }
      displayRows.push(row);
    }
    return { displayRows, columns };
  };

  for (const sheetName of workbook.SheetNames) {
    const worksheet = workbook.Sheets[sheetName];
    if (!worksheet) continue;
    const displayGrid = readGrid(worksheet, false);
    const rawGrid = readGrid(worksheet, true);
    const { displayRows: sheetDisplay, columns: sheetColumns } = rowsFromGrid(displayGrid, headerRow);
    // raw grid aligned by the same row positions: rebuild with the SAME
    // slicing logic so rawCellValues[i] matches displayRows[i]
    const rawHeader = (rawGrid[headerRow] ?? []).map((c) => c.trim());
    const rawWidth = Math.max(rawHeader.length, 1);
    const sheetRaw: Record<string, string>[] = [];
    for (let i = headerRow + 1; i < rawGrid.length; i++) {
      const cells = rawGrid[i] ?? [];
      if (cells.every((c) => !String(c).trim())) continue;
      const row: Record<string, string> = {};
      for (let c = 0; c < rawWidth; c++) {
        row[rawHeader[c] || `__EMPTY_${c}`] = String(cells[c] ?? "");
      }
      sheetRaw.push(row);
    }
    if (sheetDisplay.length === 0) continue;

    const sheetMapping = autoDetectMapping(sheetColumns);
    const built = buildRows(sheetDisplay, sheetRaw, sheetMapping, seenEmails);
    built.rows.forEach((r) => {
      r.sheetName = sheetName;
    });
    sheets.push({
      sheetName,
      rows: built.rows,
      validCount: built.validCount,
      invalidCount: built.invalidCount,
      columns: sheetColumns,
      rawRows: sheetDisplay,
      rawCellValues: sheetRaw,
      autoMapping: sheetMapping,
    });
  }

  const worksheet = workbook.Sheets[firstSheetName];
  const firstDisplayGrid = readGrid(worksheet, false);
  const firstRawGrid = readGrid(worksheet, true);
  const firstParsed = rowsFromGrid(firstDisplayGrid, headerRow);
  const displayRows = firstParsed.displayRows;

  // raw grid aligned to the same kept rows (skip empty rows identically)
  const rawHeaderFirst = (firstRawGrid[headerRow] ?? []).map((c) => c.trim());
  const rawWidthFirst = Math.max(rawHeaderFirst.length, 1);
  const rawCellValues: Record<string, string>[] = [];
  for (let i = headerRow + 1; i < firstRawGrid.length; i++) {
    const cells = firstRawGrid[i] ?? [];
    if (cells.every((c) => !String(c).trim())) continue;
    const row: Record<string, string> = {};
    for (let c = 0; c < rawWidthFirst; c++) {
      row[rawHeaderFirst[c] || `__EMPTY_${c}`] = String(cells[c] ?? "");
    }
    rawCellValues.push(row);
  }

  if (!displayRows || displayRows.length === 0) {
    throw new Error("The uploaded file is empty or has no data rows.");
  }

  // File columns in file order (from the chosen header row; blank excluded)
  const columns = firstParsed.columns;

  const autoMapping = autoDetectMapping(columns);
  const { rows, validCount, invalidCount } = buildRows(
    displayRows,
    rawCellValues,
    autoMapping,
  );

  return {
    rows,
    totalCount: rows.length,
    validCount,
    invalidCount,
    fileName: file.name,
    fileSize: file.size,
    columns,
    rawRows: displayRows,
    rawCellValues,
    autoMapping,
    sheets,
  };
}

// ---------------------------------------------------------------
// Sample template downloads (headers match the parser's aliases; required
// fields are marked with an asterisk, everything else optional)
// ---------------------------------------------------------------

const SAMPLE_HEADERS = [
  "Employee ID",
  "Full Name",
  "First Name*",
  "Last Name*",
  "Email*",
  "Phone",
  "Department",
  "Designation",
  "Branch",
  "Role",
  "Date of Joining",
  "Employment Type",
  "Gender",
  "Annual CTC",
  "Monthly Basic",
  "Monthly HRA",
  "Monthly DA",
  "Monthly Conveyance",
  "Monthly Medical",
  "Monthly Special Allowance",
  "PF Employer (Monthly)",
  "Professional Tax (Monthly)",
  "TDS (Monthly)",
  // v3.43.0 — bank details columns (encrypted at rest after import)
  "Bank Name",
  "Bank A/C",
  "IFSC",
  "PAN",
];

// Row 2 demonstrates a DD-MM-YYYY date, row 3 an ambiguous slash date (read
// day-first), row 4 the optional columns left blank. Every row is exactly
// SAMPLE_HEADERS.length cells wide — a ragged row silently shifts values
// onto the wrong headers.
const SAMPLE_ROWS: string[][] = [
  [
    "EMP-001",
    "Alexander Wright",
    "Alexander",
    "Wright",
    "alexander.wright@acmecorp.com",
    "+91 98400 11111",
    "IT",
    "Senior Developer",
    "Headquarters",
    "EMPLOYEE",
    "2026-01-15",
    "PERMANENT",
    "MALE",
    "600000",
    "20000",
    "10000",
    "10000",
    "1600",
    "1250",
    "",
    "2400",
    "208",
    "0",
    "HDFC Bank",
    "50100234567890",
    "HDFC0000123",
    "ABCDE1234F",
  ],
  [
    "EMP-002",
    "Sophia Chen",
    "Sophia",
    "Chen",
    "sophia.chen@acmecorp.com",
    "+91 98400 22222",
    "HR",
    "HR Specialist",
    "Bangalore Branch",
    "HR_HEAD",
    "15-02-2026",
    "CONTRACT",
    "FEMALE",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ],
  [
    "EMP-003",
    "Marcus Vance",
    "Marcus",
    "Vance",
    "marcus.vance@acmecorp.com",
    "+1 (555) 456-7890",
    "Finance",
    "Financial Analyst",
    "Pune Office",
    "EMPLOYEE",
    "03/03/2026",
    "PERMANENT",
    "MALE",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ],
  [
    "EMP-004",
    "Elena Rostova",
    "Elena",
    "Rostova",
    "elena.rostova@acmecorp.com",
    "+1 (555) 567-8901",
    "Sales",
    "Account Executive",
    "",
    "EMPLOYEE",
    "",
    "",
    "FEMALE",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ],
  [
    "EMP-005",
    "David Kim",
    "David",
    "Kim",
    "david.kim@acmecorp.com",
    "+1 (555) 678-9012",
    "Support",
    "Support Lead",
    "Delhi Branch",
    "MANAGER",
    "2025-11-10",
    "INTERN",
    "MALE",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
    "",
  ],
];

/**
 * Downloads a sample Excel (.xlsx) template
 */
export function downloadSampleExcelTemplate() {
  // Pad any ragged row to the header width so values can never drift
  // onto the wrong column.
  const width = SAMPLE_HEADERS.length;
  const alignedRows = SAMPLE_ROWS.map((r) =>
    r.length === width ? r : [...r, ...Array(Math.max(0, width - r.length)).fill("")],
  );
  const worksheet = XLSX.utils.aoa_to_sheet([SAMPLE_HEADERS, ...alignedRows]);

  // Set column widths
  worksheet["!cols"] = SAMPLE_HEADERS.map((header, i) => ({
    wch: [14, 15, 15, 32, 20, 18, 22, 20, 12, 14, 16, 10][i] ?? 15,
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Employees");
  XLSX.writeFile(workbook, "employee_import_template.xlsx");
}

/**
 * Downloads a sample CSV (.csv) template
 */
export function downloadSampleCsvTemplate() {
  const worksheet = XLSX.utils.aoa_to_sheet([SAMPLE_HEADERS, ...SAMPLE_ROWS]);
  const csvOutput = XLSX.utils.sheet_to_csv(worksheet);

  const blob = new Blob([csvOutput], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", "employee_import_template.csv");
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
