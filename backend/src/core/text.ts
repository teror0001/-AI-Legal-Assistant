/**
 * Text utilities: tokenization and snippet extraction for RAG.
 *
 * Russian-friendly tokenizer: lowercases, splits on non-word characters, drops a
 * small set of stopwords. No external dependencies so the retriever works fully
 * offline (MVP requirement: no network needed to search the bundled corpus).
 */

// Лёгкий список стоп-слов для русского языка (достаточно для лексического скоринга).
export const STOPWORDS: ReadonlySet<string> = new Set([
  'и', 'в', 'во', 'не', 'что', 'он', 'на', 'я', 'с', 'со', 'как', 'а',
  'то', 'все', 'она', 'так', 'его', 'но', 'да', 'ты', 'к', 'у', 'же',
  'вы', 'за', 'бы', 'по', 'только', 'ее', 'мне', 'было', 'вот', 'от',
  'меня', 'еще', 'нет', 'о', 'из', 'ему', 'теперь', 'когда', 'даже',
  'ну', 'вдруг', 'ли', 'если', 'уже', 'или', 'ни', 'быть', 'был',
  'него', 'до', 'вас', 'нибудь', 'опять', 'уж', 'вам', 'ведь', 'там',
  'потом', 'себя', 'ничего', 'ей', 'может', 'они', 'тут', 'где', 'есть',
  'надо', 'ней', 'для', 'мы', 'тебя', 'их', 'чем', 'была', 'сам', 'чтоб',
  'без', 'будто', 'чего', 'раз', 'тоже', 'себе', 'под', 'будет', 'ж',
  'тогда', 'кто', 'этот', 'того', 'потому', 'этого', 'какой', 'совсем',
  'ним', 'здесь', 'этом', 'один', 'почти', 'мой', 'тем', 'чтобы', 'нее',
  'какие', 'самого', 'нам', 'кроме', 'буду', 'ваш', 'данный', 'либо',
]);

const TOKEN_RE = /[a-zA-Zа-яА-ЯёЁ0-9]+/g;

/**
 * Консервативный стеммер русских словоформ: срезает окончания/суффиксы,
 * не затрагивая корень. Лексический поиск без него ломается о словоформы
 * («неустойка» не находит «неустойку»). Минимальная длина остатка — 3
 * символа, два прохода максимум. Детерминирован, без внешних зависимостей.
 */
const STEM_SUFFIXES = [
  // причастия и отглагольные формы
  'ующего', 'ющего', 'ющему', 'ующий', 'ающий', 'яющий', 'ющими', 'ющая',
  'ющее', 'ющие', 'ающая', 'яющая', 'ующая', 'вший', 'вшие', 'вшего',
  // падежные окончания прилагательных и существительных
  'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие',
  'ой', 'ый', 'ий', 'ую', 'юю', 'ых', 'их', 'им', 'ым', 'ем', 'ом',
  'иях', 'иям', 'ию', 'ия', 'ами', 'ями', 'ах', 'ях', 'ам', 'ям', 'ов', 'ев', 'ей',
  // субстантивные суффиксы
  'ость', 'остей', 'остям', 'остью', 'ости',
  'ения', 'ением', 'ению', 'ении', 'ение', 'енья', 'енью',
  // глагольные формы
  'овать', 'евать', 'ывать', 'ивать', 'ать', 'ять', 'еть', 'ыть', 'ить', 'уть', 'оть',
  'лась', 'лись', 'лось', 'тся', 'ться', 'лся',
  'ете', 'ешь', 'ут', 'ют', 'ет', 'ит', 'ем', 'им',
  'ла', 'ло', 'ли', 'йте',
  // короткие падежные окончания
  'у', 'ю', 'а', 'я', 'о', 'е', 'ы', 'и', 'ь',
];

export function stem(token: string): string {
  // Короткие, числовые и латинские токены не трогаем.
  if (token.length < 4 || !/[а-я]/.test(token)) return token;
  let current = token;
  // Два прохода: «отказал» -> «отказа» -> «отказ».
  for (let pass = 0; pass < 2; pass++) {
    let stripped = false;
    for (const suffix of STEM_SUFFIXES) {
      if (current.length - suffix.length >= 3 && current.endsWith(suffix)) {
        current = current.slice(0, current.length - suffix.length);
        stripped = true;
        break;
      }
    }
    if (!stripped) break;
  }
  return current;
}

/** Split text into lowercase word tokens (Cyrillic + Latin + digits). */
export function tokenize(text: string, removeStopwords = true, stemWords = true): string[] {
  if (!text) return [];
  let tokens: string[] = (text.toLowerCase().replace(/ё/g, 'е').match(TOKEN_RE) ?? []);
  if (removeStopwords) {
    tokens = tokens.filter((t) => !STOPWORDS.has(t));
  }
  if (stemWords) {
    tokens = tokens.map(stem);
  }
  return tokens;
}

/** Collapse whitespace — used for clean snippets in citations. */
export function normalize(text: string): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * Return the sentence window from `text` with the most query-token hits.
 *
 * Falls back to the beginning of the text when nothing matches or the text is
 * very short. Kept deterministic so tests are stable.
 */
export function bestSnippet(
  text: string,
  queryTokens: Iterable<string>,
  maxLen = 240,
): string {
  const norm = normalize(text);
  if (!norm) return '';

  // Split into rough sentences on ., !, ? and ; while keeping it simple.
  const sentences = norm.split(/(?<=[.!?;])\s+/);
  if (sentences.length === 0) return norm.slice(0, maxLen);

  const query = new Set<string>(queryTokens);
  let bestIdx = 0;
  let bestScore = -1;
  for (let idx = 0; idx < sentences.length; idx++) {
    const sTokens = new Set(tokenize(sentences[idx], false));
    let score = 0;
    for (const t of sTokens) if (query.has(t)) score++;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  // Build a window of up to 2 consecutive sentences around the best one.
  const start = Math.max(0, bestIdx - 1);
  const end = Math.min(sentences.length, bestIdx + 2);
  let snippet = sentences.slice(start, end).join(' ');
  if (snippet.length > maxLen) {
    snippet = snippet.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
  }
  return snippet;
}
