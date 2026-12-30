"use client";

import { resolveAssetUrl } from "@/lib/api";
import {
  DEFAULT_SECTION_ORDER,
  resolvePayslipTemplate,
  type PayslipAddressMode,
  type PayslipSectionKey,
  type PayslipTemplateId,
  type PayslipTemplateMeta,
} from "@/lib/payslipTemplates";

// src/lib/pdf.ts
// ALL client-side PDF generation goes through jsPDF (real text-based vector
// PDFs) — no html canvas capture anywhere.

import { jsPDF } from "jspdf";
import { formatMoney, DEFAULT_CURRENCY } from "./currency";

// ── v3.21.0: Embedded professional font (DejaVu Sans) ──────────────────────
// jsPDF's base-14 Helvetica uses WinAnsi encoding, so the rupee sign (₹,
// U+20B9) rendered as garbage in every payslip/report and the typography
// differed from the server-side PDFs (which embed DejaVu Sans). The TTFs
// live in public/fonts (same files the backend LetterheadPdf registers).
const PDF_FONT = "GlobizHR";
let fontB64: { regular: string; bold: string } | null | undefined;

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

async function loadFontB64(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return arrayBufferToBase64(await res.arrayBuffer());
  } catch {
    return null;
  }
}

/** Idempotently register DejaVu Sans (regular + bold/italic) on a jsPDF
 * instance. Falls back to the built-in Helvetica when the font files are
 * unreachable (offline) so PDF generation never breaks. */
export async function ensurePdfFonts(doc: jsPDF): Promise<void> {
  if (!fontB64) {
    const [regular, bold] = await Promise.all([
      loadFontB64("/fonts/DejaVuSans.ttf"),
      loadFontB64("/fonts/DejaVuSans-Bold.ttf"),
    ]);
    // Only cache when BOTH fonts load so transient network glitches retry
    if (regular && bold) {
      fontB64 = { regular, bold };
    }
  }
  if (!fontB64) return; // graceful Helvetica fallback
  try {
    doc.addFileToVFS("DejaVuSans.ttf", fontB64.regular);
    doc.addFont("DejaVuSans.ttf", PDF_FONT, "normal");
    doc.addFileToVFS("DejaVuSans-Bold.ttf", fontB64.bold);
    doc.addFont("DejaVuSans-Bold.ttf", PDF_FONT, "bold");
    // No italic TTF vendored — map italic styles to the closest face so the
    // footer/labels stay in the same family instead of silently reverting.
    doc.addFont("DejaVuSans.ttf", PDF_FONT, "italic");
    doc.addFont("DejaVuSans-Bold.ttf", PDF_FONT, "bolditalic");
  } catch {
    /* font registration is best-effort */
  }
}

export type PdfTableColumn = { header: string; width?: number; align?: "left" | "right" | "center" };

const BRAND: [number, number, number] = [16, 185, 129]; // emerald
const INK: [number, number, number] = [30, 41, 59]; // slate-800
const MUTED: [number, number, number] = [100, 116, 139]; // slate-500

export function downloadPdf(doc: jsPDF, filename: string) {
  doc.save(filename);
}

// ── v3.9.8: Branding helpers ──────────────────────────────────────────────
// Every generated PDF gets the org logo, branch/office address and a
// "Powered by GlobizHR" footer. The footer is hidden on paid plans
// (callers pass poweredBy=false) and when the company turns it off in
// Settings → Branding.

const logoCache = new Map<string, string | null>();

/** Fetch a logo URL and normalise it to a PNG data URL jsPDF can embed.
 * Private/unreachable URLs resolve to null so PDFs never break. */
export async function loadLogoDataUrl(url?: string | null): Promise<string | null> {
  if (!url) return null;
  // v3.29.0 — relative /uploads paths must hit the BACKEND origin in prod
  const resolved = resolveAssetUrl(url);
  if (logoCache.has(resolved)) return logoCache.get(resolved) ?? null;
  try {
    const res = await fetch(resolved, { mode: "cors" });
    if (!res.ok) throw new Error(`logo fetch ${res.status}`);
    const blob = await res.blob();
    const dataUrl = await new Promise<string | null>((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          // Normalise to PNG (handles SVG/JPEG/WEBP uniformly, max 256px)
          const max = 256;
          const scale = Math.min(1, max / Math.max(img.width, img.height));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          const ctx = canvas.getContext("2d");
          if (!ctx) return resolve(null);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          URL.revokeObjectURL(img.src);
          resolve(canvas.toDataURL("image/png"));
        } catch {
          URL.revokeObjectURL(img.src);
          resolve(null);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(img.src);
        resolve(null);
      };
      img.src = URL.createObjectURL(blob);
    });
    logoCache.set(resolved, dataUrl);
    return dataUrl;
  } catch {
    logoCache.set(resolved, null);
    return null;
  }
}

/** Stamp "Powered by GlobizHR" on the bottom of every page (skip on paid plans). */
function stampPoweredBy(doc: jsPDF, poweredBy?: boolean) {
  if (poweredBy === false) return;
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    doc.setFont(PDF_FONT,"italic");
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text("Powered by GlobizHR", w / 2, h - 5, { align: "center" });
  }
}

/** Single or multi-line text block helper */
function textLines(doc: jsPDF, text: string, maxChars: number): string[] {
  const words = String(text ?? "").split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > maxChars) {
      if (line) lines.push(line.trim());
      line = w;
    } else {
      line = (line + " " + w).trim();
    }
  }
  if (line) lines.push(line.trim());
  return lines.length ? lines : [""];
}

/** Fit a string to a maximum width (measured, not char-counted) with an
 * ellipsis — prevents text overflowing column/cell boundaries in PDFs. */
function fitText(doc: jsPDF, text: string | number | undefined | null, maxW: number): string {
  const s = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  if (doc.getTextWidth(s) <= maxW) return s;
  let out = s;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxW) out = out.slice(0, -1);
  return `${out.trimEnd()}…`;
}

/** Draw an image preserving aspect ratio inside (x, y, maxW, maxH). */
function drawAspectImage(
  doc: jsPDF,
  dataUrl: string,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
  align: "left" | "center" = "center",
) {
  const props = doc.getImageProperties(dataUrl);
  const ratio = props.width && props.height ? props.width / props.height : 1;
  let w = maxW;
  let h = w / ratio;
  if (h > maxH) {
    h = maxH;
    w = h * ratio;
  }
  const dx = align === "center" ? x + (maxW - w) / 2 : x;
  const dy = y + (maxH - h) / 2;
  doc.addImage(dataUrl, "PNG", dx, dy, w, h, undefined, "FAST");
}

/** Generic branded document header (aspect-safe logo + collision-free text). */
function docHeader(
  doc: jsPDF,
  opts: {
    title: string;
    orgName?: string;
    subtitle?: string;
    logoDataUrl?: string | null;
    bgColor?: [number, number, number];
    textColor?: [number, number, number];
    accentBarColor?: [number, number, number];
  },
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const bg = opts.bgColor ?? BRAND;
  const fg = opts.textColor ?? [255, 255, 255];
  doc.setFillColor(...bg);
  doc.rect(0, 0, pageWidth, 26, "F");
  if (opts.accentBarColor) {
    doc.setFillColor(...opts.accentBarColor);
    doc.rect(0, 25, pageWidth, 1.2, "F");
  }
  let textX = 14;
  if (opts.logoDataUrl) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(10, 4, 20, 18, 2, 2, "F");
      drawAspectImage(doc, opts.logoDataUrl, 11, 5, 18, 16, "center");
      textX = 34;
    } catch {
      textX = 14;
    }
  }
  const rightReserved = opts.subtitle ? 68 : 18;
  const leftMaxW = Math.max(40, pageWidth - textX - rightReserved);
  doc.setTextColor(...fg);
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(13.5);
  doc.text(fitText(doc, opts.title, leftMaxW), textX, 11.5);
  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(8.5);
  if (opts.orgName) {
    doc.text(fitText(doc, opts.orgName, leftMaxW), textX, 18.5);
  }
  if (opts.subtitle) {
    doc.setFont(PDF_FONT, "bold");
    doc.setFontSize(9.5);
    doc.text(fitText(doc, opts.subtitle, 60), pageWidth - 14, 11.5, { align: "right" });
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(7.5);
    doc.text(
      `Issued: ${new Date().toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}`,
      pageWidth - 14,
      18.5,
      { align: "right" },
    );
  }
  doc.setTextColor(...INK);
  return 32;
}

/** Key/value info grid with wrapped values (never clips or overlaps). */
function infoGrid(
  doc: jsPDF,
  y: number,
  items: Array<[string, string]>,
  opts?: { cols?: number; rowGap?: number; fontSize?: number; labelColor?: [number, number, number] },
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const cols = opts?.cols ?? 2;
  const colWidth = (pageWidth - 28) / cols;
  const fontSize = opts?.fontSize ?? 8.5;
  const labelColor = opts?.labelColor ?? MUTED;
  let cursor = y;
  for (let rowStart = 0; rowStart < items.length; rowStart += cols) {
    const slice = items.slice(rowStart, rowStart + cols);
    let maxRowH = opts?.rowGap ?? 10;
    slice.forEach(([label, value], colIdx) => {
      const x = 14 + colIdx * colWidth;
      doc.setFont(PDF_FONT, "bold");
      doc.setFontSize(6.8);
      doc.setTextColor(...labelColor);
      doc.text(fitText(doc, label.toUpperCase(), colWidth - 5), x, cursor);
      doc.setFont(PDF_FONT, "normal");
      doc.setFontSize(fontSize);
      doc.setTextColor(...INK);
      const wrapped = doc.splitTextToSize(String(value ?? "—"), colWidth - 5) as string[];
      const lines = wrapped.slice(0, 2);
      lines.forEach((ln: string, li: number) => {
        doc.text(ln, x, cursor + 4.2 + li * 3.6);
      });
      maxRowH = Math.max(maxRowH, 6.2 + lines.length * 3.6);
    });
    cursor += maxRowH;
  }
  return cursor + 1.5;
}

/** Table with fitted headers, zebra rows, bold footerRow and safe pagination */
function table(
  doc: jsPDF,
  y: number,
  cols: PdfTableColumn[],
  rows: (string | number)[][],
  opts?: { currency?: string; moneyCols?: number[]; footerRow?: (string | number)[] },
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const usable = pageWidth - margin * 2;
  const weights = cols.map((c) => c.width ?? 1);
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const widths = weights.map((w) => (w / weightSum) * usable);
  const rowHeight = 7;

  const drawHeader = (cy: number): number => {
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, cy, usable, rowHeight + 1, "F");
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, cy + rowHeight + 1, margin + usable, cy + rowHeight + 1);
    doc.setFont(PDF_FONT, "bold");
    doc.setFontSize(7.8);
    doc.setTextColor(...INK);
    let x = margin;
    cols.forEach((c, i) => {
      const align = c.align || "left";
      const headerTxt = fitText(doc, c.header, Math.max(8, widths[i] - 4));
      if (align === "right") doc.text(headerTxt, x + widths[i] - 2, cy + 5.2, { align: "right" });
      else if (align === "center") doc.text(headerTxt, x + widths[i] / 2, cy + 5.2, { align: "center" });
      else doc.text(headerTxt, x + 2, cy + 5.2);
      x += widths[i];
    });
    return cy + rowHeight + 1;
  };

  let cursor = drawHeader(y);
  doc.setFont(PDF_FONT, "normal");

  const renderRow = (r: (string | number)[], style?: "bold", fill?: [number, number, number]) => {
    if (cursor + rowHeight > pageHeight - 18) {
      doc.addPage();
      cursor = drawHeader(14);
    }
    if (fill) {
      doc.setFillColor(...fill);
      doc.rect(margin, cursor, usable, rowHeight, "F");
    }
    doc.setFont(PDF_FONT, style === "bold" ? "bold" : "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(...INK);
    let x = margin;
    cols.forEach((c, i) => {
      const raw = r[i];
      const isMoney = opts?.moneyCols?.includes(i);
      const value = isMoney
        ? formatMoney(raw, opts?.currency || DEFAULT_CURRENCY, { decimals: 2 })
        : String(raw ?? "");
      const fitted = fitText(doc, value, Math.max(8, widths[i] - 4));
      const align = c.align || "left";
      if (align === "right") doc.text(fitted, x + widths[i] - 2, cursor + 4.9, { align: "right" });
      else if (align === "center") doc.text(fitted, x + widths[i] / 2, cursor + 4.9, { align: "center" });
      else doc.text(fitted, x + 2, cursor + 4.9);
      x += widths[i];
    });
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, cursor + rowHeight, margin + usable, cursor + rowHeight);
    cursor += rowHeight;
    doc.setFont(PDF_FONT, "normal");
  };

  rows.forEach((r, idx) => {
    renderRow(r, undefined, idx % 2 === 1 ? [248, 250, 252] : undefined);
  });

  if (opts?.footerRow) {
    cursor += 1.5;
    renderRow(opts.footerRow, "bold", [236, 253, 245]);
  }

  return cursor;
}

// ==========================================
// PAYSLIP PDF
// ==========================================

export interface PayslipSignature {
  name?: string | null;
  designation?: string | null;
  /** Pre-loaded PNG data URL (use loadLogoDataUrl) */
  imageDataUrl?: string | null;
}

export interface PayslipPdfData {
  month: number;
  year: number;
  employeeName: string;
  employeeCode?: string;
  designation?: string;
  department?: string;
  branchName?: string;
  joiningDate?: string | Date;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  uanNumber?: string;
  esicIpNumber?: string;
  panNumber?: string;
  totalWorkingDays?: number;
  presentDays?: number;
  paidDays?: number;
  lopDays?: number;
  currency?: string;
  /** One of the 10 built-in templates or a custom template id */
  templateId?: PayslipTemplateId | string | null;
  /** Optional custom/cloned templates list from CompanySettings.payslipCustomTemplates */
  customTemplates?: PayslipTemplateMeta[] | null;
  /** Direct template metadata override (used by live preview in Template Studio) */
  templateConfig?: PayslipTemplateMeta | null;
  /** HQ | BRANCH | BOTH — controls which address(es) print below header */
  addressMode?: PayslipAddressMode | string | null;
  /** Show company logo in the header (defaults to template showLogo ?? true) */
  showLogo?: boolean;
  /** Explicit bank details visibility override (falls back to template default) */
  showBankDetails?: boolean;
  /** Show employer statutory EPF/ESIC box */
  showEmployerContribs?: boolean;
  /** Show authorized signature block(s) */
  showSignature?: boolean;
  /** Drag-and-drop section ordering */
  sectionOrder?: PayslipSectionKey[];
  primarySignature?: PayslipSignature;
  secondarySignature?: PayslipSignature;
  paymentMode?: string;
  paymentRef?: string;
  company: {
    name?: string;
    address?: string;
    hqAddress?: string;
    branchAddress?: string;
    gstin?: string;
    logo?: string;
    /** Pre-loaded PNG data URL (use loadLogoDataUrl) — v3.9.8 branding */
    logoDataUrl?: string | null;
    /** false hides the "Powered by GlobizHR" footer (paid plans / opt-out) */
    poweredBy?: boolean;
  };
  earnings: Array<{ label: string; amount: number }>;
  deductions: Array<{ label: string; amount: number }>;
  /** Employer statutory contributions shown for transparency (NOT deducted from salary) */
  employerContribs?: {
    epfEr?: number;
    eps?: number;
    edli?: number;
    esicEr?: number;
  };
  grossEarnings: number;
  totalDeductions: number;
  netSalary: number;
  payslipNumber?: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export async function generatePayslipPdf(d: PayslipPdfData): Promise<jsPDF> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  await ensurePdfFonts(doc);
  const tpl =
    d.templateConfig ?? resolvePayslipTemplate(d.templateId, d.customTemplates);
  const currency = d.currency || DEFAULT_CURRENCY;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = tpl.layout === "compact" ? 11 : 14;
  const contentW = pageWidth - margin * 2;
  const monthName = MONTHS[(d.month - 1 + 12) % 12];
  const showLogo =
    d.showLogo !== undefined
      ? d.showLogo
      : tpl.showLogo !== undefined
        ? tpl.showLogo
        : true;
  const showBank =
    d.showBankDetails !== undefined ? d.showBankDetails : tpl.defaultShowBank;
  const showEmployer =
    d.showEmployerContribs !== undefined
      ? d.showEmployerContribs
      : tpl.showEmployerContribs !== undefined
        ? tpl.showEmployerContribs
        : true;
  const showSigFlag =
    d.showSignature !== undefined
      ? d.showSignature
      : tpl.showSignature !== undefined
        ? tpl.showSignature
        : true;
  const addressMode = String(d.addressMode || tpl.addressMode || "BRANCH").toUpperCase();
  const rawOrder =
    Array.isArray(d.sectionOrder) && d.sectionOrder.length
      ? d.sectionOrder
      : Array.isArray(tpl.sectionOrder) && tpl.sectionOrder.length
        ? tpl.sectionOrder
        : DEFAULT_SECTION_ORDER;
  // Deduplicate while preserving drag-and-drop sequence
  const order = Array.from(new Set(rawOrder)) as PayslipSectionKey[];

  const hasEmployerBox = Boolean(
    showEmployer &&
      d.employerContribs &&
      (d.employerContribs.epfEr || d.employerContribs.esicEr),
  );
  const hasSigBlock = Boolean(
    showSigFlag &&
      (d.primarySignature?.name ||
        d.primarySignature?.imageDataUrl ||
        d.secondarySignature?.name ||
        d.secondarySignature?.imageDataUrl),
  );

  // Optional outer certificate border for formal/bordered templates
  if (tpl.layout === "bordered") {
    doc.setDrawColor(...tpl.accent);
    doc.setLineWidth(0.6);
    doc.rect(7, 7, pageWidth - 14, pageHeight - 14);
    doc.setLineWidth(0.2);
    doc.rect(8.5, 8.5, pageWidth - 17, pageHeight - 17);
  }

  let y = 12;
  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 14) {
      doc.addPage();
      y = 14;
    }
  };

  // ---- Render sections dynamically in drag-and-drop order ----------------
  for (const section of order) {
    if (section === "header") {
      if (y <= 14 && doc.getNumberOfPages() === 1) {
        docHeader(doc, {
          title: "Salary Slip",
          orgName: d.company?.name || "",
          logoDataUrl: showLogo ? (d.company?.logoDataUrl ?? null) : null,
          subtitle: `${monthName} ${d.year}`,
          bgColor: tpl.headerBg,
          textColor: tpl.headerText,
          accentBarColor: tpl.layout === "minimal" ? tpl.accent : undefined,
        });
        y = 31;
      } else {
        ensureSpace(24);
        doc.setFillColor(...tpl.headerBg);
        doc.roundedRect(margin, y, contentW, 20, 2, 2, "F");
        let tx = margin + 4;
        if (showLogo && d.company?.logoDataUrl) {
          try {
            doc.setFillColor(255, 255, 255);
            doc.roundedRect(margin + 2.5, y + 2, 16, 16, 1.5, 1.5, "F");
            drawAspectImage(doc, d.company.logoDataUrl, margin + 3.2, y + 2.7, 14.6, 14.6, "center");
            tx = margin + 22;
          } catch { /* skip */ }
        }
        doc.setTextColor(...tpl.headerText);
        doc.setFont(PDF_FONT, "bold");
        doc.setFontSize(12);
        doc.text("Salary Slip", tx, y + 9);
        doc.setFont(PDF_FONT, "normal");
        doc.setFontSize(8);
        if (d.company?.name) doc.text(fitText(doc, d.company.name, contentW - 70), tx, y + 14.5);
        doc.setFont(PDF_FONT, "bold");
        doc.setFontSize(9);
        doc.text(`${monthName} ${d.year}`, pageWidth - margin - 4, y + 10.5, { align: "right" });
        doc.setTextColor(...INK);
        y += 24;
      }
      continue;
    }

    if (section === "address") {
      ensureSpace(16);
      doc.setFont(PDF_FONT, "normal");
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);

      const hqAddr = (d.company?.hqAddress || d.company?.address || "").trim();
      const brAddr = (d.company?.branchAddress || "").trim();
      const addrLines: string[] = [];
      if (addressMode === "BOTH") {
        if (hqAddr) addrLines.push(`Head Office: ${hqAddr}`);
        if (brAddr && brAddr !== hqAddr) addrLines.push(`Branch Office: ${brAddr}`);
      } else if (addressMode === "HQ") {
        if (hqAddr) addrLines.push(`Head Office: ${hqAddr}`);
      } else {
        if (brAddr) addrLines.push(`Branch Office: ${brAddr}`);
        else if (hqAddr) addrLines.push(hqAddr);
      }
      if (d.company?.gstin) addrLines.push(`GSTIN: ${d.company.gstin}`);

      const addrMaxW = d.payslipNumber ? contentW - 58 : contentW;
      let addrBottom = y;
      addrLines.slice(0, 3).forEach((ln) => {
        const wrapped = doc.splitTextToSize(ln, addrMaxW) as string[];
        wrapped.slice(0, 2).forEach((wln) => {
          doc.text(wln, margin, addrBottom);
          addrBottom += 3.4;
        });
      });
      if (d.payslipNumber) {
        doc.setFont(PDF_FONT, "bold");
        doc.setTextColor(...INK);
        doc.text(fitText(doc, `Payslip No: ${d.payslipNumber}`, 55), pageWidth - margin, y, { align: "right" });
        if (d.paymentMode) {
          doc.setFont(PDF_FONT, "normal");
          doc.setTextColor(...MUTED);
          doc.text(
            fitText(doc, `Paid via: ${d.paymentMode}${d.paymentRef ? ` (${d.paymentRef})` : ""}`, 55),
            pageWidth - margin,
            y + 3.6,
            { align: "right" },
          );
        }
      }
      y = Math.max(addrBottom, y + 6) + 1;
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.line(margin, y, pageWidth - margin, y);
      y += 4.5;
      continue;
    }

    if (section === "employee") {
      ensureSpace(48);
      const infoItems: Array<[string, string]> = [
        ["Employee Name", d.employeeName],
        ["Employee Code", d.employeeCode || "—"],
        ["Designation", d.designation || "—"],
        ["Department", d.department || "—"],
        ["Branch / Location", d.branchName || "—"],
        [
          "Date of Joining",
          d.joiningDate
            ? new Date(d.joiningDate).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })
            : "—",
        ],
        ["UAN (EPFO)", d.uanNumber || "—"],
        ["ESIC IP / PAN", [d.esicIpNumber, d.panNumber].filter(Boolean).join(" / ") || "—"],
        [
          "Paid / Working Days",
          `${d.paidDays ?? d.presentDays ?? "—"} / ${d.totalWorkingDays ?? "—"}${d.lopDays ? ` (LOP: ${d.lopDays})` : ""}`,
        ],
      ];
      if (showBank) {
        infoItems.push([
          "Bank & Account",
          d.bankName
            ? `${d.bankName}${d.accountNumber ? ` · ••${String(d.accountNumber).slice(-4)}` : ""}${d.ifscCode ? ` (${d.ifscCode})` : ""}`
            : "—",
        ]);
      }
      y = infoGrid(doc, y, infoItems, {
        cols: 2,
        rowGap: tpl.layout === "compact" ? 7.6 : 9.0,
        fontSize: tpl.layout === "compact" ? 7.8 : 8.4,
        labelColor: tpl.accent,
      });
      y += 2;
      continue;
    }

    if (section === "earnings_deductions") {
      const colWidth = contentW / 2;
      const leftRows = d.earnings.map((e) => [e.label, e.amount]);
      const rightRows = d.deductions.map((e) => [e.label, e.amount]);
      const maxRows = Math.max(leftRows.length, rightRows.length, 1);
      const rowH = tpl.layout === "compact" ? 5.2 : 6.4;

      const drawSideHeader = (x: number, title: string, hy: number) => {
        doc.setFillColor(...tpl.tableHeaderBg);
        doc.rect(x, hy, colWidth, 7, "F");
        if (tpl.layout === "ledger" || tpl.layout === "bordered") {
          doc.setDrawColor(...tpl.accent);
          doc.setLineWidth(0.25);
          doc.rect(x, hy, colWidth, 7, "S");
        }
        doc.setTextColor(...tpl.tableHeaderText);
        doc.setFont(PDF_FONT, "bold");
        doc.setFontSize(8.5);
        doc.text(title, x + 2.5, hy + 4.8);
        doc.text(`Amount (${currency})`, x + colWidth - 2.5, hy + 4.8, { align: "right" });
        doc.setTextColor(...INK);
      };

      ensureSpace(36);
      const tableStartY = y;
      drawSideHeader(margin, "Earnings", y);
      drawSideHeader(margin + colWidth, "Deductions", y);
      let ry = y + 7;
      for (let i = 0; i < maxRows; i++) {
        if (ry + rowH > pageHeight - 40) {
          doc.addPage();
          ry = margin;
          drawSideHeader(margin, "Earnings (contd.)", ry);
          drawSideHeader(margin + colWidth, "Deductions (contd.)", ry);
          ry += 7;
        }
        if (i % 2 === 1 && tpl.layout !== "minimal") {
          doc.setFillColor(248, 250, 252);
          doc.rect(margin, ry, colWidth, rowH, "F");
          doc.rect(margin + colWidth, ry, colWidth, rowH, "F");
        }
        const textBase = ry + rowH * 0.68;
        doc.setFontSize(tpl.layout === "compact" ? 7.6 : 8.2);
        doc.setFont(PDF_FONT, "normal");
        doc.setTextColor(...INK);
        const le = leftRows[i];
        if (le) {
          const amtStr = formatMoney(le[1], currency, { decimals: 2 });
          const amtW = doc.getTextWidth(amtStr) + 4;
          doc.text(fitText(doc, String(le[0]), colWidth - amtW - 4), margin + 2.5, textBase);
          doc.text(amtStr, margin + colWidth - 2.5, textBase, { align: "right" });
        }
        const re = rightRows[i];
        if (re) {
          const amtStr = formatMoney(re[1], currency, { decimals: 2 });
          const amtW = doc.getTextWidth(amtStr) + 4;
          doc.text(fitText(doc, String(re[0]), colWidth - amtW - 4), margin + colWidth + 2.5, textBase);
          doc.text(amtStr, margin + colWidth * 2 - 2.5, textBase, { align: "right" });
        }
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.2);
        doc.line(margin, ry + rowH, margin + contentW, ry + rowH);
        doc.line(margin + colWidth, ry, margin + colWidth, ry + rowH);
        ry += rowH;
      }
      if ((tpl.layout === "ledger" || tpl.layout === "bordered") && ry > tableStartY + 7) {
        doc.setDrawColor(203, 213, 225);
        doc.rect(margin, tableStartY + 7, colWidth, ry - (tableStartY + 7), "S");
        doc.rect(margin + colWidth, tableStartY + 7, colWidth, ry - (tableStartY + 7), "S");
      }

      const totalY = ry + 2.5;
      const boxH = 8;
      doc.setFillColor(236, 253, 245);
      doc.rect(margin, totalY, colWidth, boxH, "F");
      doc.setFont(PDF_FONT, "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...INK);
      doc.text("Gross Earnings", margin + 2.5, totalY + 5.4);
      doc.text(formatMoney(d.grossEarnings, currency, { decimals: 2 }), margin + colWidth - 2.5, totalY + 5.4, { align: "right" });

      doc.setFillColor(254, 242, 242);
      doc.rect(margin + colWidth, totalY, colWidth, boxH, "F");
      doc.text("Total Deductions", margin + colWidth + 2.5, totalY + 5.4);
      doc.text(formatMoney(d.totalDeductions, currency, { decimals: 2 }), margin + colWidth * 2 - 2.5, totalY + 5.4, { align: "right" });

      const netY = totalY + boxH + 4;
      doc.setFillColor(...tpl.netBg);
      doc.roundedRect(margin, netY, contentW, 11.5, 2, 2, "F");
      doc.setTextColor(...tpl.netText);
      doc.setFontSize(10.5);
      doc.text("NET SALARY PAYABLE", margin + 4, netY + 7.5);
      doc.setFontSize(11.5);
      doc.text(formatMoney(d.netSalary, currency, { decimals: 2 }), pageWidth - margin - 4, netY + 7.5, { align: "right" });
      y = netY + 16;
      continue;
    }

    if (section === "employer_contribs") {
      const ec = d.employerContribs;
      if (!hasEmployerBox || !ec) continue;
      ensureSpace(15);
      const parts: string[] = [];
      if (ec.epfEr) {
        parts.push(`EPF Employer ${formatMoney(ec.epfEr, currency, { decimals: 0 })}`);
        if (ec.eps) {
          parts.push(
            `EPS 8.33% ${formatMoney(ec.eps, currency, { decimals: 0 })} + EPF ${formatMoney(Math.max(0, ec.epfEr - ec.eps), currency, { decimals: 0 })}`,
          );
        }
      }
      if (ec.edli) parts.push(`EDLI ${formatMoney(ec.edli, currency, { decimals: 0 })}`);
      if (ec.esicEr) parts.push(`ESIC Employer ${formatMoney(ec.esicEr, currency, { decimals: 0 })}`);
      doc.setFillColor(248, 250, 252);
      doc.roundedRect(margin, y, contentW, 10.5, 1.5, 1.5, "F");
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(margin, y, contentW, 10.5, 1.5, 1.5, "S");
      doc.setFont(PDF_FONT, "bold");
      doc.setFontSize(7);
      doc.setTextColor(...MUTED);
      doc.text(
        "EMPLOYER CONTRIBUTIONS (paid by company — NOT deducted from employee salary)",
        margin + 3,
        y + 4,
      );
      doc.setFont(PDF_FONT, "normal");
      doc.setTextColor(...INK);
      doc.text(fitText(doc, parts.join("  ·  "), contentW - 6), margin + 3, y + 8);
      y += 14.5;
      continue;
    }

    if (section === "signature") {
      if (!hasSigBlock) continue;
      ensureSpace(26);
      const sigTop = y + 2;
      const drawSigSlot = (sig: PayslipSignature | undefined, slotX: number, slotW: number, fallbackLabel: string) => {
        if (!sig?.name && !sig?.imageDataUrl && !sig?.designation) return;
        if (sig.imageDataUrl) {
          try {
            drawAspectImage(doc, sig.imageDataUrl, slotX + 4, sigTop, slotW - 8, 11, "center");
          } catch { /* skip invalid image */ }
        }
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.25);
        doc.line(slotX + 6, sigTop + 12.5, slotX + slotW - 6, sigTop + 12.5);
        doc.setFont(PDF_FONT, "bold");
        doc.setFontSize(7.8);
        doc.setTextColor(...INK);
        doc.text(fitText(doc, sig.name || fallbackLabel, slotW - 4), slotX + slotW / 2, sigTop + 16.2, { align: "center" });
        doc.setFont(PDF_FONT, "normal");
        doc.setFontSize(7);
        doc.setTextColor(...MUTED);
        doc.text(fitText(doc, sig.designation || "Authorized Signatory", slotW - 4), slotX + slotW / 2, sigTop + 19.6, { align: "center" });
      };
      const slotW = 64;
      if (d.secondarySignature?.name || d.secondarySignature?.imageDataUrl) {
        drawSigSlot(d.secondarySignature, margin, slotW, "Prepared / Reviewed By");
      }
      if (d.primarySignature?.name || d.primarySignature?.imageDataUrl) {
        drawSigSlot(d.primarySignature, pageWidth - margin - slotW, slotW, "Authorized Signatory");
      }
      y = sigTop + 24;
      continue;
    }

    if (section === "footer") {
      ensureSpace(11);
      doc.setTextColor(...MUTED);
      doc.setFont(PDF_FONT, "normal");
      doc.setFontSize(7.2);
      const footNote = hasSigBlock
        ? `Computer-generated payslip for ${monthName} ${d.year}${d.payslipNumber ? ` (${d.payslipNumber})` : ""} issued by ${d.company?.name || "the company"}.`
        : `This is a computer-generated payslip for ${monthName} ${d.year}${d.payslipNumber ? ` (${d.payslipNumber})` : ""} issued by ${d.company?.name || "the company"} and does not require a physical signature.`;
      const footLines = doc.splitTextToSize(footNote, contentW) as string[];
      footLines.forEach((line, i) => {
        doc.text(line, margin, y + i * 3.3);
      });
      y += footLines.length * 3.3 + 2;
      continue;
    }
  }

  // Branded Powered by GlobizHR footer (auto-hidden on paid plans)
  stampPoweredBy(doc, d.company?.poweredBy !== false);

  return doc;
}

// ==========================================
// TAX INVOICE PDF
// ==========================================

export interface InvoicePdfData {
  invoiceNumber: string;
  status?: string;
  createdAt?: string | Date;
  dueDate?: string | Date;
  currency?: string;
  amountDue: any;
  amountPaid?: any;
  taxableAmount?: any;
  taxRate?: any;
  taxAmount?: any;
  cgstAmount?: any;
  sgstAmount?: any;
  igstAmount?: any;
  kind?: string;
  userCount?: number;
  perUserPrice?: any;
  periodStart?: string | Date;
  periodEnd?: string | Date;
  notes?: string | null;
  sellerName?: string | null;
  sellerAddress?: string | null;
  sellerGstin?: string | null;
  sellerEmail?: string | null;
  sellerStateCode?: string | null;
  sacCode?: string | null;
  /** Pre-loaded logo PNG data URL (v3.9.8 branding) */
  logoDataUrl?: string | null;
  /** false hides the "Powered by GlobizHR" footer */
  poweredBy?: boolean;
  buyer: { name?: string; email?: string; address?: string; gstin?: string; city?: string; state?: string };
  payments?: Array<{ gateway?: string; amount?: any; createdAt?: string | Date; status?: string }>;
}

export async function generateInvoicePdf(inv: InvoicePdfData): Promise<jsPDF> {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  await ensurePdfFonts(doc);
  const currency = inv.currency || DEFAULT_CURRENCY;
  const fmt = (n: any) => formatMoney(n, currency, { decimals: 2 });
  let y = docHeader(doc, {
    title: "TAX INVOICE",
    orgName: inv.sellerName || "GlobizHR",
    subtitle: inv.invoiceNumber,
    logoDataUrl: inv.logoDataUrl ?? null,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const colWidth = (pageWidth - 28) / 2;

  // Seller / Buyer blocks
  doc.setFont(PDF_FONT,"bold");
  doc.setFontSize(9);
  doc.setTextColor(...MUTED);
  doc.text("FROM (SUPPLIER)", 14, y);
  doc.text("BILLED TO", 14 + colWidth, y);
  y += 5;
  doc.setFontSize(9.5);
  doc.setTextColor(...INK);
  const sellerLines = textLines(doc, inv.sellerName || "GlobizHR", 45);
  sellerLines.forEach((l, i) => doc.text(l, 14, y + i * 4.6));
  const buyerLines = textLines(doc, inv.buyer?.name || "—", 45);
  buyerLines.forEach((l, i) => doc.text(l, 14 + colWidth, y + i * 4.6));
  y += Math.max(sellerLines.length, buyerLines.length) * 4.6 + 2;
  doc.setFont(PDF_FONT,"normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  const sellerAddrLines = textLines(doc, inv.sellerAddress || "", 50);
  const buyerAddrLines = textLines(doc, [inv.buyer?.address, inv.buyer?.city, inv.buyer?.state].filter(Boolean).join(", "), 50);
  sellerAddrLines.forEach((l, i) => doc.text(l, 14, y + i * 4));
  buyerAddrLines.forEach((l, i) => doc.text(l, 14 + colWidth, y + i * 4));
  let sellerBlockH = sellerAddrLines.length;
  let buyerBlockH = buyerAddrLines.length;
  if (inv.sellerGstin) {
    doc.text(`GSTIN: ${inv.sellerGstin}`, 14, y + sellerBlockH * 4);
    sellerBlockH += 1;
  }
  if (inv.buyer?.gstin) {
    doc.text(`GSTIN: ${inv.buyer.gstin}`, 14 + colWidth, y + buyerBlockH * 4);
    buyerBlockH += 1;
  }
  y += Math.max(sellerBlockH, buyerBlockH) * 4 + 4;

  // Meta row
  y = infoGrid(doc, y, [
    ["Invoice Date", inv.createdAt ? new Date(inv.createdAt).toLocaleDateString("en-IN") : "—"],
    ["Due Date", inv.dueDate ? new Date(inv.dueDate).toLocaleDateString("en-IN") : "—"],
    ["Status", inv.status || "—"],
    ["Currency", currency],
  ]);

  // Line items
  const itemDesc =
    inv.kind === "SEATS"
      ? `Additional seats — ${inv.userCount ?? 1} user(s)${inv.perUserPrice ? ` at ${fmt(inv.perUserPrice)}/user/month` : ""}`
      : `GlobizHR HRMS subscription — ${inv.userCount ?? 1} user(s)${inv.perUserPrice ? ` at ${fmt(inv.perUserPrice)}/user/month` : ""}`;
  const periodText =
    inv.periodStart && inv.periodEnd
      ? `Period: ${new Date(inv.periodStart).toLocaleDateString("en-IN")} — ${new Date(inv.periodEnd).toLocaleDateString("en-IN")}`
      : "";

  y = table(
    doc,
    y,
    [
      { header: "Description", width: 4 },
      { header: "SAC", width: 0.8, align: "center" },
      { header: "Amount", width: 1.6, align: "right" },
    ],
    [[itemDesc + (periodText ? `. ${periodText}` : ""), inv.sacCode || "997331", Number(inv.taxableAmount ?? inv.amountDue ?? 0)]],
    { currency },
  );

  // Tax breakup
  const hasTax = inv.taxAmount != null;
  const taxRows: (string | number)[][] = [];
  if (hasTax) {
    const isIgst = Number(inv.igstAmount || 0) > 0;
    if (isIgst) taxRows.push(["IGST", "", Number(inv.igstAmount)]);
    else {
      taxRows.push(["CGST", "", Number(inv.cgstAmount ?? Number(inv.taxAmount || 0) / 2)]);
      taxRows.push(["SGST", "", Number(inv.sgstAmount ?? Number(inv.taxAmount || 0) / 2)]);
    }
  }
  const summaryRows: (string | number)[][] = [
    ...(hasTax ? taxRows : []),
    ["Total Tax", "", Number(inv.taxAmount ?? 0)],
    ["Total Payable", "", Number(inv.amountDue ?? 0)],
    ["Amount Paid", "", Number(inv.amountPaid ?? 0)],
    ["Balance Due", "", Math.max(0, Number(inv.amountDue ?? 0) - Number(inv.amountPaid ?? 0))],
  ];
  y = table(doc, y + 2, [{ header: "Summary", width: 4 }, { header: "", width: 0.8 }, { header: "Amount", width: 1.6, align: "right" }], summaryRows, {
    currency,
  });

  // Payments ledger
  if (inv.payments?.length) {
    y = table(
      doc,
      y + 4,
      [
        { header: "Payment", width: 3 },
        { header: "Date", width: 1.4, align: "center" },
        { header: "Status", width: 1.2, align: "center" },
        { header: "Amount", width: 1.6, align: "right" },
      ],
      inv.payments.map((p: any) => [
        `${p.gateway || "Payment"} — ${(p.gatewayPaymentId || p.id || "").slice(0, 12)}`,
        p.createdAt ? new Date(p.createdAt).toLocaleDateString("en-IN") : "—",
        p.status || "—",
        Number(p.amount ?? 0),
      ]),
      { currency },
    );
  }

  // Footer
  doc.setTextColor(...MUTED);
  doc.setFontSize(8);
  doc.text(
    `Computer-generated tax invoice issued by ${inv.sellerName || "GlobizHR"}. No physical signature required.`,
    pageWidth / 2,
    doc.internal.pageSize.getHeight() - 10,
    { align: "center" },
  );
  // v3.9.8 branding: Powered by GlobizHR (auto-hidden on paid plans)
  stampPoweredBy(doc, inv.poweredBy !== false);
  return doc;
}

// ==========================================
// GENERIC TABLE PDF (payroll sheet, attendance, reports)
// ==========================================

export async function generateTablePdf(opts: {
  title: string;
  orgName?: string;
  subtitle?: string;
  filename: string;
  currency?: string;
  columns: PdfTableColumn[];
  rows: (string | number)[][];
  footerRow?: (string | number)[];
  moneyCols?: number[];
  /** Pre-loaded logo PNG data URL (v3.9.8 branding) */
  logoDataUrl?: string | null;
  /** false hides the "Powered by GlobizHR" footer (paid plans / opt-out) */
  poweredBy?: boolean;
  /** Optional authorized signature stamped on the last page */
  signature?: PayslipSignature;
}): Promise<jsPDF> {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: opts.columns.length > 6 ? "landscape" : "portrait" });
  await ensurePdfFonts(doc);
  const y = docHeader(doc, {
    title: opts.title,
    orgName: opts.orgName,
    subtitle: opts.subtitle,
    logoDataUrl: opts.logoDataUrl ?? null,
  });
  let endY = table(doc, y, opts.columns, opts.rows, {
    currency: opts.currency,
    moneyCols: opts.moneyCols,
    footerRow: opts.footerRow,
  });

  // Optional authorized signature block on the final page
  if (opts.signature && (opts.signature.name || opts.signature.imageDataUrl)) {
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    if (endY + 30 > pageH - 12) {
      doc.addPage();
      endY = 18;
    }
    const sigW = 58;
    const sigX = pageW - 14 - sigW;
    const sigY = endY + 8;
    if (opts.signature.imageDataUrl) {
      try {
        drawAspectImage(doc, opts.signature.imageDataUrl, sigX + 4, sigY, sigW - 8, 11, "center");
      } catch { /* skip invalid image */ }
    }
    doc.setDrawColor(148, 163, 184);
    doc.line(sigX + 4, sigY + 12.5, sigX + sigW - 4, sigY + 12.5);
    doc.setFont(PDF_FONT, "bold");
    doc.setFontSize(8);
    doc.setTextColor(...INK);
    doc.text(fitText(doc, opts.signature.name || "Authorized Signatory", sigW), sigX + sigW / 2, sigY + 16, { align: "center" });
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text(fitText(doc, opts.signature.designation || "Authorized Signatory", sigW), sigX + sigW / 2, sigY + 19.5, { align: "center" });
  }

  // Branded footer on every page: org • generated time • Powered by + page no.
  const pages = doc.getNumberOfPages();
  const generated = new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(7.3);
    doc.setTextColor(148, 163, 184);
    const brandText = opts.poweredBy === false
      ? `${opts.orgName ?? ""} • Generated ${generated}`
      : `${opts.orgName ?? ""} • Generated ${generated} • Powered by GlobizHR`;
    doc.text(fitText(doc, brandText, w - 54), 14, h - 6);
    doc.text(`Page ${i} of ${pages}`, w - 14, h - 6, { align: "right" });
  }
  return doc;
}
