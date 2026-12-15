"use client";

import { resolveAssetUrl } from "@/lib/api";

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
  if (fontB64 === undefined) {
    const [regular, bold] = await Promise.all([
      loadFontB64("/fonts/DejaVuSans.ttf"),
      loadFontB64("/fonts/DejaVuSans-Bold.ttf"),
    ]);
    fontB64 = regular && bold ? { regular, bold } : null;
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
          resolve(canvas.toDataURL("image/png"));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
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

/** Generic branded document header (logo + title + org + subtitle). */
function docHeader(
  doc: jsPDF,
  opts: {
    title: string;
    orgName?: string;
    subtitle?: string;
    logoDataUrl?: string | null;
  },
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, pageWidth, 26, "F");
  let textX = 14;
  if (opts.logoDataUrl) {
    // White plate + logo, centred in the header band
    try {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(10, 4, 18, 18, 2, 2, "F");
      doc.addImage(opts.logoDataUrl, "PNG", 11, 5, 16, 16, undefined, "FAST");
      textX = 34;
    } catch {
      /* malformed image — fall back to text-only header */
      textX = 14;
    }
  }
  doc.setTextColor(255, 255, 255);
  doc.setFont(PDF_FONT,"bold");
  doc.setFontSize(14);
  doc.text(opts.title, textX, 12);
  doc.setFont(PDF_FONT,"normal");
  doc.setFontSize(9);
  if (opts.orgName) doc.text(fitText(doc, opts.orgName, pageWidth - textX - 60), textX, 19);
  if (opts.subtitle) {
    doc.text(opts.subtitle, pageWidth - 14, 12, { align: "right" });
    doc.text(new Date().toLocaleDateString("en-IN"), pageWidth - 14, 19, { align: "right" });
  }
  doc.setTextColor(...INK);
  return 34;
}

/** Key/value info grid (two columns of label/value pairs) */
function infoGrid(
  doc: jsPDF,
  y: number,
  items: Array<[string, string]>,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const colWidth = (pageWidth - 28) / 2;
  let x = 14;
  let cursor = y;
  items.forEach(([label, value], i) => {
    if (i > 0 && i % 2 === 0) {
      x = 14;
      cursor += 11;
    }
    doc.setFont(PDF_FONT,"bold");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(label.toUpperCase(), x, cursor);
    doc.setFont(PDF_FONT,"normal");
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    // Single measured line with ellipsis — never overflows the column,
    // never silently drops the value (the old 2-line slice did).
    doc.text(fitText(doc, String(value ?? "—"), colWidth - 4), x, cursor + 4.8);
    x += colWidth;
  });
  return cursor + 12;
}

/** Table with header row, zebra rows and automatic pagination */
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
    doc.rect(margin, cy, usable, rowHeight, "F");
    doc.setFont(PDF_FONT,"bold");
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    let x = margin + 2;
    cols.forEach((c, i) => {
      const align = c.align || "left";
      if (align === "right") doc.text(c.header, x + widths[i] - 4, cy + 5, { align: "right" });
      else if (align === "center") doc.text(c.header, x + widths[i] / 2, cy + 5, { align: "center" });
      else doc.text(c.header, x, cy + 5);
      x += widths[i];
    });
    return cy + rowHeight;
  };

  let cursor = drawHeader(y);
  doc.setFont(PDF_FONT,"normal");

  const renderRow = (r: (string | number)[], style?: "bold") => {
    if (cursor > pageHeight - 20) {
      doc.addPage();
      cursor = 14;
      cursor = drawHeader(cursor);
      doc.setFont(PDF_FONT,style === "bold" ? "bold" : "normal");
    }
    if (style === "bold") doc.setFont(PDF_FONT,"bold");
    rows.length && doc.setTextColor(...INK);
    let x = margin + 2;
    cols.forEach((c, i) => {
      const raw = r[i];
      const isMoney = opts?.moneyCols?.includes(i);
      const value = isMoney
        ? formatMoney(raw, opts?.currency || DEFAULT_CURRENCY, { decimals: 2 })
        : String(raw ?? "");
      const align = c.align || "left";
      if (align === "right") doc.text(fitText(doc, value, widths[i] - 6), x + widths[i] - 4, cursor + 5, { align: "right" });
      else if (align === "center") doc.text(fitText(doc, value, widths[i] - 4), x + widths[i] / 2, cursor + 5, { align: "center" });
      else doc.text(fitText(doc, value, widths[i] - 4), x, cursor + 5);
      x += widths[i];
    });
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, cursor + rowHeight, margin + usable, cursor + rowHeight);
    cursor += rowHeight;
    doc.setFont(PDF_FONT,"normal");
  };

  rows.forEach((r, idx) => {
    // zebra fill
    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, cursor, usable, rowHeight, "F");
    }
    renderRow(r);
  });

  if (opts?.footerRow) {
    cursor += 1;
    doc.setFillColor(236, 253, 245);
    doc.rect(margin, cursor, usable, rowHeight, "F");
    renderRow(opts.footerRow.map((v) => v));
  }

  return cursor;
}

// ==========================================
// PAYSLIP PDF
// ==========================================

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
  uanNumber?: string;
  totalWorkingDays?: number;
  presentDays?: number;
  paidDays?: number;
  currency?: string;
  company: {
    name?: string;
    address?: string;
    logo?: string;
    /** Pre-loaded PNG data URL (use loadLogoDataUrl) — v3.9.8 branding */
    logoDataUrl?: string | null;
    /** false hides the "Powered by GlobizHR" footer (paid plans / opt-out) */
    poweredBy?: boolean;
  };
  earnings: Array<{ label: string; amount: number }>;
  deductions: Array<{ label: string; amount: number }>;
  /** v3.11.0 — employer statutory contributions shown for transparency (NOT deducted from salary) */
  employerContribs?: {
    epfEr?: number; // employer 12% total
    eps?: number; // of which EPS 8.33%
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
  const currency = d.currency || DEFAULT_CURRENCY;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const monthName = MONTHS[(d.month - 1 + 12) % 12];

  // ---- 1. Header band ------------------------------------------------------
  docHeader(doc, {
    title: "Payslip",
    orgName: d.company?.name || "",
    logoDataUrl: d.company?.logoDataUrl ?? null,
    subtitle: `${monthName} ${d.year}`,
  });

  let y = 32;
  // Company address + payslip number (fitted single lines, muted)
  doc.setFont(PDF_FONT,"normal");
  doc.setFontSize(8);
  doc.setTextColor(...MUTED);
  doc.text(fitText(doc, d.company?.address || "", pageWidth / 2 - 20), margin, y);
  if (d.payslipNumber) {
    doc.text(`Payslip No: ${fitText(doc, d.payslipNumber, 60)}`, pageWidth - margin, y, { align: "right" });
  }
  y += 4;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // ---- 2. Employee info grid ----------------------------------------------
  y = infoGrid(doc, y, [
    ["Employee", d.employeeName],
    ["Employee Code", d.employeeCode || "—"],
    ["Designation", d.designation || "—"],
    ["Department", d.department || "—"],
    ["Branch / Location", d.branchName || "—"],
    ["Date of Joining", d.joiningDate ? new Date(d.joiningDate).toLocaleDateString("en-IN") : "—"],
    ["UAN", d.uanNumber || "—"],
    ["Bank", d.bankName ? `${d.bankName}${d.accountNumber ? " · ****" + String(d.accountNumber).slice(-4) : ""}` : "—"],
    ["Paid Days", String(d.paidDays ?? d.presentDays ?? "—")],
    ["Working Days", String(d.totalWorkingDays ?? "—")],
  ]);

  // ---- 3. Earnings & Deductions side by side (overflow-safe) ---------------
  const colWidth = (pageWidth - margin * 2) / 2;
  const leftRows = d.earnings.map((e) => [e.label, e.amount]);
  const rightRows = d.deductions.map((e) => [e.label, e.amount]);
  const maxRows = Math.max(leftRows.length, rightRows.length, 1);

  // Reserve room for totals box (8) + net box (12) + gaps (9) + footer (14)
  // so the summary can never be pushed off the page by long component lists.
  const reserved = 43;
  const availForRows = pageHeight - margin - reserved - y - 7;
  // Adaptive row height: shrink rows before spilling to page 2 (min 4.2mm,
  // typical 6.4mm) — a payslip stays one clean page for any normal template.
  const rowH = Math.min(6.4, Math.max(4.2, availForRows / Math.max(maxRows, 1)));

  const drawSideHeader = (x: number, title: string) => {
    doc.setFillColor(...BRAND);
    doc.rect(x, y, colWidth, 7, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont(PDF_FONT,"bold");
    doc.setFontSize(9);
    doc.text(title, x + 2, y + 5);
    doc.setTextColor(...INK);
  };

  drawSideHeader(margin, "Earnings");
  drawSideHeader(margin + colWidth, "Deductions");
  let ry = y + 7;
  for (let i = 0; i < maxRows; i++) {
    // If rows genuinely exceed one page (extreme templates), continue on a
    // fresh page — but keep headers repeated so the sheet stays readable.
    if (ry > pageHeight - reserved) {
      doc.addPage();
      ry = margin;
      drawSideHeader(margin, "Earnings (contd.)");
      drawSideHeader(margin + colWidth, "Deductions (contd.)");
      ry += 7;
    }
    if (i % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(margin, ry, colWidth, rowH, "F");
      doc.rect(margin + colWidth, ry, colWidth, rowH, "F");
    }
    doc.setFontSize(8.5);
    doc.setFont(PDF_FONT,"normal");
    const le = leftRows[i];
    if (le) {
      doc.text(fitText(doc, String(le[0]), colWidth / 2), margin + 2, ry + Math.min(4.5, rowH - 1.5));
      doc.text(formatMoney(le[1], currency, { decimals: 2 }), margin + colWidth - 2, ry + Math.min(4.5, rowH - 1.5), { align: "right" });
    }
    const re = rightRows[i];
    if (re) {
      doc.text(fitText(doc, String(re[0]), colWidth / 2), margin + colWidth + 2, ry + Math.min(4.5, rowH - 1.5));
      doc.text(formatMoney(re[1], currency, { decimals: 2 }), margin + colWidth * 2 - 2, ry + Math.min(4.5, rowH - 1.5), { align: "right" });
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, ry + rowH, margin + colWidth, ry + rowH);
    doc.line(margin + colWidth, ry + rowH, margin + colWidth * 2, ry + rowH);
    ry += rowH;
  }

  // ---- 4. Totals + net pay (always below the rows, never overlapping) ------
  const totalY = ry + 2;
  const boxH = 8;
  doc.setFillColor(236, 253, 245);
  doc.rect(margin, totalY, colWidth, boxH, "F");
  doc.setFont(PDF_FONT,"bold");
  doc.setFontSize(9);
  doc.text("Gross Earnings", margin + 2, totalY + 5.5);
  doc.text(formatMoney(d.grossEarnings, currency, { decimals: 2 }), margin + colWidth - 2, totalY + 5.5, { align: "right" });

  doc.setFillColor(254, 242, 242);
  doc.rect(margin + colWidth, totalY, colWidth, boxH, "F");
  doc.text("Total Deductions", margin + colWidth + 2, totalY + 5.5);
  doc.text(formatMoney(d.totalDeductions, currency, { decimals: 2 }), margin + colWidth * 2 - 2, totalY + 5.5, { align: "right" });

  const netY = totalY + boxH + 5;
  doc.setFillColor(...INK);
  doc.roundedRect(margin, netY, pageWidth - margin * 2, 12, 2, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text("NET SALARY", margin + 2, netY + 8);
  doc.text(formatMoney(d.netSalary, currency, { decimals: 2 }), pageWidth - margin - 2, netY + 8, { align: "right" });

  // ---- 5. Footer note anchored to the bottom of the last page --------------
  doc.setTextColor(...MUTED);
  doc.setFont(PDF_FONT,"normal");
  doc.setFontSize(8);
  const footLines = textLines(
    doc,
    `This is a computer-generated payslip for ${monthName} ${d.year}${d.payslipNumber ? ` (${d.payslipNumber})` : ""} issued by ${d.company?.name || "the company"} and does not require a signature.`,
    110,
  );
  const lastPage = doc.getNumberOfPages();
  doc.setPage(lastPage);
  const footY = pageHeight - 16 - (footLines.length - 1) * 4;
  // ---- 6. Employer statutory contributions (v3.11.0 — clarity block) ------
  let footerShift = 0;
  const ec = d.employerContribs;
  if (ec && (ec.epfEr || ec.esicEr)) {
    const parts: string[] = [];
    if (ec.epfEr) {
      parts.push(`EPF Employer ₹${formatMoney(ec.epfEr, currency, { decimals: 0 })}`);
      if (ec.eps) parts.push(`EPS 8.33% ₹${formatMoney(ec.eps, currency, { decimals: 0 })} + EPF ₹${formatMoney(ec.epfEr - ec.eps, currency, { decimals: 0 })}`);
    }
    if (ec.edli) parts.push(`EDLI ₹${formatMoney(ec.edli, currency, { decimals: 0 })}`);
    if (ec.esicEr) parts.push(`ESIC Employer ₹${formatMoney(ec.esicEr, currency, { decimals: 0 })}`);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, footY, pageWidth - margin * 2, 10, 1.5, 1.5, "F");
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, footY, pageWidth - margin * 2, 10, 1.5, 1.5, "S");
    doc.setFont(PDF_FONT,"bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text("EMPLOYER CONTRIBUTIONS (paid by the company — NOT deducted from salary)", margin + 3, footY + 4);
    doc.setFont(PDF_FONT,"normal");
    doc.text(fitText(doc, parts.join("  ·  "), pageWidth - margin * 2 - 6), margin + 3, footY + 8);
    footerShift = 14;
  }

  footLines.forEach((line, i) => doc.text(line, margin, footY + footerShift + i * 4));

  // v3.9.8 branding: Powered by GlobizHR (auto-hidden on paid plans)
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
}): Promise<jsPDF> {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: opts.columns.length > 6 ? "landscape" : "portrait" });
  await ensurePdfFonts(doc);
  const y = docHeader(doc, {
    title: opts.title,
    orgName: opts.orgName,
    subtitle: opts.subtitle,
    logoDataUrl: opts.logoDataUrl ?? null,
  });
  table(doc, y, opts.columns, opts.rows, {
    currency: opts.currency,
    moneyCols: opts.moneyCols,
    footerRow: opts.footerRow,
  });

  // Branded footer on every page: org • generated time • Powered by + page no.
  const pages = doc.getNumberOfPages();
  const generated = new Date().toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    doc.setFont(PDF_FONT,"normal");
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    const brandText = opts.poweredBy === false
      ? `${opts.orgName ?? ""} • Generated ${generated}`
      : `${opts.orgName ?? ""} • Generated ${generated} • Powered by GlobizHR`;
    doc.text(brandText, 14, h - 6);
    doc.text(`Page ${i} of ${pages}`, w - 14, h - 6, { align: "right" });
  }
  return doc;
}
