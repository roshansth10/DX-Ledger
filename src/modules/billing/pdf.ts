import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { formatNpr, milliToQtyString, type NumberGrouping } from '@/lib/money';
import { formatDualDate } from '@/lib/nepali-date';

// Register pdfkit 0.21 standard fonts explicitly so serverless bundlers never lose them
let stdFontsRegistered = false;
function ensureStdFontsRegistered() {
  if (stdFontsRegistered) return;
  try {
    const req = createRequire(import.meta.url);
    const pdfkitPkg = req('pdfkit') as { registerStdFonts?: (...fonts: unknown[]) => void };
    if (typeof pdfkitPkg.registerStdFonts === 'function') {
      pdfkitPkg.registerStdFonts(
        req('pdfkit/standard-fonts/Helvetica'),
        req('pdfkit/standard-fonts/HelveticaBold'),
        req('pdfkit/standard-fonts/HelveticaOblique'),
        req('pdfkit/standard-fonts/HelveticaBoldOblique'),
      );
    }
    stdFontsRegistered = true;
  } catch {
    // Fallback to default pdfkit lookup when running in non-standard environments
  }
}

const DEVANAGARI_FONT_PATH = path.resolve(
  process.cwd(),
  'src',
  'assets',
  'fonts',
  'NotoSansDevanagari-Regular.ttf',
);
const HAS_DEVANAGARI_REGEX = /[\u0900-\u097F]/;

function registerDevanagariFont(doc: PDFKit.PDFDocument): boolean {
  try {
    if (fs.existsSync(DEVANAGARI_FONT_PATH)) {
      doc.registerFont('NotoDevanagari', DEVANAGARI_FONT_PATH);
      return true;
    }
  } catch {
    // Fallback to Helvetica if font registration fails in a constrained runtime
  }
  return false;
}

function pickFont(
  text: string | null | undefined,
  hasDevaFont: boolean,
  bold = false,
): string {
  if (hasDevaFont && text && HAS_DEVANAGARI_REGEX.test(text)) {
    return 'NotoDevanagari';
  }
  return bold ? 'Helvetica-Bold' : 'Helvetica';
}

function isOfficialTaxInvoiceAllowed(mode: PrintableDocumentPayload['complianceMode']): boolean {
  return mode === 'IRD_LIVE' && process.env.COMPLIANCE_IRD_LISTING_APPROVED === 'true';
}

function getComplianceBanner(mode: PrintableDocumentPayload['complianceMode']): {
  label: string;
  bg: string;
  border: string;
  text: string;
} | null {
  if (isOfficialTaxInvoiceAllowed(mode)) return null;
  if (mode === 'DEMO') {
    return {
      label: 'DEMO — NOT A VALID TAX INVOICE',
      bg: '#EFF6FF',
      border: '#BFDBFE',
      text: '#1E40AF',
    };
  }
  return {
    label: 'NON-TAX DOCUMENT — PENDING IRD VERIFICATION',
    bg: '#FEF3C7',
    border: '#FCD34D',
    text: '#92400E',
  };
}

function resolveDocumentHeading(p: PrintableDocumentPayload): string {
  if (p.documentType === 'INVOICE' && isOfficialTaxInvoiceAllowed(p.complianceMode)) {
    return 'TAX INVOICE (कर बीजक)';
  }
  return p.title.toUpperCase();
}

export interface PrintableDocumentPayload {
  documentType: 'INVOICE' | 'QUOTATION' | 'RECEIPT' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
  title: string;
  documentNumber: string;
  complianceMode: 'DEMO' | 'INTERNAL' | 'IRD_LIVE';
  copyLabel: string; // e.g., "ORIGINAL", "COPY OF ORIGINAL (1)"
  numberFormat: NumberGrouping;
  dateAd: string;
  dueDateAd?: string | null;
  referenceLabel?: string | null;
  reason?: string | null;
  seller: {
    name: string;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    pan?: string | null;
  };
  buyer: {
    name: string;
    address?: string | null;
    phone?: string | null;
    pan?: string | null;
  };
  items: Array<{
    title: string;
    description?: string | null;
    unit: string;
    quantityMilli: bigint;
    ratePaisa: bigint;
    discountPaisa: bigint;
    taxClass: string;
    lineTotalPaisa: bigint;
  }>;
  totals: {
    subtotalPaisa: bigint;
    discountPaisa: bigint;
    taxablePaisa: bigint;
    exemptPaisa: bigint;
    vatPaisa: bigint;
    grandTotalPaisa: bigint;
    allocatedPaisa?: bigint;
    balanceDuePaisa?: bigint;
    amountInWords: string;
  };
  notes?: string | null;
  terms?: string | null;
  printTimestampIso: string;
}

function bufferFromDoc(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.end();
  });
}

export async function generateDocumentPdf(
  payload: PrintableDocumentPayload,
  format: 'A4' | 'THERMAL_80MM',
): Promise<Buffer> {
  ensureStdFontsRegistered();
  return format === 'THERMAL_80MM' ? buildThermal80Pdf(payload) : buildA4Pdf(payload);
}

async function buildA4Pdf(p: PrintableDocumentPayload): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
  const hasDevaFont = registerDevanagariFont(doc);
  const f = (text: string | null | undefined, bold = false) => pickFont(text, hasDevaFont, bold);
  const fmt = (v: bigint) => formatNpr(v, { grouping: p.numberFormat });
  const dualDate = formatDualDate(p.dateAd);
  const pageWidth = doc.page.width - 80; // 515.28pt
  const banner = getComplianceBanner(p.complianceMode);
  const heading = resolveDocumentHeading(p);

  // Compliance Banner (strictly preserved until IRD listing approval)
  if (banner) {
    doc
      .rect(40, 32, pageWidth, 24)
      .fill(banner.bg)
      .strokeColor(banner.border)
      .lineWidth(0.75)
      .stroke();
    doc
      .fillColor(banner.text)
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(banner.label, 40, 40, { width: pageWidth, align: 'center' });
    doc.y = 70;
  } else {
    doc.y = 40;
  }

  // Header: Seller Info (left) + Document Meta (right)
  const topY = doc.y;
  doc
    .fillColor('#172B40')
    .font(f(p.seller.name, true))
    .fontSize(18)
    .text(p.seller.name, 40, topY, { width: 300 });

  doc.font(f(p.seller.address, false)).fontSize(9).fillColor('#475569');
  if (p.seller.address) doc.text(p.seller.address, 40);
  if (p.seller.phone || p.seller.email) {
    doc.font('Helvetica').text([p.seller.phone, p.seller.email].filter(Boolean).join('  |  '), 40);
  }
  if (p.seller.pan) {
    doc.font('Helvetica-Bold').text(`PAN / VAT: ${p.seller.pan}`, 40);
  }

  // Right title block
  doc
    .fillColor('#16734D')
    .font(f(heading, true))
    .fontSize(14)
    .text(heading, 330, topY, { width: 225, align: 'right' });
  doc
    .fillColor('#64748B')
    .font('Helvetica-Bold')
    .fontSize(8)
    .text(p.copyLabel, 345, topY + 20, { width: 210, align: 'right' });
  doc
    .fillColor('#172B40')
    .font('Helvetica-Bold')
    .fontSize(10)
    .text(p.documentNumber, 345, topY + 33, { width: 210, align: 'right' });
  doc
    .font('Helvetica')
    .fontSize(8.5)
    .fillColor('#475569')
    .text(`Date (BS): ${dualDate.bs}`, 345, topY + 47, { width: 210, align: 'right' })
    .text(`Date (AD): ${dualDate.ad}`, 345, topY + 59, { width: 210, align: 'right' });
  if (p.dueDateAd) {
    doc.text(`Due Date: ${p.dueDateAd}`, 345, topY + 71, { width: 210, align: 'right' });
  }

  const dividerY = Math.max(doc.y, topY + 86) + 8;
  doc.moveTo(40, dividerY).lineTo(40 + pageWidth, dividerY).strokeColor('#DFE4E8').lineWidth(1).stroke();

  // Buyer Box
  const buyerY = dividerY + 12;
  doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8).text('BILL TO', 40, buyerY);
  doc.fillColor('#172B40').font(f(p.buyer.name, true)).fontSize(11).text(p.buyer.name, 40, buyerY + 12);
  doc.font(f(p.buyer.address, false)).fontSize(9).fillColor('#475569');
  if (p.buyer.address) doc.text(p.buyer.address, 40);
  if (p.buyer.phone) doc.font('Helvetica').text(`Phone: ${p.buyer.phone}`, 40);
  if (p.buyer.pan) doc.font('Helvetica-Bold').text(`PAN / VAT: ${p.buyer.pan}`, 40);

  if (p.referenceLabel || p.reason) {
    const refText = p.reason ?? p.referenceLabel ?? '';
    doc
      .fillColor('#64748B')
      .font('Helvetica-Bold')
      .fontSize(8)
      .text(p.reason ? 'ADJUSTMENT REASON' : 'REFERENCE', 330, buyerY, { width: 225, align: 'right' });
    doc
      .fillColor('#172B40')
      .font(f(refText, false))
      .fontSize(9)
      .text(refText, 330, buyerY + 12, { width: 225, align: 'right' });
  }

  // Table header
  let y = Math.max(doc.y, buyerY + 50) + 16;
  const colX = { idx: 40, desc: 62, qty: 270, rate: 325, disc: 398, total: 460 };
  doc.rect(40, y, pageWidth, 22).fill('#F1F3F5');
  doc.fillColor('#475569').font('Helvetica-Bold').fontSize(8);
  doc.text('#', colX.idx + 4, y + 7, { width: 18 });
  doc.text('ITEM / DESCRIPTION', colX.desc, y + 7, { width: 200 });
  doc.text('QTY', colX.qty, y + 7, { width: 50, align: 'right' });
  doc.text('RATE (NPR)', colX.rate, y + 7, { width: 68, align: 'right' });
  doc.text('DISC', colX.disc, y + 7, { width: 56, align: 'right' });
  doc.text('AMOUNT (NPR)', colX.total, y + 7, { width: 90, align: 'right' });
  y += 26;

  // Table rows
  p.items.forEach((item, i) => {
    const descHeight = item.description ? 11 : 0;
    const rowHeight = Math.max(22, 16 + descHeight);
    if (y + rowHeight > 700) {
      doc.addPage();
      y = 44;
    }

    doc.fillColor('#64748B').font('Helvetica').fontSize(8.5).text(String(i + 1), colX.idx + 4, y + 2, { width: 18 });
    doc.fillColor('#172B40').font(f(item.title, true)).fontSize(9).text(item.title, colX.desc, y + 2, { width: 202 });
    if (item.description) {
      doc
        .fillColor('#64748B')
        .font(f(item.description, false))
        .fontSize(7.5)
        .text(item.description, colX.desc, y + 13, { width: 202 });
    }
    doc
      .fillColor('#172B40')
      .font('Helvetica')
      .fontSize(8.5)
      .text(`${milliToQtyString(item.quantityMilli)} ${item.unit}`, colX.qty - 10, y + 2, {
        width: 60,
        align: 'right',
      })
      .text(fmt(item.ratePaisa), colX.rate, y + 2, { width: 68, align: 'right' })
      .text(item.discountPaisa > 0n ? fmt(item.discountPaisa) : '—', colX.disc, y + 2, {
        width: 56,
        align: 'right',
      })
      .font('Helvetica-Bold')
      .text(fmt(item.lineTotalPaisa), colX.total, y + 2, { width: 90, align: 'right' });

    y += rowHeight + 4;
    doc.moveTo(40, y).lineTo(40 + pageWidth, y).strokeColor('#E6EAEE').lineWidth(0.5).stroke();
    y += 4;
  });

  // Totals block (right) + Amount in words (left)
  const sumTop = y + 12;
  doc
    .fillColor('#64748B')
    .font('Helvetica-Bold')
    .fontSize(8)
    .text('AMOUNT IN WORDS', 40, sumTop);
  doc
    .fillColor('#172B40')
    .font('Helvetica')
    .fontSize(9)
    .text(p.totals.amountInWords, 40, sumTop + 13, { width: 270 });

  if (p.terms) {
    doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8).text('TERMS', 40, sumTop + 48);
    doc.fillColor('#475569').font(f(p.terms, false)).fontSize(8).text(p.terms, 40, sumTop + 60, { width: 270 });
  }
  if (p.notes) {
    doc.fillColor('#64748B').font('Helvetica-Bold').fontSize(8).text('NOTES', 40, sumTop + 86);
    doc.fillColor('#475569').font(f(p.notes, false)).fontSize(8).text(p.notes, 40, sumTop + 98, { width: 270 });
  }

  let sy = sumTop;
  const drawSumRow = (label: string, val: string, opts?: { bold?: boolean; highlight?: boolean; color?: string }) => {
    if (opts?.highlight) {
      doc.rect(330, sy - 3, 225, 22).fill('#EAF5EF');
    }
    doc
      .fillColor(opts?.color ?? (opts?.bold ? '#172B40' : '#475569'))
      .font(opts?.bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(opts?.bold ? 10 : 9)
      .text(label, 336, sy + 1, { width: 118 });
    doc
      .fillColor(opts?.color ?? '#172B40')
      .font(opts?.bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(opts?.bold ? 10 : 9)
      .text(val, 455, sy + 1, { width: 95, align: 'right' });
    sy += opts?.highlight ? 24 : 17;
  };

  drawSumRow('Subtotal', fmt(p.totals.subtotalPaisa));
  if (p.totals.discountPaisa > 0n) {
    drawSumRow('Discount', `-${fmt(p.totals.discountPaisa)}`);
  }
  if (p.totals.taxablePaisa > 0n) {
    drawSumRow('Taxable Amount', fmt(p.totals.taxablePaisa));
  }
  if (p.totals.exemptPaisa > 0n) {
    drawSumRow('Exempt / Non-VAT', fmt(p.totals.exemptPaisa));
  }
  drawSumRow('VAT (13%)', fmt(p.totals.vatPaisa));
  doc.moveTo(330, sy - 1).lineTo(555, sy - 1).strokeColor('#CBD5E1').lineWidth(0.75).stroke();
  sy += 4;
  drawSumRow('Grand Total (NPR)', fmt(p.totals.grandTotalPaisa), { bold: true });
  if (p.totals.allocatedPaisa !== undefined && p.totals.allocatedPaisa > 0n) {
    drawSumRow('Paid / Advances', `-${fmt(p.totals.allocatedPaisa)}`);
  }
  if (p.totals.balanceDuePaisa !== undefined) {
    drawSumRow('Balance Due (NPR)', fmt(p.totals.balanceDuePaisa), {
      bold: true,
      highlight: true,
      color: '#16734D',
    });
  }

  // Footer note & signature
  const footY = Math.max(sy + 40, 745);
  doc.moveTo(40, footY).lineTo(190, footY).strokeColor('#94A3B8').lineWidth(0.6).stroke();
  doc.fillColor('#64748B').font('Helvetica').fontSize(8).text('Authorized Signature', 40, footY + 5, { width: 150 });
  doc
    .fillColor('#94A3B8')
    .fontSize(7)
    .text(
      `Generated by DX Ledger (Print request logged: ${p.printTimestampIso.slice(0, 19).replace('T', ' ')} UTC · Physical output not verified)`,
      200,
      footY + 6,
      { width: 355, align: 'right' },
    );

  return bufferFromDoc(doc);
}

async function buildThermal80Pdf(p: PrintableDocumentPayload): Promise<Buffer> {
  // 80mm thermal paper width = ~226.77pt; compute dynamic height
  const estHeight = Math.max(360, 250 + p.items.length * 30 + (p.notes ? 35 : 0));
  const doc = new PDFDocument({
    size: [226.77, estHeight],
    margin: 12,
    bufferPages: true,
  });
  const hasDevaFont = registerDevanagariFont(doc);
  const f = (text: string | null | undefined, bold = false) => pickFont(text, hasDevaFont, bold);
  const fmt = (v: bigint) => formatNpr(v, { grouping: p.numberFormat });
  const w = 226.77 - 24;
  const dual = formatDualDate(p.dateAd);
  const banner = getComplianceBanner(p.complianceMode);
  const heading = resolveDocumentHeading(p);

  if (banner) {
    doc
      .fillColor(banner.text)
      .font('Helvetica-Bold')
      .fontSize(7)
      .text(banner.label, 12, 12, { width: w, align: 'center' });
    doc.moveDown(0.4);
  }

  doc.fillColor('#172B40').font(f(p.seller.name, true)).fontSize(11).text(p.seller.name, { width: w, align: 'center' });
  doc.font(f(p.seller.address, false)).fontSize(7).fillColor('#475569');
  if (p.seller.address) doc.text(p.seller.address, { width: w, align: 'center' });
  if (p.seller.phone) doc.font('Helvetica').text(`Tel: ${p.seller.phone}`, { width: w, align: 'center' });
  if (p.seller.pan) doc.font('Helvetica').text(`PAN/VAT: ${p.seller.pan}`, { width: w, align: 'center' });

  doc.moveDown(0.5);
  doc.font(f(heading, true)).fontSize(8.5).fillColor('#172B40').text(heading, { width: w, align: 'center' });
  doc.font('Helvetica').fontSize(7).fillColor('#64748B').text(p.copyLabel, { width: w, align: 'center' });

  doc.moveDown(0.4);
  doc.strokeColor('#94A3B8').lineWidth(0.5).moveTo(12, doc.y).lineTo(12 + w, doc.y).stroke();
  doc.moveDown(0.3);

  doc.font('Helvetica').fontSize(7).fillColor('#172B40');
  doc.text(`No: ${p.documentNumber}`, { width: w });
  doc.text(`Date: ${dual.bs} (${dual.ad})`, { width: w });
  doc.font(f(p.buyer.name, false)).text(`Bill To: ${p.buyer.name}`, { width: w });
  if (p.buyer.pan) doc.font('Helvetica').text(`Buyer PAN: ${p.buyer.pan}`, { width: w });

  doc.moveDown(0.3);
  doc.strokeColor('#94A3B8').lineWidth(0.5).moveTo(12, doc.y).lineTo(12 + w, doc.y).stroke();
  doc.moveDown(0.3);

  for (const item of p.items) {
    doc.font(f(item.title, true)).fontSize(7.5).fillColor('#172B40').text(item.title, { width: w });
    const qtyRate = `${milliToQtyString(item.quantityMilli)} ${item.unit} x ${fmt(item.ratePaisa)}`;
    const rowY = doc.y;
    doc.font('Helvetica').fontSize(7).fillColor('#475569').text(qtyRate, 12, rowY, { width: w - 65 });
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#172B40').text(fmt(item.lineTotalPaisa), 12 + w - 65, rowY, {
      width: 65,
      align: 'right',
    });
    doc.moveDown(0.3);
  }

  doc.strokeColor('#94A3B8').lineWidth(0.5).moveTo(12, doc.y).lineTo(12 + w, doc.y).stroke();
  doc.moveDown(0.3);

  const tRow = (label: string, val: string, bold = false) => {
    const ry = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 8.5 : 7).fillColor('#172B40');
    doc.text(label, 12, ry, { width: w - 75 });
    doc.text(val, 12 + w - 75, ry, { width: 75, align: 'right' });
    doc.moveDown(0.15);
  };

  tRow('Subtotal', fmt(p.totals.subtotalPaisa));
  if (p.totals.discountPaisa > 0n) tRow('Discount', `-${fmt(p.totals.discountPaisa)}`);
  tRow('VAT (13%)', fmt(p.totals.vatPaisa));
  tRow('TOTAL (NPR)', fmt(p.totals.grandTotalPaisa), true);
  if (p.totals.allocatedPaisa && p.totals.allocatedPaisa > 0n) {
    tRow('Paid / Adv', `-${fmt(p.totals.allocatedPaisa)}`);
  }
  if (p.totals.balanceDuePaisa !== undefined) {
    tRow('Balance Due', fmt(p.totals.balanceDuePaisa), true);
  }

  doc.moveDown(0.5);
  doc
    .font('Helvetica')
    .fontSize(6.5)
    .fillColor('#64748B')
    .text('Thank you for your business!', { width: w, align: 'center' })
    .text('DX Ledger · System print request logged', { width: w, align: 'center' });

  return bufferFromDoc(doc);
}
