"use client";

import React, { useRef } from "react";
import { generateInvoicePdf, downloadPdf } from "@/lib/pdf";
import { usePdfBranding } from "@/lib/use-pdf-branding";
import { EXPORT_PDF_BTN } from "@/lib/ui-styles";
import {
  FileText,
  Printer,
  X,
  CheckCircle2,
  Clock,
  AlertOctagon,
  Building2,
  Calendar,
  Receipt,
  ShieldCheck,
  CreditCard,
  Download,
} from "lucide-react";

export interface InvoiceDetail {
  id: string;
  invoiceNumber: string;
  amountDue: number;
  amountPaid: number;
  currency: string;
  status: "DRAFT" | "ISSUED" | "PAID" | "VOID" | "UNCOLLECTIBLE";
  dueDate: string;
  paidAt?: string;
  createdAt: string;
  /** v3.9: seller + tax snapshot (SystemConfig at issue time) */
  sellerName?: string | null;
  sellerAddress?: string | null;
  sellerGstin?: string | null;
  buyerGstin?: string | null;
  sacCode?: string | null;
  notes?: string | null;
  taxableAmount?: number | string | null;
  taxLabel?: string | null;
  taxRate?: number | string | null;
  taxAmount?: number | string | null;
  cgstAmount?: number | string | null;
  sgstAmount?: number | string | null;
  igstAmount?: number | string | null;
  placeOfSupply?: string | null;
  perUserPrice?: number | string | null;
  userCount?: number | null;
  kind?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  couponCode?: string | null;
  company: {
    id: string;
    name: string;
    email: string;
    phone?: string;
    address?: string;
    gstin?: string;
    pan?: string;
    city?: string;
    state?: string;
    country?: string;
    pincode?: string;
  };
  subscription?: {
    billingCycle?: string;
    plan?: {
      name: string;
      code: string;
      monthlyPrice: number;
      annualPrice: number;
    };
  };
  payments?: Array<{
    id: string;
    amount: number;
    currency: string;
    gateway: string;
    status: string;
    gatewayPaymentId?: string;
    createdAt: string;
  }>;
}

interface Props {
  invoice: InvoiceDetail | null;
  isOpen: boolean;
  onClose: () => void;
}

export default function InvoiceReceiptModal({ invoice, isOpen, onClose }: Props) {
  const printRef = useRef<HTMLDivElement>(null);
  const branding = usePdfBranding();

  if (!isOpen || !invoice) return null;

  // PDF via jsPDF (real vector PDF — replaces the window.print flow)
  const handlePrint = async () => {
    const doc = await generateInvoicePdf({
      invoiceNumber: invoice.invoiceNumber,
      logoDataUrl: branding.logoDataUrl,
      poweredBy: branding.poweredBy,
      status: invoice.status,
      createdAt: invoice.createdAt,
      dueDate: invoice.dueDate,
      currency: invoice.currency,
      amountDue: invoice.amountDue,
      amountPaid: invoice.amountPaid,
      taxableAmount: invoice.taxableAmount,
      taxRate: invoice.taxRate,
      taxAmount: invoice.taxAmount,
      cgstAmount: invoice.cgstAmount,
      sgstAmount: invoice.sgstAmount,
      igstAmount: invoice.igstAmount,
      kind: invoice.kind ?? undefined,
      userCount: invoice.userCount ?? undefined,
      perUserPrice: invoice.perUserPrice ?? undefined,
      periodStart: (invoice as any).periodStart ?? undefined,
      periodEnd: (invoice as any).periodEnd ?? undefined,
      sellerName: invoice.sellerName,
      sellerAddress: invoice.sellerAddress,
      sellerGstin: invoice.sellerGstin,
      sacCode: invoice.sacCode,
      notes: invoice.notes ?? undefined,
      buyer: {
        name: invoice.company?.name,
        email: invoice.company?.email,
        address: invoice.company?.address,
        gstin: invoice.company?.gstin,
        city: invoice.company?.city,
        state: invoice.company?.state,
      },
      payments: invoice.payments as any,
    });
    downloadPdf(doc, `tax-invoice-${invoice.invoiceNumber || (invoice as any).id}.pdf`);
  };

  const isPaid = invoice.status === "PAID";
  const isIssued = invoice.status === "ISSUED";

  // v3.9: everything comes from the invoice's SystemConfig snapshot taken at
  // issue time — the seller identity, GST registration and breakup are no
  // longer hard-coded. Numbers fall back to the 18% estimate only when an
  // old invoice predates the tax snapshot columns.
  const sellerName = invoice.sellerName || "GlobizHR";
  const sellerAddressLines = (invoice.sellerAddress || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const hasTaxSnapshot =
    invoice.taxLabel != null && invoice.taxAmount != null;
  const taxable = hasTaxSnapshot
    ? Number(invoice.taxableAmount ?? invoice.amountDue ?? 0)
    : invoice.amountDue / 1.18;
  const taxAmount = hasTaxSnapshot
    ? Number(invoice.taxAmount ?? 0)
    : invoice.amountDue - taxable;
  const taxRate = hasTaxSnapshot
    ? Number(invoice.taxRate ?? 0)
    : 18;
  const cgst = Number(invoice.cgstAmount ?? 0);
  const sgst = Number(invoice.sgstAmount ?? 0);
  const igst = Number(invoice.igstAmount ?? 0);
  const perUser = invoice.perUserPrice ? Number(invoice.perUserPrice) : null;
  const seats = invoice.userCount ?? null;
  const isSeatInvoice = invoice.kind === "SEATS";
  const periodText =
    invoice.periodStart && invoice.periodEnd
      ? `${new Date(invoice.periodStart).toLocaleDateString()} — ${new Date(invoice.periodEnd).toLocaleDateString()}`
      : null;
  const itemDescription = isSeatInvoice
    ? `GlobizHR HRMS subscription — ${seats ?? 1} additional seat(s)${perUser ? ` at ₹${perUser}/user/month` : ""}, prorated${periodText ? ` to ${new Date(invoice.periodEnd!).toLocaleDateString()} (contract end)` : ""}`
    : `${invoice.subscription?.plan?.name || "Cloud HRMS"} subscription${seats && perUser ? ` — ${seats} user(s) × ₹${perUser}/month` : ""}`;

  return (
    <div className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      {/* Container */}
      <div className="w-full max-w-3xl rounded-2xl bg-card border border-border shadow-2xl overflow-hidden my-8 relative flex flex-col max-h-[90vh]">
        {/* Modal Action Bar (Hidden in Print) */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border bg-muted/30 print:hidden">
          <div className="flex items-center gap-2">
            <Receipt className="h-5 w-5 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">Tax Invoice Details</h3>
            <span
              className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                isPaid
                  ? "bg-status-green/15 text-status-green border-status-green/25"
                  : isIssued
                  ? "bg-status-yellow/15 text-status-yellow border-status-yellow/25"
                  : "bg-destructive/15 text-destructive border-destructive/25"
              }`}
            >
              {invoice.status}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              className={EXPORT_PDF_BTN}
            >
              <FileText className="h-3.5 w-3.5" />
              Print / Save PDF
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Sheet */}
        <div ref={printRef} className="p-8 sm:p-10 overflow-y-auto bg-card text-foreground print:p-0 print:overflow-visible">
          {/* Header */}
          <div className="flex flex-col sm:flex-row justify-between items-start gap-6 border-b border-border pb-8">
            <div>
              <div className="flex items-center gap-2.5">
                {/* v3.9: the GlobizHR brand logo — the seller letterhead */}
                <img
                  src="/globizhr-logo.png"
                  alt={sellerName}
                  className="h-10 w-auto object-contain"
                />
                <div>
                  <h1 className="text-lg font-bold tracking-tight text-foreground leading-tight">{sellerName}</h1>
                  <p className="text-xs text-muted-foreground">HRMS SaaS Platform</p>
                </div>
              </div>
              {sellerAddressLines.length > 0 && (
                <div className="mt-3 text-xs text-muted-foreground space-y-0.5">
                  {sellerAddressLines.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                  <p>
                    {invoice.sellerGstin ? `GSTIN: ${invoice.sellerGstin}` : ""}
                    {invoice.sellerGstin && invoice.sacCode ? " | " : ""}
                    {invoice.sacCode ? `SAC: ${invoice.sacCode}` : ""}
                  </p>
                </div>
              )}
            </div>

            <div className="text-left sm:text-right">
              <h2 className="text-2xl font-black font-mono tracking-tight text-primary uppercase">TAX INVOICE</h2>
              <div className="mt-2 text-xs space-y-1">
                <p className="text-muted-foreground">
                  Invoice No: <span className="font-mono font-bold text-foreground">{invoice.invoiceNumber}</span>
                </p>
                <p className="text-muted-foreground">
                  Issue Date: <span className="font-mono text-foreground">{new Date(invoice.createdAt).toLocaleDateString()}</span>
                </p>
                <p className="text-muted-foreground">
                  Due Date: <span className="font-mono text-foreground">{new Date(invoice.dueDate).toLocaleDateString()}</span>
                </p>
                {invoice.paidAt && (
                  <p className="text-muted-foreground">
                    Paid Date: <span className="font-mono text-status-green font-semibold">{new Date(invoice.paidAt).toLocaleDateString()}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Billed To / Account Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 my-8 p-4 rounded-xl bg-muted/30 border border-border text-xs">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                BILLED TO
              </span>
              <p className="font-bold text-sm text-foreground">{invoice.company?.name || "Customer Organization"}</p>
              <p className="text-muted-foreground mt-1">{invoice.company?.email}</p>
              {invoice.company?.phone && <p className="text-muted-foreground">{invoice.company.phone}</p>}
              {invoice.company?.address && (
                <p className="text-muted-foreground mt-1">
                  {invoice.company.address}
                  {invoice.company.city ? `, ${invoice.company.city}` : ""}
                  {invoice.company.state ? `, ${invoice.company.state}` : ""}
                  {invoice.company.pincode ? ` - ${invoice.company.pincode}` : ""}
                </p>
              )}
            </div>

            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block mb-1">
                TAX & REGISTRATION
              </span>
              <p className="text-muted-foreground">
                GSTIN: <span className="font-mono font-semibold text-foreground">{invoice.buyerGstin || invoice.company?.gstin || "N/A (Unregistered)"}</span>
              </p>
              <p className="text-muted-foreground">
                PAN: <span className="font-mono font-semibold text-foreground">{invoice.company?.pan || "N/A"}</span>
              </p>
              <p className="text-muted-foreground">
                Place of Supply: <span className="text-foreground">{invoice.placeOfSupply || invoice.company?.state || "—"}</span>
              </p>
            </div>
          </div>

          {/* Line Items Table */}
          <div className="border border-border rounded-xl overflow-hidden mb-6">
            <table className="w-full text-xs text-left">
              <thead className="bg-muted/50 border-b border-border text-muted-foreground font-semibold">
                <tr>
                  <th className="py-2.5 px-4">Item &amp; Description</th>
                  <th className="py-2.5 px-4 text-center">Period</th>
                  <th className="py-2.5 px-4 text-right">Taxable Amt</th>
                  <th className="py-2.5 px-4 text-right">GST ({taxRate}%)</th>
                  <th className="py-2.5 px-4 text-right">Total ({invoice.currency})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-foreground">
                <tr>
                  <td className="py-3.5 px-4">
                    <p className="font-semibold text-foreground">
                      {isSeatInvoice ? "Additional Seats" : `${invoice.subscription?.plan?.name || "Cloud HRMS"} Subscription`}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {itemDescription}
                    </p>
                  </td>
                  <td className="py-3.5 px-4 text-center font-mono">
                    {periodText || invoice.subscription?.billingCycle || "—"}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono">
                    ₹{taxable.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono">
                    ₹{taxAmount.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono font-bold">
                    ₹{invoice.amountDue.toFixed(2)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Total Summary */}
          <div className="flex flex-col sm:flex-row justify-between items-start gap-4">
            <div className="text-xs text-muted-foreground max-w-xs space-y-1">
              <p className="font-semibold text-foreground">Payment Terms &amp; Notes:</p>
              <p>
                {invoice.notes ||
                  "Payment is due by the due date shown above. Electronic bank transfers and card gateway transactions are reconciled in real time."}
              </p>
              {invoice.couponCode ? (
                <p>Discount code applied: {invoice.couponCode}.</p>
              ) : null}
            </div>

            <div className="w-full sm:w-64 space-y-2 text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal:</span>
                <span className="font-mono text-foreground">₹{taxable.toFixed(2)}</span>
              </div>
              {invoice.taxLabel === "CGST+SGST" ? (
                <>
                  <div className="flex justify-between text-muted-foreground">
                    <span>CGST ({taxRate / 2}%):</span>
                    <span className="font-mono text-foreground">₹{cgst.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>SGST ({taxRate / 2}%):</span>
                    <span className="font-mono text-foreground">₹{sgst.toFixed(2)}</span>
                  </div>
                </>
              ) : (
                <div className="flex justify-between text-muted-foreground">
                  <span>Integrated GST ({taxRate}%):</span>
                  <span className="font-mono text-foreground">₹{igst || taxAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="pt-2 border-t border-border flex justify-between font-bold text-sm text-foreground">
                <span>Total Amount Due:</span>
                <span className="font-mono text-primary">₹{invoice.amountDue.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground pt-1">
                <span>Amount Paid:</span>
                <span className="font-mono text-status-green font-semibold">₹{invoice.amountPaid.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-bold text-xs pt-1 border-t border-dashed border-border">
                <span>Balance Due:</span>
                <span className="font-mono text-foreground">
                  ₹{Math.max(0, invoice.amountDue - invoice.amountPaid).toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Payment Receipts History */}
          {invoice.payments && invoice.payments.length > 0 && (
            <div className="mt-8 pt-6 border-t border-border">
              <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3">
                Transaction & Settlement Ledger
              </h4>
              <div className="space-y-2">
                {invoice.payments.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-3 rounded-lg bg-muted/20 border border-border text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-primary" />
                      <div>
                        <p className="font-semibold text-foreground">
                          {p.gateway} Payment Ref: {p.gatewayPaymentId || p.id.slice(0, 8)}
                        </p>
                        <p className="text-[10px] text-muted-foreground">{new Date(p.createdAt).toLocaleString()}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      {/* Prisma Decimal serializes as string over JSON — always coerce before formatting */}
                      <p className="font-mono font-bold text-status-green">₹{Number(p.amount ?? 0).toFixed(2)}</p>
                      <span className="text-[10px] font-semibold text-status-green uppercase">{p.status}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Footer */}
          <div className="mt-10 pt-6 border-t border-border text-center text-[10px] text-muted-foreground">
            <p>This is a computer-generated tax invoice issued by {sellerName}. No physical signature is required.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
