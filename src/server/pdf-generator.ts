import PDFDocument from 'pdfkit';
import { formatNaira, formatWatDateTime } from './nigerian-utils.ts';

export function buildReceiptPdfBuffer(
  tx: {
    reference: string;
    category: string;
    network_or_biller: string;
    plan_name: string;
    recipient: string;
    amount_charged: number;
    status: string;
    token_or_pin_delivered?: string | null;
    provider_reference?: string | null;
    created_at: string;
  },
  userName: string
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 28 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Emerald Header Banner
    doc.rect(0, 0, doc.page.width, 86).fill('#0b5d3b');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text('ABU datasub', 28, 24);
    doc
      .fillColor('#d4a017')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text('OFFICIAL TRANSACTION RECEIPT', 28, 52);

    doc
      .fillColor('#ffffff')
      .font('Helvetica')
      .fontSize(9)
      .text(formatWatDateTime(tx.created_at), doc.page.width - 190, 30, { width: 162, align: 'right' });

    // Status Pill Box
    const isSuccess = tx.status === 'SUCCESS';
    const badgeColor = isSuccess ? '#147a50' : tx.status === 'FAILED_REFUNDED' ? '#b91c1c' : '#b45309';
    doc.roundedRect(28, 106, doc.page.width - 56, 56, 8).fill('#eef5f1');
    doc.fillColor('#5b6e64').font('Helvetica').fontSize(9).text('Amount Paid', 42, 116);
    doc
      .fillColor('#1c2822')
      .font('Helvetica-Bold')
      .fontSize(20)
      .text(formatNaira(tx.amount_charged), 42, 130);

    doc
      .roundedRect(doc.page.width - 146, 118, 104, 28, 6)
      .fill(badgeColor);
    doc
      .fillColor('#ffffff')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(tx.status.replace('_', ' '), doc.page.width - 146, 127, { width: 104, align: 'center' });

    // Token / ePIN Callout Box if present
    let y = 180;
    if (tx.token_or_pin_delivered) {
      doc.roundedRect(28, y, doc.page.width - 56, 58, 8).lineWidth(1.5).strokeColor('#d4a017').fillAndStroke('#fffbeb', '#d4a017');
      doc.fillColor('#92400e').font('Helvetica-Bold').fontSize(9).text('DELIVERED TOKEN / ePIN', 42, y + 10);
      doc
        .fillColor('#1c2822')
        .font('Courier-Bold')
        .fontSize(15)
        .text(tx.token_or_pin_delivered, 42, y + 26, { width: doc.page.width - 84 });
      y += 74;
    }

    // Details Table
    const rows: Array<[string, string]> = [
      ['Transaction Reference', tx.reference],
      ['Customer / Account', userName],
      ['Service Category', tx.category],
      ['Network / Biller', tx.network_or_biller],
      ['Plan / Bouquet', tx.plan_name],
      ['Recipient / Meter / IUC', tx.recipient],
      ['Gateway Ref', tx.provider_reference || 'N/A'],
      ['Timestamp (WAT)', formatWatDateTime(tx.created_at)],
    ];

    for (const [label, val] of rows) {
      doc.fillColor('#5b6e64').font('Helvetica').fontSize(9).text(label, 28, y);
      doc
        .fillColor('#1c2822')
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .text(val, 150, y, { width: doc.page.width - 178, align: 'right' });
      y += 20;
      doc
        .moveTo(28, y - 5)
        .lineTo(doc.page.width - 28, y - 5)
        .lineWidth(0.5)
        .strokeColor('#dce7e0')
        .stroke();
    }

    // Footer
    doc
      .fillColor('#5b6e64')
      .font('Helvetica')
      .fontSize(8)
      .text(
        'Powered by ABU datasub · Automated Instant VTU & Utility Settlement · support@abudatasub.ng',
        28,
        doc.page.height - 42,
        { width: doc.page.width - 56, align: 'center' }
      );

    doc.end();
  });
}

export function buildEpinSheetPdfBuffer(batch: {
  business_name: string;
  network: string;
  denomination: number;
  quantity: number;
  transaction_ref: string;
  pins: Array<{ pin: string; serial: string; ussd: string }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // A4 Page: 595.28 x 841.89 pts. Fit 4 columns x 10 rows = 40 ePINs per page!
    const doc = new PDFDocument({ size: 'A4', margin: 20 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const perPage = 40;
    const cols = 4;
    const rows = 10;
    const marginX = 20;
    const headerH = 44;
    const footerH = 20;
    const gapX = 6;
    const gapY = 5;
    const usableW = doc.page.width - marginX * 2;
    const usableH = doc.page.height - headerH - footerH - 20;
    const cellW = (usableW - gapX * (cols - 1)) / cols;
    const cellH = (usableH - gapY * (rows - 1)) / rows;

    const totalPages = Math.max(1, Math.ceil(batch.pins.length / perPage));

    for (let page = 0; page < totalPages; page++) {
      if (page > 0) doc.addPage();

      // Reseller Branded Header
      doc.rect(marginX, 14, usableW, 28).fill('#0b5d3b');
      doc
        .fillColor('#ffffff')
        .font('Helvetica-Bold')
        .fontSize(11)
        .text(`${batch.business_name.toUpperCase()} — ${batch.network} ${formatNaira(batch.denomination)} RECHARGE ePINs`, marginX + 10, 22);
      doc
        .fillColor('#d4a017')
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(`Ref: ${batch.transaction_ref} · Page ${page + 1}/${totalPages}`, marginX, 23, {
          width: usableW - 10,
          align: 'right',
        });

      const slice = batch.pins.slice(page * perPage, (page + 1) * perPage);
      slice.forEach((item, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x = marginX + col * (cellW + gapX);
        const y = headerH + 6 + row * (cellH + gapY);

        doc.roundedRect(x, y, cellW, cellH, 3).lineWidth(0.6).strokeColor('#0b5d3b').stroke();
        doc.rect(x, y, cellW, 13).fill('#eef5f1');

        doc
          .fillColor('#0b5d3b')
          .font('Helvetica-Bold')
          .fontSize(6.5)
          .text(batch.business_name.slice(0, 14), x + 4, y + 3.5);
        doc
          .fillColor('#1c2822')
          .font('Helvetica-Bold')
          .fontSize(7)
          .text(`${batch.network} ₦${batch.denomination}`, x, y + 3.5, { width: cellW - 4, align: 'right' });

        doc
          .fillColor('#1c2822')
          .font('Courier-Bold')
          .fontSize(8)
          .text(item.pin, x + 4, y + 18, { width: cellW - 8, align: 'center' });

        doc
          .fillColor('#5b6e64')
          .font('Helvetica')
          .fontSize(5.5)
          .text(`S/N: ${item.serial}`, x + 4, y + 33);
        doc
          .fillColor('#0b5d3b')
          .font('Helvetica-Bold')
          .fontSize(5.5)
          .text('Load: *311*PIN#', x + 4, y + 42);
      });

      doc
        .fillColor('#5b6e64')
        .font('Helvetica')
        .fontSize(7)
        .text('ABU datasub Print-Ready A4 40-Up Voucher Sheet · Keep PINs secure until sold.', marginX, doc.page.height - 16, {
          width: usableW,
          align: 'center',
        });
    }

    doc.end();
  });
}
