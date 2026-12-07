/**
 * GlobizHR OCR Assistant — document validators (v3.9.6).
 *
 * These run fully in-product today: structural + checksum validation for the
 * Indian identity/financial identifiers collected during onboarding, payroll
 * and expenses. Pixel-level OCR extraction itself ships behind "Coming Soon"
 * (needs a hosted OCR service); until then, users can paste the identifier
 * text and get instant validation feedback.
 */

export interface ValidationResult {
  field: string;
  value: string;
  valid: boolean;
  message: string;
}

// --- Verhoeff checksum (used by Aadhaar) -----------------------------------

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const VERHOEFF_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];

export function verhoeffValidate(num: string): boolean {
  let c = 0;
  const digits = num.split("").reverse().map(Number);
  digits.forEach((d, i) => {
    c = VERHOEFF_D[c][VERHOEFF_P[(i + 1) % 8][d]];
  });
  return c === 0;
}

// --- Individual validators ---------------------------------------------------

const PAN_TYPE: Record<string, string> = {
  P: "Individual", C: "Company", H: "HUF", F: "Firm", A: "AOP",
  T: "Trust", B: "BOI", L: "Local authority", J: "Artificial juridical person", G: "Government",
};

function validatePAN(v: string): ValidationResult {
  const value = v.trim().toUpperCase();
  const base: ValidationResult = { field: "PAN", value, valid: false, message: "" };
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(value)) {
    return { ...base, message: "Format must be 5 letters, 4 digits, 1 letter (e.g., ABCDE1234F)." };
  }
  const type = PAN_TYPE[value[3]] || "Unknown entity type";
  return { ...base, valid: true, message: `Valid PAN format — holder type: ${type}.` };
}

function validateAadhaar(v: string): ValidationResult {
  const value = v.replace(/[\s-]/g, "").trim();
  const base: ValidationResult = { field: "Aadhaar", value, valid: false, message: "" };
  if (!/^\d{12}$/.test(value)) {
    return { ...base, message: "Aadhaar must be exactly 12 digits (spaces/hyphens allowed)." };
  }
  if (Number(value[0]) < 2) {
    return { ...base, message: "Aadhaar numbers start with 2–9; issued as UIDAIVID-1." };
  }
  if (!verhoeffValidate(value)) {
    return { ...base, message: "Checksum failed (Verhoeff) — likely a typo in the number." };
  }
  return { ...base, valid: true, message: "Valid Aadhaar — 12 digits with a correct Verhoeff checksum." };
}

function validateIFSC(v: string): ValidationResult {
  const value = v.trim().toUpperCase();
  const base: ValidationResult = { field: "IFSC", value, valid: false, message: "" };
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(value)) {
    return { ...base, message: "Format: 4 bank letters, '0', then 6 branch characters (e.g., HDFC0001234)." };
  }
  return { ...base, valid: true, message: `Valid IFSC structure — bank code ${value.slice(0, 4)}, branch ${value.slice(5)}.` };
}

function gstinChecksum(code: string): string {
  const mod36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    let val = mod36.indexOf(code[i]);
    const factor = i % 2 === 0 ? 1 : 2;
    val *= factor;
    sum += Math.floor(val / 36) + (val % 36);
  }
  return mod36[(36 - (sum % 36)) % 36];
}

function validateGSTIN(v: string): ValidationResult {
  const value = v.trim().toUpperCase();
  const base: ValidationResult = { field: "GSTIN", value, valid: false, message: "" };
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(value)) {
    return { ...base, message: "Format: 2-digit state + PAN + entity code + 'Z' + checksum (15 chars)." };
  }
  const expected = gstinChecksum(value);
  if (expected !== value[14]) {
    return { ...base, message: `Checksum failed — last character should be '${expected}'.` };
  }
  const state = Number(value.slice(0, 2));
  return { ...base, valid: true, message: `Valid GSTIN with correct checksum — state code ${state}.` };
}

function validateUAN(v: string): ValidationResult {
  const value = v.replace(/[\s-]/g, "").trim();
  const base: ValidationResult = { field: "UAN (EPFO)", value, valid: false, message: "" };
  if (!/^\d{12}$/.test(value)) return { ...base, message: "UAN must be 12 digits." };
  if (value === value[0].repeat(12)) return { ...base, message: "UAN cannot be a single repeated digit." };
  return { ...base, valid: true, message: "Valid UAN structure (12 digits)." };
}

function validateMobile(v: string): ValidationResult {
  const value = v.replace(/[\s-]/g, "").trim();
  const base: ValidationResult = { field: "Mobile (IN)", value, valid: false, message: "" };
  const bare = value.replace(/^\+91/, "").replace(/^0/, "");
  if (!/^[6-9]\d{9}$/.test(bare)) {
    return { ...base, message: "Indian mobiles are 10 digits starting 6–9 (+91/0 prefix allowed)." };
  }
  return { ...base, valid: true, message: "Valid Indian mobile number." };
}

function validateEmail(v: string): ValidationResult {
  const value = v.trim();
  const base: ValidationResult = { field: "Email", value, valid: false, message: "" };
  if (!/^[\w.+-]+@[\w-]+\.[\w.-]{2,}$/.test(value)) {
    return { ...base, message: "Enter a valid email address (name@company.tld)." };
  }
  return { ...base, valid: true, message: "Valid email format." };
}

function validateBankAccount(v: string): ValidationResult {
  const value = v.replace(/[\s-]/g, "").trim();
  const base: ValidationResult = { field: "Bank account", value, valid: false, message: "" };
  if (!/^\d{9,18}$/.test(value)) {
    return { ...base, message: "Indian account numbers are 9–18 digits." };
  }
  return { ...base, valid: true, message: "Valid digit-length for an Indian bank account." };
}

export const OCR_VALIDATORS: { key: string; label: string; placeholder: string; run: (v: string) => ValidationResult }[] = [
  { key: "pan", label: "PAN", placeholder: "ABCDE1234F", run: validatePAN },
  { key: "aadhaar", label: "Aadhaar", placeholder: "2345 6789 0123", run: validateAadhaar },
  { key: "ifsc", label: "IFSC", placeholder: "HDFC0001234", run: validateIFSC },
  { key: "gstin", label: "GSTIN", placeholder: "27ABCDE1234F1Z5", run: validateGSTIN },
  { key: "uan", label: "UAN (EPFO)", placeholder: "101234567890", run: validateUAN },
  { key: "mobile", label: "Mobile", placeholder: "98765 43210", run: validateMobile },
  { key: "email", label: "Email", placeholder: "name@company.com", run: validateEmail },
  { key: "bank", label: "Bank account", placeholder: "50100234567890", run: validateBankAccount },
];
