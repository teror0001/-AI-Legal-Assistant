/**
 * Binary export of generated documents to DOCX and PDF.
 *
 *   DOCX uses the `docx` package (fonts carry Cyrillic natively).
 *   PDF uses `pdfkit` with a Unicode TrueType font registered so Cyrillic
 *   renders correctly (Arial on Windows, DejaVu on Linux).
 *
 * Both exporters accept a GeneratedDocument and return a Buffer. A single
 * `exportDocument` helper dispatches by format string.
 */
import fs from 'node:fs';
import {
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import PDFDocument from 'pdfkit';
import type { GeneratedDocument } from './docgen.js';

const FALLBACK_FONT_PATHS = [
  'C:\\Windows\\Fonts\\arial.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
  '/usr/share/fonts/TTF/DejaVuSans.ttf',
  '/Library/Fonts/Arial.ttf',
];

// ---------------------------------------------------------------------------
// DOCX
// ---------------------------------------------------------------------------

/** Render a GeneratedDocument to a .docx Buffer. */
export async function exportDocx(doc: GeneratedDocument): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [new TextRun({ text: doc.title, bold: true })],
    }),
  ];

  for (const clause of doc.clauses) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        children: [new TextRun({ text: clause.heading, bold: true })],
      }),
    );
    for (const paragraph of clause.body.split('\n')) {
      if (paragraph.trim()) {
        children.push(new Paragraph({ children: [new TextRun(paragraph)] }));
      }
    }
  }

  const document = new Document({
    sections: [{ properties: {}, children }],
  });

  const buffer = await Packer.toBuffer(document);
  return buffer;
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

/** Find a usable Unicode TrueType font path for Cyrillic, or null. */
function findFontPath(): string | null {
  for (const p of FALLBACK_FONT_PATHS) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return null;
}

/** Render a GeneratedDocument to a .pdf Buffer. */
export function exportPdf(doc: GeneratedDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const docPdf = new PDFDocument({ size: 'A4', margin: 56, info: { Title: doc.title } });
      const chunks: Buffer[] = [];
      docPdf.on('data', (c: Buffer) => chunks.push(c));
      docPdf.on('end', () => resolve(Buffer.concat(chunks)));
      docPdf.on('error', reject);

      const fontPath = findFontPath();
      if (fontPath) {
        try {
          docPdf.registerFont('Unicode', fontPath);
          docPdf.font('Unicode');
        } catch {
          docPdf.font('Helvetica');
        }
      } else {
        docPdf.font('Helvetica');
      }

      docPdf.fontSize(18).text(doc.title, { align: 'center' });
      docPdf.moveDown(0.5);

      for (const clause of doc.clauses) {
        docPdf.fontSize(13).text(clause.heading);
        docPdf.moveDown(0.2);
        docPdf.fontSize(11);
        for (const paragraph of clause.body.split('\n')) {
          if (paragraph.trim()) docPdf.text(paragraph);
        }
        docPdf.moveDown(0.5);
      }

      docPdf.end();
    } catch (err) {
      reject(err);
    }
  });
}

// ---------------------------------------------------------------------------
// Dispatcher
// ---------------------------------------------------------------------------

/** Export to the requested format (`docx` or `pdf`, case-insensitive). */
export async function exportDocument(doc: GeneratedDocument, fmt = 'docx'): Promise<Buffer> {
  const normalized = fmt.toLowerCase().replace(/^\./, '');
  if (normalized === 'docx') return exportDocx(doc);
  if (normalized === 'pdf') return exportPdf(doc);
  throw new Error(`Неподдерживаемый формат экспорта: ${fmt}. Доступно: docx, pdf`);
}
