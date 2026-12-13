import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { analysis, assistant, chatsApi, feedback } from '../services/endpoints'
import { errorMessage } from '../services/api'
import Disclaimer from '../components/Disclaimer'
import type { AnalysisJob, AskResponse, ChatMessageItem, ChatTurn, SearchFiltersInput } from '../services/types'

const EXAMPLES = [
  'Можно ли расторгнуть договор в одностороннем порядке?',
  'Какие требования к претензии по договору поставки?',
  'Как взыскать неустойку за просрочку оплаты?',
  'Что делать при автоматической пролонгации договора?',
]

interface ChatMessage {
  id: number
  role: 'user' | 'assistant'
  text: string
  result?: AskResponse
  error?: string
}

/** Строка БД -> локальное сообщение (распаковываем JSON результата). */
function rowToChatMessage(row: ChatMessageItem): ChatMessage {
  let result: AskResponse | undefined
  if (row.result) {
    try {
      result = JSON.parse(row.result) as AskResponse
    } catch {
      result = undefined
    }
  }
  return { id: row.id, role: row.role, text: row.text, result }
}

/**
 * Локальным сообщениям (еще не сохранённым / новым) выдаём отрицательные id,
 * чтобы не пересекаться с id сообщений, загруженными из БД.
 */
let nextLocalId = -1

function ScaleIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v18" />
      <path d="M8 21h8" />
      <path d="M5 7h14" />
      <path d="M7 7l-3 6a3.5 3.5 0 0 0 6 0L7 7z" />
      <path d="M17 7l-3 6a3.5 3.5 0 0 0 6 0l-3-6z" />
    </svg>
  )
}

/**
 * Постепенный вывод готового текста (пословно) — имитация стриминга,
 * пока бэкенд отдаёт ответ целиком. По завершении вызывает onDone, после
 * чего родитель рендерит текст сразу целиком.
 */
function Typewriter({
  text,
  onTick,
  onDone,
}: {
  text: string
  onTick?: () => void
  onDone?: () => void
}) {
  const words = useMemo(() => text.split(' '), [text])
  const [count, setCount] = useState(0)
  const doneRef = useRef(false)

  useEffect(() => {
    setCount(0)
    doneRef.current = false
    if (words.length === 0) {
      onDone?.()
      return
    }
    let i = 0
    const timer = setInterval(() => {
      i += 1
      setCount(i)
      if (i >= words.length) {
        clearInterval(timer)
        if (!doneRef.current) {
          doneRef.current = true
          onDone?.()
        }
      }
    }, 22)
    return () => clearInterval(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text])

  useEffect(() => {
    onTick?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count])

  const shown = words.slice(0, count).join(' ')
  return (
    <>
      {shown}
      {count < words.length && <span className="type-cursor">▍</span>}
    </>
  )
}

/**
 * Последовательный вывод нового ответа целиком, сверху вниз:
 * сначала печатаются «Размышления модели», затем — сам ответ.
 * Дисклеймер и источники родитель показывает только после onDone, чтобы
 * ничего не появлялось «раньше своей очереди».
 */
function AnswerFlow({
  result,
  onTick,
  onDone,
}: {
  result: AskResponse
  onTick?: () => void
  onDone?: () => void
}) {
  const [stage, setStage] = useState<'reasoning' | 'answer'>(
    result.reasoning ? 'reasoning' : 'answer',
  )
  const doneRef = useRef(false)

  function finish() {
    if (!doneRef.current) {
      doneRef.current = true
      onDone?.()
    }
  }

  return (
    <>
      {result.reasoning && (
        <div className="thinking">
          <button type="button" className="thinking-toggle" disabled>
            <span className="chevron open">▸</span>
            Размышления модели
          </button>
          <div className="thinking-body">
            {stage === 'reasoning' ? (
              <Typewriter
                text={result.reasoning}
                onTick={onTick}
                onDone={() => setStage('answer')}
              />
            ) : (
              result.reasoning
            )}
          </div>
        </div>
      )}
      {stage === 'answer' && (
        <div className="bubble">
          <Typewriter text={result.answer} onTick={onTick} onDone={finish} />
        </div>
      )}
    </>
  )
}

export default function Assistant() {
  const { chatId } = useParams<{ chatId: string }>()
  const navigate = useNavigate()
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [loadingChat, setLoadingChat] = useState(false)
  const [question, setQuestion] = useState('')
  const [topK, setTopK] = useState(5)
  const [busy, setBusy] = useState(false)
  const [showFilters, setShowFilters] = useState(false)
  const [docType, setDocType] = useState<'' | 'law' | 'case'>('')
  const [court, setCourt] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [includeRepealed, setIncludeRepealed] = useState(false)
  /** Анализ практики (FR-04): job по id сообщения ассистента. */
  const [analyses, setAnalyses] = useState<Record<number, AnalysisJob>>({})
  const [analysisBusy, setAnalysisBusy] = useState<number | null>(null)
  /** Оценки ответов (FR-08): useful | not_useful | null. */
  const [ratings, setRatings] = useState<Record<number, 'useful' | 'not_useful'>>({})
  const [thinkingOpen, setThinkingOpen] = useState<Record<number, boolean>>({})
  /** Ответы, которые уже «допечатались» — рендерим их сразу целиком. */
  const [printed, setPrinted] = useState<Record<number, boolean>>({})

  async function onRate(messageId: number, useful: boolean) {
    try {
      await feedback.rate('assistant', `msg-${messageId}`, useful)
      setRatings((prev) => ({ ...prev, [messageId]: useful ? 'useful' : 'not_useful' }))
    } catch {
      // оценка не критична — молча пропускаем
    }
  }

  function currentFilters(): SearchFiltersInput | undefined {
    if (!showFilters) return undefined
    return {
      type: docType || null,
      court: court.trim() || null,
      date_from: dateFrom || null,
      date_to: dateTo || null,
      include_repealed: includeRepealed,
    }
  }
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  /** Пропускаем перезагрузку сообщений сразу после создания чата (optimistic UI). */
  const skipNextLoadRef = useRef(false)

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [])

  useEffect(() => {
    scrollToBottom()
  }, [messages, busy, scrollToBottom])

  // Загружаем сообщения открытого чата.
  useEffect(() => {
    if (!chatId) {
      setMessages([])
      setAnalyses({})
      setRatings({})
      return
    }
    if (skipNextLoadRef.current) {
      skipNextLoadRef.current = false
      return
    }
    let cancelled = false
    setLoadingChat(true)
    chatsApi
      .get(Number(chatId))
      .then(({ messages: rows }) => {
        if (cancelled) return
        const loaded = rows.map(rowToChatMessage)
        setMessages(loaded)
        // Исторические сообщения показываем сразу целиком, без анимации печати.
        setPrinted((prev) => {
          const next = { ...prev }
          for (const m of loaded) {
            if (m.role === 'assistant') next[m.id] = true
          }
          return next
        })
        setAnalyses({})
        setRatings({})
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if ((err as { response?: { status?: number } }).response?.status === 404) {
          navigate('/assistant', { replace: true })
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingChat(false)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatId])

  async function ask(q: string) {
    const text = q.trim()
    if (!text || busy) return
    setQuestion('')
    setBusy(true)

    // Первое сообщение без открытого чата — создаём чат и переходим в него.
    let activeChatId = chatId ? Number(chatId) : null
    if (activeChatId === null) {
      try {
        const chat = await chatsApi.create(text.length > 60 ? `${text.slice(0, 60)}…` : text)
        activeChatId = chat.id
        skipNextLoadRef.current = true
        navigate(`/assistant/${chat.id}`, { replace: true })
      } catch {
        // сохранение чата не критично — общаемся без него
      }
    }

    const userMsg: ChatMessage = { id: nextLocalId--, role: 'user', text }
    const assistantId = nextLocalId--
    setMessages((prev) => [
      ...prev,
      userMsg,
      { id: assistantId, role: 'assistant', text: '', result: undefined },
    ])
    if (activeChatId !== null) {
      chatsApi.appendMessage(activeChatId, { role: 'user', text }).catch(() => undefined)
    }

    try {
      // Контекст диалога для классификатора: последние сообщения (до 2-х реплик).
      const history: ChatTurn[] = messages
        .slice(-4)
        .filter((m) => m.text.trim().length > 0)
        .map((m) => ({ role: m.role, content: m.text.slice(0, 2000) }))
      const res = await assistant.ask(text, topK, currentFilters(), history)
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, result: res, text: res.answer } : m)),
      )
      if (activeChatId !== null) {
        chatsApi
          .appendMessage(activeChatId, {
            role: 'assistant',
            text: res.answer,
            result: JSON.stringify(res),
          })
          .catch(() => undefined)
      }
    } catch (err) {
      const msg = errorMessage(err, 'Не удалось получить ответ')
      setMessages((prev) =>
        prev.map((m) => (m.id === assistantId ? { ...m, error: msg } : m)),
      )
      if (activeChatId !== null) {
        chatsApi.appendMessage(activeChatId, { role: 'assistant', text: msg }).catch(() => undefined)
      }
    } finally {
      setBusy(false)
      textareaRef.current?.focus()
    }
  }

  /** Запуск асинхронного анализа судебной практики по вопросу сообщения. */
  async function startAnalysis(messageId: number, questionText: string) {
    if (analysisBusy !== null) return
    setAnalysisBusy(messageId)
    try {
      const { job_id: jobId } = await analysis.createPractice(questionText, currentFilters())
      const job = await analysis.poll(jobId)
      setAnalyses((prev) => ({ ...prev, [messageId]: job }))
    } catch (err) {
      setAnalyses((prev) => ({
        ...prev,
        [messageId]: {
          id: '', type: 'practice_analysis', status: 'failed', progress: 0,
          error: errorMessage(err, 'Не удалось выполнить анализ'),
          created_at: '', finished_at: null, result: null,
        },
      }))
    } finally {
      setAnalysisBusy(null)
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void ask(question)
    }
  }

  return (
    <div className="chat-page">
      <div className="chat-scroll" ref={scrollRef}>
        {loadingChat ? (
          <div className="chat-empty">
            <span className="spinner" />
          </div>
        ) : messages.length === 0 ? (
          <div className="chat-empty">
            <div className="logo">
              <ScaleIcon />
            </div>
            <h1>Правовой ассистент</h1>
            <p>
              Задайте вопрос по российскому праву. Ответы формируются на основе
              корпуса нормативных актов и судебной практики — каждый снабжается
              проверяемыми ссылками на первоисточники.
            </p>
            <div className="chips">
              {EXAMPLES.map((q) => (
                <button key={q} type="button" className="chip" onClick={() => void ask(q)}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) =>
            m.role === 'user' ? (
              <div key={m.id} className="msg msg-user">
                <div className="body">
                  <div className="bubble">{m.text}</div>
                </div>
              </div>
            ) : (
              <div key={m.id} className="msg msg-assistant">
                <div className="avatar">AI</div>
                <div className="body">
                  {m.error ? (
                    <div className="alert alert-error" style={{ marginBottom: 0 }}>
                      {m.error}
                    </div>
                  ) : !m.result ? (
                    <div className="bubble muted">
                      <span className="spinner" style={{ marginRight: 8, verticalAlign: -3 }} />
                      Ищу по корпусу и формирую ответ…
                    </div>
                  ) : m.result.kind === 'meta' || m.result.kind === 'offtopic' ? (
                    <div className="bubble">{m.result.answer}</div>
                  ) : !printed[m.id] ? (
                    <AnswerFlow
                      result={m.result}
                      onTick={scrollToBottom}
                      onDone={() => {
                        setPrinted((p) => ({ ...p, [m.id]: true }))
                        setThinkingOpen((p) => ({ ...p, [m.id]: true }))
                      }}
                    />
                  ) : (
                    <>
                      {m.result.reasoning && (
                        <div className="thinking">
                          <button
                            type="button"
                            className="thinking-toggle"
                            onClick={() =>
                              setThinkingOpen((prev) => ({ ...prev, [m.id]: !prev[m.id] }))
                            }
                          >
                            <span className={`chevron ${thinkingOpen[m.id] ? 'open' : ''}`}>▸</span>
                            Размышления модели
                          </button>
                          {thinkingOpen[m.id] && (
                            <div className="thinking-body">{m.result.reasoning}</div>
                          )}
                        </div>
                      )}
                      <div className="bubble">{m.result.answer}</div>
                      <Disclaimer />
                      {m.result.sources.length > 0 && (
                        <>
                          <h3 style={{ margin: '12px 0 4px' }}>
                            Источники ({m.result.sources.length})
                          </h3>
                          {m.result.sources.map((s) => (
                            <div key={s.id} className="citation">
                              <div className="c-title">
                                {s.citation}
                                <span className="muted" style={{ fontWeight: 400 }}>
                                  {' '}
                                  · релевантность {s.score.toFixed(2)}
                                </span>
                                {s.status === 'repealed' && (
                                  <span className="badge badge-high">утратившая силу</span>
                                )}
                              </div>
                              {(s.court || s.date) && (
                                <div className="c-meta muted">
                                  {s.court && <span>{s.court}</span>}
                                  {s.court && s.date && <span> · </span>}
                                  {s.date && <span>{s.date}</span>}
                                </div>
                              )}
                              {s.url && (
                                <div className="c-meta">
                                  <a href={s.url} target="_blank" rel="noreferrer">
                                    Первоисточник ↗
                                  </a>
                                </div>
                              )}
                              {s.snippet && <div className="c-snippet">{s.snippet}</div>}
                            </div>
                          ))}
                        </>
                      )}
                      <div className="row" style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className={`rate-btn ${ratings[m.id] === 'useful' ? 'active' : ''}`}
                          disabled={ratings[m.id] !== undefined}
                          onClick={() => void onRate(m.id, true)}
                          title="Ответ полезен"
                        >
                          👍 Полезно
                        </button>
                        <button
                          type="button"
                          className={`rate-btn ${ratings[m.id] === 'not_useful' ? 'active' : ''}`}
                          disabled={ratings[m.id] !== undefined}
                          onClick={() => void onRate(m.id, false)}
                          title="Ответ не полезен"
                        >
                          👎 Не полезно
                        </button>
                        {ratings[m.id] && <span className="muted" style={{ fontSize: 12 }}>Спасибо за оценку</span>}
                      </div>
                      {m.result.sources.some((s) => s.type === 'case') && !analyses[m.id] && (
                        <div style={{ marginTop: 10 }}>
                          <button
                            type="button"
                            className="filter-toggle"
                            disabled={analysisBusy !== null}
                            onClick={() => void startAnalysis(m.id, m.result!.question)}
                          >
                            {analysisBusy === m.id ? (
                              <>
                                <span className="spinner" style={{ marginRight: 6 }} />
                                Формирую заключение…
                              </>
                            ) : (
                              'Анализировать практику по делам'
                            )}
                          </button>
                        </div>
                      )}
                      {analyses[m.id] && (
                        <AnalysisCard
                          job={analyses[m.id]}
                          onExport={(format) => void analysis.download(analyses[m.id].id, format)}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            ),
          )
        )}
      </div>

      <div className="composer">
        <div className="composer-inner">
          <textarea
            ref={textareaRef}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Спросите о правах, договорах, судах… (Enter — отправить, Shift+Enter — новая строка)"
            rows={1}
            autoFocus
          />
          <div className="composer-bar">
            <select
              value={topK}
              onChange={(e) => setTopK(Number(e.target.value))}
              style={{ width: 'auto', padding: '5px 10px', fontSize: 13 }}
              title="Глубина поиска по корпусу"
            >
              {[3, 5, 8, 10].map((n) => (
                <option key={n} value={n}>
                  {n} источников
                </option>
              ))}
            </select>
            <button
              type="button"
              className={showFilters ? 'filter-toggle active' : 'filter-toggle'}
              onClick={() => setShowFilters((v) => !v)}
              title="Фильтры поиска (суд, вид документа, период)"
            >
              ⚙ Фильтры
            </button>
            <div className="spacer" />
            <span className="hint">Ответ сопровождается ссылками на первоисточники</span>
            <button type="button" disabled={busy || !question.trim()} onClick={() => void ask(question)}>
              {busy ? <span className="spinner" /> : 'Отправить'}
            </button>
          </div>
          {showFilters && (
            <div className="filter-panel">
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as '' | 'law' | 'case')}
                title="Вид документа"
              >
                <option value="">Все документы</option>
                <option value="law">Нормативные акты</option>
                <option value="case">Судебная практика</option>
              </select>
              <input
                type="text"
                value={court}
                onChange={(e) => setCourt(e.target.value)}
                placeholder="Суд (например, Верховный Суд РФ)"
                title="Фильтр по суду"
              />
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                title="Дата с"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                title="Дата по"
              />
              <label className="filter-check">
                <input
                  type="checkbox"
                  checked={includeRepealed}
                  onChange={(e) => setIncludeRepealed(e.target.checked)}
                />
                включать утратившие силу
              </label>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/** Карточка результата анализа практики (FR-04): выжимки, расхождения, экспорт. */
function AnalysisCard({ job, onExport }: { job: AnalysisJob; onExport: (format: 'docx' | 'pdf') => void }) {
  if (job.status === 'failed') {
    return (
      <div className="alert alert-error" style={{ marginTop: 10, marginBottom: 0 }}>
        {job.error ?? 'Анализ не выполнен'}
      </div>
    )
  }
  if (job.status !== 'succeeded' || !job.result) {
    return (
      <div className="analysis-card" style={{ marginTop: 10 }}>
        <div className="progress">
          <div className="progress-bar" style={{ width: `${job.progress}%` }} />
        </div>
        <span className="muted">Анализ практики… {job.progress}%</span>
      </div>
    )
  }
  const r = job.result
  return (
    <div className="analysis-card">
      <div className="row" style={{ marginBottom: 6 }}>
        <h3 style={{ margin: 0 }}>Аналитическое заключение</h3>
        <div className="spacer" />
        <button type="button" className="filter-toggle" onClick={() => onExport('docx')}>
          Экспорт DOCX
        </button>
        <button type="button" className="filter-toggle" onClick={() => onExport('pdf')}>
          Экспорт PDF
        </button>
      </div>
      {r.cases.map((c) => (
        <div key={c.id} className="citation">
          <div className="c-title">
            {c.citation}
            {c.higher_court && <span className="badge badge-low">высший суд</span>}
          </div>
          <div className="c-meta muted">
            {c.court && <span>{c.court}</span>}
            {c.court && c.date && <span> · </span>}
            {c.date && <span>{c.date}</span>}
          </div>
          <div className="c-snippet">
            <b>Позиция:</b> {c.position}
          </div>
          <div className="c-snippet">
            <b>Обстоятельства:</b> {c.circumstances}
          </div>
          <div className="c-snippet">
            <b>Вывод:</b> {c.conclusion}
          </div>
          <div className="c-meta">
            <a href={c.url} target="_blank" rel="noreferrer">
              Первоисточник ↗
            </a>
          </div>
        </div>
      ))}
      {r.divergences.map((d, i) => (
        <div key={i} className="citation">
          <div className="c-title">{d.topic}</div>
          {d.positions.map((p, j) => (
            <div key={j} className="c-snippet">
              <b>{p.court}:</b> {p.position} <span className="muted">({p.citation})</span>
            </div>
          ))}
          {d.higher_court_position && (
            <div className="c-snippet">
              <b>Позиция высших судов:</b> {d.higher_court_position}
            </div>
          )}
        </div>
      ))}
      <div className="bubble" style={{ marginTop: 8 }}>
        <b>Итоговое заключение.</b> {r.conclusion}
      </div>
      <Disclaimer />
    </div>
  )
}
