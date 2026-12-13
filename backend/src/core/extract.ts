/**
 * Text extraction from uploaded contract bytes.
 *
 * Supports plain text, DOCX (mammoth) and PDF (pdf-parse). Any other format
 * falls back to a best-effort UTF-8 decode so analysis never crashes. Kept
 * dependency-light and fully offline.
 */

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function isDocx(filename: string, mime: string): boolean {
  return filename.toLowerCase().endsWith('.docx') || mime === DOCX_MIME;
}

function isPdf(filename: string, mime: string): boolean {
  return filename.toLowerCase().endsWith('.pdf') || mime === 'application/pdf';
}

/** Extract readable text from uploaded bytes based on name/MIME type. */
export async function extractText(
  filename: string,
  mime: string,
  data: Buffer,
): Promise<string> {
  if (isDocx(filename, mime)) {
    try {
      const mammoth = (await import('mammoth')).default;
      const result = await mammoth.extractRawText({ buffer: data });
      return result.value;
    } catch {
      // fall through to text decode
    }
  }

  if (isPdf(filename, mime)) {
    try {
      const pdfParse = (await import('pdf-parse')).default;
      const parsed = await pdfParse(data);
      return parsed.text ?? '';
    } catch {
      // fall through to text decode
    }
  }

  // Fallback: treat as text (txt / unknown).
  return data.toString('utf-8');
}
