import PDFDocument from 'pdfkit';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Shared letterhead PDF builder (used by tax invoices and the report
 * exports). Renders:
 *  - header: logo + company name + address block, right-aligned doc title
 *  - info grids (label/value boxes)
 *  - tables with header row styling + zebra rows
 *  - totals block, footer with page numbers
 *
 * Layout guarantees (v3.6):
 *  - every text block is measured with heightOfString() before placement,
 *    so wrapping NEVER overlaps the block below it;
 *  - page footers are stamped with a zeroed bottom margin so pdfkit never
 *    auto-paginates while stamping (this was the cause of blank trailing
 *    pages and wrong "Page X of Y" numbering);
 *  - a table never leaves a lone header row at the bottom of a page;
 *  - an embedded Unicode font (DejaVu Sans) renders ₹ and other INR
 *    glyphs correctly (the built-in Helvetica WinAnsi encoding cannot).
 */

export interface LetterheadInfo {
  companyName: string;
  addressLines: string[];
  logoBuffer?: Buffer | null;
  /** Right block next to the letterhead (e.g. GSTIN, phone, email) */
  rightLines?: string[];
}

export interface TableColumn {
  key: string;
  label: string;
  width?: number; // weight (proportional); default equal split
  align?: 'left' | 'right' | 'center';
}

export interface TableRow {
  [key: string]: string | number | null | undefined;
}

const BRAND_COLOR = '#0f172a';
const ACCENT_COLOR = '#10b981';
const MUTED = '#64748b';
const LINE = '#e2e8f0';

/** Locate an embeddable TTF font (vendored first, then system DejaVu). */
function findFontFile(bold: boolean): string | null {
  const name = bold ? 'DejaVuSans-Bold.ttf' : 'DejaVuSans.ttf';
  const candidates = [
    path.resolve(process.cwd(), 'assets', 'fonts', name),
    path.resolve(process.cwd(), 'src', 'assets', 'fonts', name),
    path.resolve(__dirname, '..', '..', '..', '..', 'assets', 'fonts', name),
    path.resolve(__dirname, '..', '..', '..', '..', '..', 'assets', 'fonts', name),
    path.join('/usr/share/fonts/truetype/dejavu', name),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return null;
}

export class LetterheadPdf {
  readonly doc: PDFKit.PDFDocument;
  private chunks: Buffer[] = [];
  private readonly left: number;
  private readonly right: number;
  private y: number;
  private readonly fontRegular: string;
  private readonly fontBold: string;
  private finished = false;

  constructor(opts?: { landscape?: boolean }) {
    this.doc = new PDFDocument({
      size: 'A4',
      layout: opts?.landscape ? 'landscape' : 'portrait',
      margin: 40,
      bufferPages: true,
    });
    this.left = this.doc.page.margins.left;
    this.right = this.doc.page.width - this.doc.page.margins.right;
    this.y = this.doc.page.margins.top;
    this.doc.on('data', (c: Buffer) => this.chunks.push(c));

    // Embed a Unicode-capable font so ₹ / ✓ / é etc. render correctly.
    // Falls back to the built-in Helvetica when the TTF is unavailable.
    this.fontRegular = findFontFile(false) ?? 'Helvetica';
    this.fontBold = findFontFile(true) ?? 'Helvetica-Bold';
    if (this.fontRegular !== 'Helvetica') {
      try {
        this.doc.registerFont('GlobizHR', this.fontRegular);
        this.doc.registerFont('GlobizHR-Bold', this.fontBold);
      } catch {
        this.fontRegular = 'Helvetica';
        this.fontBold = 'Helvetica-Bold';
      }
    }
  }

  /** Internal font names resolving to the embedded (or fallback) family. */
  private font(bold?: boolean): string {
    if (this.fontRegular === 'Helvetica') return bold ? 'Helvetica-Bold' : 'Helvetica';
    return bold ? 'GlobizHR-Bold' : 'GlobizHR';
  }

  /** Y coordinate below which content must not be drawn on the current page. */
  private get bottomLimit(): number {
    return this.doc.page.height - this.doc.page.margins.bottom - 26;
  }

  private moveDown(n = 8) {
    this.y += n;
  }

  private ensureSpace(needed: number) {
    if (this.y + needed > this.bottomLimit) {
      this.doc.addPage();
      this.y = this.doc.page.margins.top;
    }
  }

  letterhead(lh: LetterheadInfo, docTitle: string, docSubtitle?: string) {
    const logoH = 46;
    let textX = this.left;
    let logoBottom = 0;
    if (lh.logoBuffer) {
      try {
        this.doc.image(lh.logoBuffer, this.left, this.y, { height: logoH });
        textX = this.left + logoH + 12;
        logoBottom = this.y + logoH;
      } catch {
        // invalid image — skip silently
      }
    }

    // ---- Right block: document title (+ optional subtitle), measured ----
    let rightBottom = this.y;
    this.doc
      .font(this.font(true))
      .fontSize(16)
      .fillColor(BRAND_COLOR);
    const titleH = this.doc.heightOfString(docTitle, {
      width: this.right - this.left,
    });
    this.doc.text(docTitle, this.left, this.y, {
      width: this.right - this.left,
      align: 'right',
    });
    rightBottom = this.y + titleH;

    if (docSubtitle) {
      const subW = 300;
      this.doc
        .font(this.font(false))
        .fontSize(9)
        .fillColor(MUTED);
      const subH = this.doc.heightOfString(docSubtitle, {
        width: subW,
      });
      this.doc.text(
        docSubtitle,
        Math.max(this.left, this.right - subW),
        rightBottom + 4,
        { width: subW, align: 'right', ellipsis: true },
      );
      rightBottom += subH + 4;
    }

    // Right meta lines (period, GSTIN, contacts) sit under the subtitle so
    // they can never collide with the title block.
    let ry = rightBottom + 8;
    for (const line of (lh.rightLines ?? []).filter(Boolean)) {
      this.doc
        .font(this.font(false))
        .fontSize(8.5)
        .fillColor(MUTED);
      const h = this.doc.heightOfString(line, { width: 240 });
      this.doc.text(line, this.right - 240, ry, {
        width: 240,
        align: 'right',
      });
      ry += h + 1;
    }

    // ---- Left block: company identity, measured line by line ----
    const leftW = Math.min(340, this.right - textX - 120);
    this.doc
      .font(this.font(true))
      .fontSize(13)
      .fillColor(BRAND_COLOR);
    const nameH = this.doc.heightOfString(lh.companyName, { width: leftW });
    this.doc.text(lh.companyName, textX, this.y + 2, { width: leftW });
    let ly = this.y + 2 + nameH + 4;
    for (const line of lh.addressLines.filter(Boolean)) {
      this.doc
        .font(this.font(false))
        .fontSize(8.5)
        .fillColor(MUTED);
      const h = this.doc.heightOfString(line, { width: leftW });
      this.doc.text(line, textX, ly, { width: leftW });
      ly += h + 1;
    }

    this.y = Math.max(ly, ry, logoBottom, this.y + 30) + 8;
    this.accentRule();
    this.moveDown(14);
  }

  /** Brand accent line under the header */
  accentRule() {
    this.doc
      .moveTo(this.left, this.y)
      .lineTo(this.right, this.y)
      .lineWidth(2)
      .strokeColor(ACCENT_COLOR)
      .stroke();
  }

  title(text: string, subtitle?: string) {
    this.ensureSpace(70);
    this.doc
      .font(this.font(true))
      .fontSize(13)
      .fillColor(BRAND_COLOR);
    const h = this.doc.heightOfString(text, { width: this.right - this.left });
    this.doc.text(text, this.left, this.y, { width: this.right - this.left });
    this.y += h + 6;
    if (subtitle) {
      this.doc
        .font(this.font(false))
        .fontSize(9)
        .fillColor(MUTED);
      const sh = this.doc.heightOfString(subtitle, {
        width: this.right - this.left,
      });
      this.doc.text(subtitle, this.left, this.y, {
        width: this.right - this.left,
      });
      this.y += sh + 6;
    }
  }

  /**
   * Grid of label/value boxes, `items` is a list of rows of cells.
   * Labels are measured; values are ellipsified inside their box so a long
   * value can never overflow onto the next cell or row.
   */
  infoGrid(items: Array<Array<{ label: string; value: string }>>) {
    for (const row of items) {
      this.ensureSpace(56);
      const cellW = (this.right - this.left) / row.length;
      let x = this.left;
      for (const cell of row) {
        const boxH = 44;
        this.doc
          .rect(x, this.y, cellW - 8, boxH)
          .fillColor('#f8fafc')
          .fill();
        this.doc
          .font(this.font(true))
          .fontSize(7.5)
          .fillColor(MUTED);
        const labelH = this.doc.heightOfString(cell.label.toUpperCase(), {
          width: cellW - 20,
        });
        this.doc.text(cell.label.toUpperCase(), x + 6, this.y + 6, {
          width: cellW - 20,
        });
        const valueY = this.y + 6 + Math.max(labelH, 9) + 3;
        const availH = Math.max(12, this.y + boxH - valueY - 2);
        this.doc
          .font(this.font(false))
          .fontSize(9.5)
          .fillColor(BRAND_COLOR)
          .text(cell.value || '-', x + 6, valueY, {
            width: cellW - 20,
            height: availH,
            ellipsis: true,
          });
        x += cellW;
      }
      this.y += 52;
    }
    this.moveDown(6);
  }

  table(
    columns: TableColumn[],
    rows: TableRow[],
    opts?: { zebra?: boolean; fontSize?: number; rowPadding?: number },
  ) {
    const fs_ = opts?.fontSize ?? 8.5;
    const pad = opts?.rowPadding ?? 6;
    const totalW = this.right - this.left;
    const weights = columns.map((c) => c.width ?? 1);
    const weightSum = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / weightSum) * totalW);

    const measureRowHeight = (row?: TableRow) => {
      this.doc.font(this.font(false)).fontSize(fs_);
      const heights = columns.map((col, i) =>
        this.doc.heightOfString(String(row?.[col.key] ?? '-'), {
          width: widths[i] - 12,
        }),
      );
      return Math.max(...heights, 10) + pad * 2;
    };

    // Header box: tall enough even when labels wrap in narrow columns.
    this.doc.font(this.font(true)).fontSize(fs_);
    const labelHeights = columns.map((col, i) =>
      this.doc.heightOfString(col.label, { width: widths[i] - 12 }),
    );
    const headerH = Math.max(20, Math.max(...labelHeights) + 12);

    const drawHeader = () => {
      this.doc
        .rect(this.left, this.y, totalW, headerH)
        .fillColor(BRAND_COLOR)
        .fill();
      let x = this.left;
      columns.forEach((col, i) => {
        const align = col.align ?? 'left';
        this.doc
          .font(this.font(true))
          .fontSize(fs_)
          .fillColor('#ffffff')
          .text(col.label, x + 6, this.y + 6, {
            width: widths[i] - 12,
            align: align === 'right' ? 'right' : align === 'center' ? 'center' : 'left',
          });
        x += widths[i];
      });
      this.y += headerH;
    };

    // Reserve header + first row together so a page never ends with a
    // dangling, row-less header.
    const firstRowH = rows.length ? measureRowHeight(rows[0]) : 0;
    if (this.y + headerH + firstRowH > this.bottomLimit) {
      this.doc.addPage();
      this.y = this.doc.page.margins.top;
    }
    drawHeader();

    rows.forEach((row, idx) => {
      const rowH = measureRowHeight(row);
      if (this.y + rowH > this.bottomLimit) {
        this.doc.addPage();
        this.y = this.doc.page.margins.top;
        drawHeader();
      }
      if (opts?.zebra !== false && idx % 2 === 1) {
        this.doc
          .rect(this.left, this.y, totalW, rowH)
          .fillColor('#f8fafc')
          .fill();
      }
      let x = this.left;
      columns.forEach((col, i) => {
        const v = row[col.key];
        const align = col.align ?? 'left';
        this.doc
          .font(this.font(false))
          .fontSize(fs_)
          .fillColor(BRAND_COLOR)
          .text(String(v ?? '-'), x + 6, this.y + pad, {
            width: widths[i] - 12,
            align: align === 'right' ? 'right' : align === 'center' ? 'center' : 'left',
          });
        x += widths[i];
      });
      this.y += rowH;
      this.doc
        .moveTo(this.left, this.y)
        .lineTo(this.right, this.y)
        .lineWidth(0.5)
        .strokeColor(LINE)
        .stroke();
    });
    this.y += 10;
  }

  totals(items: Array<{ label: string; value: string; bold?: boolean; accent?: boolean }>) {
    this.ensureSpace(items.length * 18 + 16);
    const colW = 280;
    const xLabel = this.right - colW;
    for (const item of items) {
      const labelW = colW - 110;
      this.doc
        .font(item.bold ? this.font(true) : this.font(false))
        .fontSize(item.bold ? 10 : 9)
        .fillColor(item.accent ? ACCENT_COLOR : item.bold ? BRAND_COLOR : MUTED);
      const labelH = this.doc.heightOfString(item.label, { width: labelW });
      this.doc.text(item.label, xLabel, this.y, { width: labelW, align: 'left' });

      this.doc
        .font(item.bold ? this.font(true) : this.font(false))
        .fontSize(item.bold ? 10 : 9)
        .fillColor(item.accent ? ACCENT_COLOR : BRAND_COLOR);
      const valueH = this.doc.heightOfString(item.value, { width: 100 });
      this.doc.text(item.value, this.right - 100, this.y, {
        width: 100,
        align: 'right',
      });
      this.y += Math.max(labelH, valueH, 10) + 4;
    }
    this.moveDown(8);
  }

  paragraph(text: string, opts?: { size?: number; color?: string }) {
    this.ensureSpace(40);
    this.doc
      .font(this.font(false))
      .fontSize(opts?.size ?? 8.5)
      .fillColor(opts?.color ?? MUTED)
      .text(text, this.left, this.y, { width: this.right - this.left });
    this.y = this.doc.y + 10;
  }

  /** Stamp "PAID"/"VOID"-style status badge */
  badge(text: string, color = ACCENT_COLOR) {
    this.ensureSpace(30);
    const w = this.doc.font(this.font(true)).fontSize(10).widthOfString(text) + 24;
    const x = this.right - w;
    this.doc
      .rect(x, this.y, w, 22)
      .fillColor(color)
      .fill();
    this.doc
      .font(this.font(true))
      .fontSize(10)
      .fillColor('#ffffff')
      .text(text, x, this.y + 6, { width: w, align: 'center' });
    this.y += 30;
  }

  /**
   * Draw page footers on every page and finalize. Returns the PDF buffer.
   * The bottom margin is temporarily zeroed while stamping: pdfkit's
   * LineWrapper would otherwise start a NEW page for every footer drawn at
   * the very bottom of the page, producing blank trailing pages and wrong
   * "Page X of Y" counts.
   */
  finish(footerText?: string): Promise<Buffer> {
    return new Promise((resolve) => {
      const range = this.doc.bufferedPageRange();
      const totalPages = range.count;
      for (let i = range.start; i < range.start + range.count; i++) {
        this.doc.switchToPage(i);
        const savedBottom = this.doc.page.margins.bottom;
        this.doc.page.margins.bottom = 0;
        const footerY = this.doc.page.height - 22;
        const footerW =
          this.doc.page.width - this.doc.page.margins.left * 2;
        this.doc
          .font(this.font(false))
          .fontSize(7.5)
          .fillColor(MUTED)
          .text(
            footerText ?? 'Generated by GlobizHR',
            this.doc.page.margins.left,
            footerY,
            { width: footerW, align: 'center', lineBreak: false },
          );
        this.doc
          .font(this.font(false))
          .fontSize(7.5)
          .fillColor(MUTED)
          .text(
            `Page ${i - range.start + 1} of ${totalPages}`,
            this.doc.page.margins.left,
            footerY,
            {
              width: footerW,
              align: 'right',
              lineBreak: false,
            },
          );
        this.doc.page.margins.bottom = savedBottom;
      }
      if (!this.finished) {
        this.finished = true;
        this.doc.end();
        this.doc.on('end', () => resolve(Buffer.concat(this.chunks)));
      } else {
        resolve(Buffer.concat(this.chunks));
      }
    });
  }
}

/**
 * Load a logo buffer from a stored URL:
 *  - "/uploads/<file>" -> read from the backend uploads dir
 *  - "http(s)://..."   -> fetch
 * Returns null when unavailable (PDF continues without a logo).
 */
export async function loadLogoBuffer(url?: string | null): Promise<Buffer | null> {
  if (!url) return null;
  try {
    if (url.startsWith('/uploads/')) {
      const candidates = [
        path.resolve(process.cwd(), url.replace(/^\//, '')),
        path.resolve(process.cwd(), 'uploads', path.basename(url)),
        path.resolve(__dirname, '..', '..', '..', 'uploads', path.basename(url)),
        path.resolve(__dirname, '..', '..', '..', '..', 'uploads', path.basename(url)),
      ];
      for (const p of candidates) {
        if (fs.existsSync(p)) return fs.readFileSync(p);
      }
      return null;
    }
    if (/^https?:\/\//.test(url)) {
      const res = await fetch(url);
      if (!res.ok) return null;
      const arr = new Uint8Array(await res.arrayBuffer());
      return Buffer.from(arr);
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * v3.9: the bundled GlobizHR brand logo shipped with the backend
 * (assets/globizhr-logo.png). Used as the letterhead fallback when a
 * customer-facing invoice has no company logo — every tax invoice carries
 * the GlobizHR identity even before the tenant uploads their own mark.
 */
export function loadGlobizhrLogo(): Buffer | null {
  const candidates = [
    path.resolve(process.cwd(), 'assets', 'globizhr-logo.png'),
    path.resolve(process.cwd(), 'dist', 'assets', 'globizhr-logo.png'),
    path.resolve(__dirname, '..', '..', '..', '..', 'assets', 'globizhr-logo.png'),
    path.resolve(__dirname, '..', '..', '..', '..', '..', 'assets', 'globizhr-logo.png'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return fs.readFileSync(p);
    } catch {
      /* keep scanning */
    }
  }
  return null;
}

export const fmtMoney = (n: number | string | null | undefined, currency = 'INR') => {
  const sym = currency === 'INR' ? '₹' : currency === 'USD' ? '$' : currency + ' ';
  const v = Number(n ?? 0);
  return `${sym}${v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const fmtDate = (d: Date | string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
