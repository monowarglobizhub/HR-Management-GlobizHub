"use client";

// src/lib/pdf.ts
// ALL client-side PDF generation goes through jsPDF (real text-based vector
// PDFs) — no html canvas capture anywhere.

import { jsPDF } from "jspdf";
import { formatMoney, DEFAULT_CURRENCY } from "./currency";

export type PdfTableColumn = { header: string; width?: number; align?: "left" | "right" | "center" };

const BRAND: [number, number, number] = [16, 185, 129]; // emerald
const INK: [number, number, number] = [30, 41, 59]; // slate-800
const MUTED: [number, number, number] = [100, 116, 139]; // slate-500

export function downloadPdf(doc: jsPDF, filename: string) {
  doc.save(filename);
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

/** Generic branded document header. Returns the y cursor. */
function docHeader(
  doc: jsPDF,
  opts: { title: string; orgName?: string; subtitle?: string; logoUrl?: string },
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, pageWidth, 26, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text(opts.title, 14, 12);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  if (opts.orgName) doc.text(opts.orgName, 14, 19);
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
      cursor += 12;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(...MUTED);
    doc.text(label.toUpperCase(), x, cursor);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(...INK);
    const lines = textLines(doc, String(value ?? "—"), Math.floor(colWidth / 2));
    doc.text(lines.slice(0, 2), x, cursor + 5);
    x += colWidth;
  });
  return cursor + 14;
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
    doc.setFont("helvetica", "bold");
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
  doc.setFont("helvetica", "normal");

  const renderRow = (r: (string | number)[], style?: "bold") => {
    if (cursor > pageHeight - 20) {
      doc.addPage();
      cursor = 14;
      cursor = drawHeader(cursor);
      doc.setFont("helvetica", style === "bold" ? "bold" : "normal");
    }
    if (style === "bold") doc.setFont("helvetica", "bold");
    rows.length && doc.setTextColor(...INK);
    let x = margin + 2;
    cols.forEach((c, i) => {
      const raw = r[i];
      const isMoney = opts?.moneyCols?.includes(i);
      const value = isMoney
        ? formatMoney(raw, opts?.currency || DEFAULT_CURRENCY, { decimals: 2 })
        : String(raw ?? "");
      const align = c.align || "left";
      if (align === "right") doc.text(value, x + widths[i] - 4, cursor + 5, { align: "right" });
      else if (align === "center") doc.text(value, x + widths[i] / 2, cursor + 5, { align: "center" });
      else doc.text(textLines(doc, value, Math.floor(widths[i] / 1.9))[0] || "", x, cursor + 5);
      x += widths[i];
    });
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, cursor + rowHeight, margin + usable, cursor + rowHeight);
    cursor += rowHeight;
    doc.setFont("helvetica", "normal");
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
  company: { name?: string; address?: string; logo?: string };
  earnings: Array<{ label: string; amount: number }>;
  deductions: Array<{ label: string; amount: number }>;
  grossEarnings: number;
  totalDeductions: number;
  netSalary: number;
  payslipNumber?: string;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function generatePayslipPdf(d: PayslipPdfData): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const currency = d.currency || DEFAULT_CURRENCY;
  const monthName = MONTHS[(d.month - 1 + 12) % 12];
  let y = docHeader(doc, {
    title: "Payslip",
    orgName: d.company?.name || "",
    subtitle: `${monthName} ${d.year}`,
  });

  // Employee info grid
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

  // Earnings & Deductions side by side
  const colWidth = (doc.internal.pageSize.getWidth() - 28) / 2;
  const leftRows = d.earnings.map((e) => [e.label, e.amount]);
  const rightRows = d.deductions.map((e) => [e.label, e.amount]);
  const maxRows = Math.max(leftRows.length, rightRows.length, 1);
  const rowH = 6.4;

  const drawSideHeader = (x: number, title: string) => {
    doc.setFillColor(...BRAND);
    doc.rect(x, y, colWidth, 7, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text(title, x + 2, y + 5);
    doc.setTextColor(...INK);
  };

  drawSideHeader(14, "Earnings");
  drawSideHeader(14 + colWidth, "Deductions");
  let ry = y + 7;
  for (let i = 0; i < maxRows; i++) {
    if (i % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(14, ry, colWidth, rowH, "F");
      doc.rect(14 + colWidth, ry, colWidth, rowH, "F");
    }
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    const le = leftRows[i];
    if (le) {
      doc.text(String(le[0]), 16, ry + 4.5);
      doc.text(formatMoney(le[1], currency, { decimals: 2 }), 14 + colWidth - 2, ry + 4.5, { align: "right" });
    }
    const re = rightRows[i];
    if (re) {
      doc.text(String(re[0]), 16 + colWidth, ry + 4.5);
      doc.text(formatMoney(re[1], currency, { decimals: 2 }), 14 + colWidth * 2 - 2, ry + 4.5, { align: "right" });
    }
    ry += rowH;
  }

  // Totals + net pay
  const totalY = ry + 2;
  const boxH = 8;
  doc.setFillColor(236, 253, 245);
  doc.rect(14, totalY, colWidth, boxH, "F");
  doc.setFont("helvetica", "bold");
  doc.text("Gross Earnings", 16, totalY + 5.5);
  doc.text(formatMoney(d.grossEarnings, currency, { decimals: 2 }), 14 + colWidth - 2, totalY + 5.5, { align: "right" });

  doc.setFillColor(254, 242, 242);
  doc.rect(14 + colWidth, totalY, colWidth, boxH, "F");
  doc.text("Total Deductions", 16 + colWidth, totalY + 5.5);
  doc.text(formatMoney(d.totalDeductions, currency, { decimals: 2 }), 14 + colWidth * 2 - 2, totalY + 5.5, { align: "right" });

  const netY = totalY + boxH + 5;
  doc.setFillColor(...INK);
  doc.roundedRect(14, netY, doc.internal.pageSize.getWidth() - 28, 12, 2, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(11);
  doc.text("NET SALARY", 16, netY + 8);
  doc.text(formatMoney(d.netSalary, currency, { decimals: 2 }), doc.internal.pageSize.getWidth() - 16, netY + 8, { align: "right" });

  // Footer note
  doc.setTextColor(...MUTED);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  const footY = netY + 20;
  textLines(
    doc,
    `This is a computer-generated payslip for ${monthName} ${d.year}${d.payslipNumber ? ` (${d.payslipNumber})` : ""} issued by ${d.company?.name || "the company"} and does not require a signature.`,
    110,
  ).forEach((line, i) => doc.text(line, 14, footY + i * 4));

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
  buyer: { name?: string; email?: string; address?: string; gstin?: string; city?: string; state?: string };
  payments?: Array<{ gateway?: string; amount?: any; createdAt?: string | Date; status?: string }>;
}

export function generateInvoicePdf(inv: InvoicePdfData): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const currency = inv.currency || DEFAULT_CURRENCY;
  const fmt = (n: any) => formatMoney(n, currency, { decimals: 2 });
  let y = docHeader(doc, {
    title: "TAX INVOICE",
    orgName: inv.sellerName || "GlobizHR",
    subtitle: inv.invoiceNumber,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const colWidth = (pageWidth - 28) / 2;

  // Seller / Buyer blocks
  doc.setFont("helvetica", "bold");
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
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...MUTED);
  textLines(doc, inv.sellerAddress || "", 50).forEach((l, i) => doc.text(l, 14, y + i * 4));
  if (inv.sellerGstin) doc.text(`GSTIN: ${inv.sellerGstin}`, 14, y + textLines(doc, inv.sellerAddress || "", 50).length * 4);
  textLines(doc, [inv.buyer?.address, inv.buyer?.city, inv.buyer?.state].filter(Boolean).join(", "), 50).forEach((l, i) =>
    doc.text(l, 14 + colWidth, y + i * 4),
  );
  if (inv.buyer?.gstin) doc.text(`GSTIN: ${inv.buyer.gstin}`, 14 + colWidth, y + 4 * 2);
  y += 16;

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
  return doc;
}

// ==========================================
// GENERIC TABLE PDF (payroll sheet, attendance, reports)
// ==========================================

export function generateTablePdf(opts: {
  title: string;
  orgName?: string;
  subtitle?: string;
  filename: string;
  currency?: string;
  columns: PdfTableColumn[];
  rows: (string | number)[][];
  footerRow?: (string | number)[];
  moneyCols?: number[];
}): jsPDF {
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: opts.columns.length > 6 ? "landscape" : "portrait" });
  const y = docHeader(doc, {
    title: opts.title,
    orgName: opts.orgName,
    subtitle: opts.subtitle,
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
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(`${opts.orgName ?? ""} • Generated ${generated} • Powered by GlobizHR`, 14, h - 6);
    doc.text(`Page ${i} of ${pages}`, w - 14, h - 6, { align: "right" });
  }
  return doc;
}
