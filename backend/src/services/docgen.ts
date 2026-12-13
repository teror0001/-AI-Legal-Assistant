/**
 * Template-based document generation.
 *
 * Produces structured document text (not a binary format) for the three
 * business document types the MVP supports:
 *
 *   contract_issuance -> договор возмездного оказания услуг
 *   tender            -> тендерная заявка
 *   legal_agreement   -> соглашение о расторжении / мировое соглашение
 *
 * Generation is deterministic and works fully offline.
 */

export interface GeneratedClause {
  heading: string;
  body: string;
}

export interface GeneratedDocument {
  documentType: string;
  title: string;
  clauses: GeneratedClause[];
  metadata: Record<string, string>;
}

/** Render the document as human readable plain text. */
export function toPlainText(doc: GeneratedDocument): string {
  const lines: string[] = [doc.title.toUpperCase(), '='.repeat(doc.title.length), ''];
  for (const clause of doc.clauses) {
    lines.push(clause.heading);
    lines.push(clause.body);
    lines.push('');
  }
  return lines.join('\n').replace(/\s+$/, '') + '\n';
}

/** Normalise an optional user-supplied value into a safe string. */
function clean(value: unknown): string {
  if (value === undefined || value === null) return '—';
  const text = String(value).replace(/\s+/g, ' ').trim();
  return text || '—';
}

/** Format an amount field: append ruble sign if purely numeric. */
function fmtAmount(value: unknown): string {
  const text = clean(value);
  if (/^[\d\s.,]+$/.test(text)) return `${text} руб.`;
  return text;
}

function today(): string {
  const d = new Date();
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}.${mm}.${yyyy}`;
}

type Generator = (data: Record<string, unknown>) => GeneratedDocument;

const generateContractIssuance: Generator = (data) => {
  const partyA = clean(data.party_a);
  const partyB = clean(data.party_b);
  const subject = clean(data.subject);
  const amount = fmtAmount(data.amount);
  const term = clean(data.term);

  return {
    documentType: 'contract_issuance',
    title: 'Договор возмездного оказания услуг',
    metadata: { дата: today(), тип: 'Договор' },
    clauses: [
      {
        heading: '1. Стороны договора',
        body:
          `Заказчик: ${partyA}.\nИсполнитель: ${partyB}.\nСовместно именуемые «Стороны».`,
      },
      {
        heading: '2. Предмет договора',
        body:
          `Исполнитель обязуется по заданию Заказчика оказать услуги: ${subject}. ` +
          'Заказчик обязуется принять и оплатить оказанные услуги.',
      },
      {
        heading: '3. Стоимость и порядок расчётов',
        body:
          `Стоимость услуг составляет ${amount}. ` +
          'Оплата производится в течение 10 (десяти) рабочих дней с момента ' +
          'подписания акта оказанных услуг.',
      },
      {
        heading: '4. Срок действия',
        body: `Договор вступает в силу с момента подписания и действует ${term}.`,
      },
      {
        heading: '5. Ответственность Сторон',
        body:
          'Стороны несут ответственность за неисполнение или ненадлежащее исполнение ' +
          'обязательств в соответствии с законодательством Российской Федерации.',
      },
      {
        heading: '6. Заключительные положения',
        body:
          'Настоящий договор составлен в двух экземплярах, имеющих равную ' +
          `юридическую силу.\nДата: ${today()}.\n` +
          `${partyA} ______________________\n${partyB} ______________________`,
      },
    ],
  };
};

const generateTender: Generator = (data) => {
  const organizer = clean(data.organizer);
  const participant = clean(data.participant);
  const subject = clean(data.subject);
  const price = fmtAmount(data.price);
  const term = clean(data.term);

  return {
    documentType: 'tender',
    title: 'Тендерная заявка',
    metadata: { дата: today(), тип: 'Заявка' },
    clauses: [
      { heading: '1. Сведения об участнике', body: `Участник: ${participant}.` },
      {
        heading: '2. Сведения о закупке',
        body: `Заказчик (организатор): ${organizer}.\nОбъект закупки: ${subject}.`,
      },
      { heading: '3. Предложение по цене', body: `Предлагаемая цена контракта: ${price}.` },
      { heading: '4. Срок исполнения', body: `Срок исполнения обязательств: ${term}.` },
      {
        heading: '5. Подтверждение соответствия',
        body:
          'Участник подтверждает соответствие требованиям документации и ' +
          'предоставляет все необходимые документы в составе тендерной заявки.',
      },
      { heading: '6. Реквизиты и подпись', body: `Дата: ${today()}.\n${participant} ______________________` },
    ],
  };
};

const generateLegalAgreement: Generator = (data) => {
  const partyA = clean(data.party_a);
  const partyB = clean(data.party_b);
  const subject = clean(data.subject);
  const term = clean(data.term);

  return {
    documentType: 'legal_agreement',
    title: 'Соглашение Сторон',
    metadata: { дата: today(), тип: 'Соглашение' },
    clauses: [
      {
        heading: '1. Стороны',
        body: `${partyA} и ${partyB}, совместно именуемые «Стороны».`,
      },
      {
        heading: '2. Предмет соглашения',
        body: `Стороны договорились урегулировать следующий вопрос: ${subject}.`,
      },
      {
        heading: '3. Условия урегулирования',
        body:
          'Стороны пришли к соглашению о следующих условиях урегулирования ' +
          `спорных отношений: ${term}.`,
      },
      {
        heading: '4. Заключительные положения',
        body:
          'Настоящее соглашение вступает в силу с момента подписания и ' +
          'составлено в двух экземплярах, имеющих равную юридическую силу.\n' +
          `Дата: ${today()}.\n` +
          `${partyA} ______________________\n${partyB} ______________________`,
      },
    ],
  };
};

const GENERATORS: Record<string, Generator> = {
  contract_issuance: generateContractIssuance,
  tender: generateTender,
  legal_agreement: generateLegalAgreement,
};

/**
 * Generate a structured document for the given type.
 *
 * Throws for an unsupported document type.
 */
export function generateDocument(
  documentType: string,
  data: Record<string, unknown>,
): GeneratedDocument {
  const generator = GENERATORS[documentType];
  if (!generator) {
    const supported = Object.keys(GENERATORS).sort().join(', ');
    throw new Error(`Неподдерживаемый тип документа: ${documentType}. Доступно: ${supported}`);
  }
  return generator(data);
}

/**
 * Reconstruct a GeneratedDocument from its plain-text form.
 *
 * Inverse of toPlainText; used to re-export a saved document (whose clauses were
 * flattened to text on storage) back to DOCX/PDF without regenerating it.
 */
export function parsePlainText(text: string): GeneratedDocument {
  const lines = (text ?? '').split(/\r?\n/);
  let idx = 0;
  while (idx < lines.length && !lines[idx].trim()) idx++;
  const title = idx < lines.length ? lines[idx].trim() : 'Документ';
  idx++;
  if (idx < lines.length && /^\s*=+\s*$/.test(lines[idx])) idx++;

  const clauses: GeneratedClause[] = [];
  let block: string[] = [];

  const flush = () => {
    if (block.length) {
      const heading = block[0].trim();
      const body = block.slice(1).join('\n').trim();
      if (heading) clauses.push({ heading, body });
      block = [];
    }
  };

  for (const line of lines.slice(idx)) {
    if (line.trim() === '') flush();
    else block.push(line);
  }
  flush();

  return { documentType: 'saved', title, clauses, metadata: {} };
}
