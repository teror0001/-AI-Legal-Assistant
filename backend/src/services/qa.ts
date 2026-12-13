/**
 * Question-answering service: intent classification + RAG retrieval + LLM
 * composition + citations.
 *
 * Every question first goes through a lightweight classifier that splits it
 * into one of four categories:
 *   - meta     — greeting / questions about the assistant itself / what it can
 *                do: answered instantly from a canned template (no LLM, no RAG);
 *   - legal    — a legal question: answered by the RAG pipeline as before;
 *   - adjacent — a partially legal question: answered by RAG, focused on the
 *                legal aspect only;
 *   - offtopic — outside the assistant's competence: a polite refusal with a
 *                bridge back to legal topics, no RAG, no fabricated citations.
 *
 * If the classifier is unavailable (LLM down / stub mode), it fails open and
 * treats the question as 'legal' — the service stays usable.
 *
 * Guarantees the README requirement that every grounded answer is accompanied
 * by a minimum of two verifiable source references. If the corpus yields
 * fewer than two relevant fragments, the answer explicitly states that
 * grounding is insufficient rather than fabricating citations.
 */
import { buildContextBlock, completeWithFallback, getLLMProvider } from './llm.js';
import { getRetriever, type BM25Retriever, type RetrievedChunk, type SearchFilters } from './rag.js';
import { tokenize } from '../core/text.js';

const MIN_CITATIONS = 2;

/**
 * Минимальный абсолютный BM25-скор фрагмента, чтобы считать его релевантным.
 * Запросы без общих лемм с документом получают нулевой скор и до этого порога
 * просто не доходят; значение подобрано замером на корпусе (релевантные
 * совпадения дают скоры ~1+, случайные пересечения стоп-слов — < 0.5).
 */
export const RELEVANCE_FLOOR = 0.5;
/** Фрагменты, отстающие от лучшего более чем в 3 раза, отбрасываем. */
const RELATIVE_CUTOFF = 1 / 3;

/**
 * Отсечь нерелевантные фрагменты после поиска: по абсолютному полу и по
 * относительному отставанию от лучшего скора. Вход считается отсортированным
 * по убыванию скора.
 */
export function filterRelevant(chunks: RetrievedChunk[]): RetrievedChunk[] {
  if (chunks.length === 0) return chunks;
  const best = chunks[0].score;
  return chunks.filter((c) => c.score >= RELEVANCE_FLOOR && c.score >= best * RELATIVE_CUTOFF);
}

/** Тип обращения пользователя (классификатор до RAG). */
export type QuestionKind = 'legal' | 'adjacent' | 'meta' | 'offtopic';

/** Одно сообщение диалога, передаётся классификатору для контекста. */
export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** Функция классификации вопроса. Переопределяется в тестах. */
export type QuestionClassifier = (question: string, history: ChatTurn[]) => Promise<QuestionKind>;

/** Приветствия/прощания — короткие фразы без правового содержания. */
const GREETING_RE =
  /^(привет|здравствуй(те)?|добрый\s+(день|вечер)|доброе\s+утро|доброй\s+ночи|(до\s+)?свидания|пока|спасибо|благодарю|hello|hi|hey)[!.\s?]*$/i;
/** Вопросы о самом ассистенте. */
const ABOUT_ASSISTANT_RE =
  /(кто\s+ты|что\s+ты\s+(такое|умеешь|можешь)|чем\s+ты\s+можешь\s+помочь|как\s+тебя\s+зовут|расскажи\s+(о\s+себе|про\s+себя)|what\s+are\s+you)/i;

/**
 * Дешёвая эвристика для очевидных случаев — до обращения к LLM. В офлайне
 * (stub-режим, нет ключа) каждое «привет» иначе улетало бы в RAG и тратило
 * квоту. Возвращает null, когда уверенности нет — решение за LLM-классификатором.
 */
export function heuristicKind(question: string): QuestionKind | null {
  const q = question.trim();
  if (ABOUT_ASSISTANT_RE.test(q)) return 'meta';
  if (GREETING_RE.test(q)) return 'meta';
  return null;
}

const SYSTEM_PROMPT =
  'Ты — юридический ассистент по законодательству РФ. Отвечай строго на основе ' +
  'предоставленного контекста из правовых норм и судебной практики. Не додумывай ' +
  'факты. Всегда ссылайся на конкретные нормы. Если контекста недостаточно — ' +
  'честно об этом скажи. Отвечай на русском языке.\n' +
  'Формат вывода: сначала изложи краткое рассуждение (2–4 предложения: как ты ' +
  'понял вопрос и какие нормы из контекста ключевые), затем отдельной строкой ' +
  'выведи ===ОТВЕТ=== и после неё сам ответ со ссылками на нормы.';

/** Маркер, отделяющий рассуждение модели от собственно ответа. */
export const ANSWER_MARKER = '===ОТВЕТ===';

/**
 * Разделить сырой вывод модели на рассуждение и ответ.
 * Если маркера нет — весь текст считается ответом, рассуждение пустое.
 */
export function splitReasoning(raw: string): { reasoning: string; answer: string } {
  const idx = raw.indexOf(ANSWER_MARKER);
  if (idx === -1) return { reasoning: '', answer: raw.trim() };
  const reasoning = raw.slice(0, idx).trim();
  const answer = raw.slice(idx + ANSWER_MARKER.length).trim();
  return { reasoning, answer };
}

/**
 * Детерминированный «trace» поиска для режимов, где модель не вернула
 * собственное рассуждение (stub-режим, провайдер проигнорировал формат):
 * классификация вопроса, ключевые слова, фильтры и выбранные источники.
 */
function buildSearchTrace(
  question: string,
  kind: QuestionKind,
  filters: SearchFilters | undefined,
  chunks: RetrievedChunk[],
  totalDocs: number,
  grounded: boolean,
): string {
  const lines: string[] = [];
  lines.push(
    kind === 'adjacent'
      ? 'Классифицировал вопрос как частично юридический — отвечаю на его правовой аспект.'
      : 'Классифицировал вопрос как юридический.',
  );
  const keywords = tokenize(question, true, false).slice(0, 8);
  if (keywords.length > 0) lines.push(`Ключевые слова запроса: ${keywords.join(', ')}.`);
  if (filters && Object.keys(filters).length > 0) {
    const parts: string[] = [];
    if (filters.type) parts.push(`тип: ${filters.type === 'law' ? 'нормативные акты' : 'судебная практика'}`);
    if (filters.court) parts.push(`суд: ${filters.court}`);
    if (filters.dateFrom || filters.dateTo) parts.push(`период: ${filters.dateFrom ?? '…'} — ${filters.dateTo ?? '…'}`);
    if (parts.length > 0) lines.push(`Применил фильтры: ${parts.join('; ')}.`);
  }
  lines.push(`Нашёл ${chunks.length} из ${totalDocs} документов корпуса.`);
  chunks.slice(0, 5).forEach((c, i) => {
    lines.push(`${i + 1}. ${c.citation} — релевантность ${c.score.toFixed(2)}`);
  });
  lines.push(
    grounded
      ? 'Источников достаточно — формирую ответ на их основе.'
      : 'Релевантных источников меньше двух — ответ может быть неточным.',
  );
  return lines.join('\n');
}

const ADJACENT_NOTE =
  'Обрати внимание: вопрос пользователя частично не юридический. ' +
  'Ответь на его правовой аспект; не юридическую часть кратко отметь как вне твоей компетенции.';

const CLASSIFIER_SYSTEM_PROMPT =
  'Ты — классификатор обращений к юридическому ассистенту по законодательству РФ. ' +
  'Определи тип ПОСЛЕДНЕГО сообщения пользователя. Ответь строго одним JSON-объектом ' +
  'вида {"kind":"..."} без каких-либо пояснений. Категории:\n' +
  '- "meta" — приветствие, прощание или вопросы о самом ассистенте ' +
  '(кто ты, что умеешь, чем можешь помочь, как тебя зовут);\n' +
  '- "legal" — вопрос по законодательству РФ (права, договоры, суды, налоги, кадры, ' +
  'госзакупки и любые темы, где есть нормы права);\n' +
  '- "adjacent" — вопрос частично юридический: правовой аспект есть, но не только он ' +
  '(бытовая ситуация, где важна юридическая сторона);\n' +
  '- "offtopic" — вопрос вне компетенции без правового аспекта (кухня, погода, ' +
  'развлечения, программирование и т.п.).';

/** Ответ на приветствие и вопросы «кто ты / что ты умеешь» — без LLM и RAG. */
const META_ANSWER =
  'Здравствуйте! Я — ИИ-ассистент для юристов и бизнеса по законодательству РФ.\n\n' +
  'Вот что я умею:\n' +
  '• Отвечать на юридические вопросы — каждый ответ подкрепляется ссылками на нормы закона и судебную практику;\n' +
  '• Проверять договоры — нахожу рисковые условия и предлагаю безопасные формулировки;\n' +
  '• Анализировать судебную практику — выявляю позиции судов и расхождения в практике;\n' +
  '• Составлять проекты документов по шаблонам — заявки, договоры, претензии;\n' +
  '• Сохранять историю обращений — вы всегда можете вернуться к прошлым консультациям.\n\n' +
  'Задайте вопрос, например: «Можно ли расторгнуть договор в одностороннем порядке?» ' +
  'или «Как взыскать неустойку за просрочку оплаты?»';

/** Вежливый отказ с мостиком обратно к юридической тематике. */
const OFFTOPIC_ANSWER =
  'Я — юридический ассистент по законодательству РФ, поэтому отвечаю только на ' +
  'вопросы, связанные с правом: договоры, суды, налоги, кадры, госзакупки и другие ' +
  'темы, где есть нормы права.\n\n' +
  'Если в вашем вопросе есть юридический аспект — сформулируйте его, и я помогу. ' +
  'Например: «Как грамотно оформить отношения с подрядчиком?», «Какие риски в этой ситуации?», ' +
  '«Что говорит закон о…?»';

function parseKind(raw: string): QuestionKind | null {
  const match = /"kind"\s*:\s*"(legal|adjacent|meta|offtopic)"/.exec(raw);
  return match ? (match[1] as QuestionKind) : null;
}

/** Классификатор по умолчанию: дешёвая эвристика, затем один лёгкий вызов LLM. */
export const llmClassifier: QuestionClassifier = async (question, history) => {
  // Очевидные приветствия/вопросы о себе — без LLM, работает и офлайн.
  const heuristic = heuristicKind(question);
  if (heuristic) return heuristic;

  const turns = history
    .slice(-5)
    .map((t) => `${t.role === 'user' ? 'Пользователь' : 'Ассистент'}: ${t.content}`)
    .join('\n');
  const userPrompt =
    'История диалога (может быть пустой):\n' +
    (turns || '(пусто)') +
    '\n\nПоследнее сообщение пользователя:\n' +
    question +
    '\n\nКлассифицируй последнее сообщение.';
  try {
    const provider = getLLMProvider([]);
    const raw = await provider.complete(CLASSIFIER_SYSTEM_PROMPT, userPrompt);
    return parseKind(raw) ?? 'legal';
  } catch {
    return 'legal';
  }
};

export interface QAResult {
  question: string;
  answer: string;
  reasoning: string;
  citations: string[];
  sources: RetrievedChunk[];
  grounded: boolean;
  provider: string;
  kind: QuestionKind;
}

export class QAService {
  private retriever?: BM25Retriever;
  private classifier: QuestionClassifier;

  constructor(retriever?: BM25Retriever, classifier: QuestionClassifier = llmClassifier) {
    this.retriever = retriever;
    this.classifier = classifier;
  }

  /** Resolved per request so periodic corpus refreshes take effect. */
  private getRetriever(): BM25Retriever {
    return this.retriever ?? getRetriever();
  }

  async answer(
    question: string,
    topK = 5,
    filters?: SearchFilters,
    history: ChatTurn[] = [],
  ): Promise<QAResult> {
    const q = (question ?? '').trim();
    if (!q) throw new Error('Вопрос не может быть пустым');

    // Fail-open (решение по дизайну): классификатор недоступен — вопрос
    // уходит в RAG как раньше, сервис остаётся работоспособным.
    let kind: QuestionKind;
    try {
      kind = await this.classifier(q, history);
    } catch {
      kind = 'legal';
    }

    // meta: мгновенный шаблонный ответ, без LLM и RAG.
    if (kind === 'meta') {
      return {
        question: q,
        answer: META_ANSWER,
        reasoning: '',
        citations: [],
        sources: [],
        grounded: false,
        provider: 'template',
        kind,
      };
    }

    // offtopic: вежливый отказ, без RAG и без выдуманных ссылок.
    if (kind === 'offtopic') {
      return {
        question: q,
        answer: OFFTOPIC_ANSWER,
        reasoning: '',
        citations: [],
        sources: [],
        grounded: false,
        provider: 'classifier',
        kind,
      };
    }

    const retrieved = this.getRetriever().search(q, topK, 0, filters);
    const chunks = filterRelevant(retrieved);
    const grounded = chunks.length >= MIN_CITATIONS;

    const context = buildContextBlock(chunks);
    const userPrompt =
      `Вопрос пользователя:\n${q}\n\n` +
      `Контекст (правовые нормы и практика):\n${context}\n\n` +
      (kind === 'adjacent' ? ADJACENT_NOTE + '\n\n' : '') +
      'Сформулируй ответ со ссылками на нормы из контекста.';

    const { text: generated, provider } = await completeWithFallback(chunks, SYSTEM_PROMPT, userPrompt);

    // Рассуждение модели отделяем от ответа; если модель не вернула его
    // (stub-режим или провайдер проигнорировал формат) — показываем trace поиска.
    const parsed = splitReasoning(generated);
    let answer = parsed.answer;
    let reasoning = parsed.reasoning;
    if (!reasoning) {
      reasoning = buildSearchTrace(
        q,
        kind,
        filters,
        chunks,
        this.getRetriever().documents.length,
        grounded,
      );
    }

    const citations = chunks.slice(0, topK).map((c) => c.citation);

    // Источники НЕ дублируем в теле ответа — клиент рендерит их
    // отдельным блоком из поля sources.
    return {
      question: q,
      answer,
      reasoning,
      citations,
      sources: chunks.slice(0, topK),
      grounded,
      provider,
      kind,
    };
  }
}
