import { useCallback, useEffect, useState } from 'react'
import { documents } from '../services/endpoints'
import { errorMessage } from '../services/api'
import Disclaimer from '../components/Disclaimer'
import type { GeneratedDocument, SavedDocument } from '../services/types'

interface FieldDef {
  key: string
  label: string
  placeholder?: string
  required?: boolean
}

interface DocTypeCfg {
  label: string
  desc: string
  fields: FieldDef[]
}

const DOC_TYPES: Record<string, DocTypeCfg> = {
  contract_issuance: {
    label: 'Договор оказания услуг',
    desc: 'Возмездное оказание услуг: стороны, предмет, стоимость, сроки, ответственность.',
    fields: [
      { key: 'party_a', label: 'Заказчик', required: true },
      { key: 'party_b', label: 'Исполнитель', required: true },
      { key: 'subject', label: 'Предмет (какие услуги)', required: true },
      { key: 'amount', label: 'Стоимость услуг', placeholder: 'например: 150 000' },
      { key: 'term', label: 'Срок действия', placeholder: 'например: до 31.12.2026' },
    ],
  },
  tender: {
    label: 'Тендерная заявка',
    desc: 'Заявка на участие в закупке: организатор, объект, цена и срок исполнения.',
    fields: [
      { key: 'organizer', label: 'Организатор закупки', required: true },
      { key: 'participant', label: 'Участник', required: true },
      { key: 'subject', label: 'Объект закупки', required: true },
      { key: 'price', label: 'Предлагаемая цена', placeholder: 'например: 2 500 000' },
      { key: 'term', label: 'Срок исполнения', placeholder: 'например: 90 дней' },
    ],
  },
  legal_agreement: {
    label: 'Соглашение сторон',
    desc: 'Мировое соглашение или соглашение о расторжении: стороны и условия урегулирования.',
    fields: [
      { key: 'party_a', label: 'Сторона А', required: true },
      { key: 'party_b', label: 'Сторона Б', required: true },
      { key: 'subject', label: 'Предмет соглашения', required: true },
      { key: 'term', label: 'Условия урегулирования', placeholder: 'например: возврат аванса в течение 10 дней' },
    ],
  },
}

const STATUS_LABELS: Record<string, string> = {
  draft: 'черновик',
  reviewed: 'на проверке',
  approved: 'утверждён',
}

type Step = 'type' | 'form' | 'result'

function PenIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </svg>
  )
}

function GavelIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 13l-7.5 7.5a2.1 2.1 0 0 1-3-3L11 10" />
      <path d="M16 16l6-6" />
      <path d="M8 8l6-6" />
      <path d="M9 7l8 8" />
      <path d="M21 11l-8-8" />
    </svg>
  )
}

function HandshakeIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 17l2 2a1 1 0 0 0 3-3" />
      <path d="M14 14l2.5 2.5a1 1 0 0 0 3-3l-3.9-3.9a2 2 0 0 0-2.8 0l-.8.8a2 2 0 0 1-2.8 0L3 6" />
      <path d="M21 6l-6.6 6.6" />
      <path d="M3 12l4.3 4.3a2 2 0 0 0 2.8 0l.8-.8" />
    </svg>
  )
}

const TYPE_ICONS: Record<string, () => JSX.Element> = {
  contract_issuance: PenIcon,
  tender: GavelIcon,
  legal_agreement: HandshakeIcon,
}

interface EditableDoc {
  id: number
  title: string
  content: string
}

const STEPS: { key: Step; label: string }[] = [
  { key: 'type', label: 'Тип документа' },
  { key: 'form', label: 'Данные' },
  { key: 'result', label: 'Результат' },
]

export default function Documents() {
  const [step, setStep] = useState<Step>('type')
  const [docType, setDocType] = useState<string | null>(null)
  const [form, setForm] = useState<Record<string, string>>({})
  const [generated, setGenerated] = useState<GeneratedDocument | null>(null)
  const [savedList, setSavedList] = useState<SavedDocument[]>([])
  const [editing, setEditing] = useState<EditableDoc | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  const loadSaved = useCallback(async () => {
    try {
      setSavedList(await documents.list())
    } catch (err) {
      setError(errorMessage(err, 'Не удалось загрузить документы'))
    }
  }, [])

  useEffect(() => {
    void loadSaved()
  }, [loadSaved])

  function chooseType(key: string) {
    setDocType(key)
    setForm({})
    setGenerated(null)
    setStep('form')
  }

  function resetWizard() {
    setDocType(null)
    setForm({})
    setGenerated(null)
    setStep('type')
  }

  async function onGenerate(e: React.FormEvent) {
    e.preventDefault()
    if (!docType) return
    setError('')
    setNotice('')
    setBusy(true)
    try {
      const res = await documents.generate(docType, form, true)
      setGenerated(res)
      setStep('result')
      setNotice(
        res.saved_id
          ? 'Документ сгенерирован и сохранён в вашем кабинете.'
          : 'Документ сгенерирован (без сохранения).',
      )
      await loadSaved()
    } catch (err) {
      setError(errorMessage(err, 'Не удалось сгенерировать документ'))
    } finally {
      setBusy(false)
    }
  }

  async function openSaved(doc: SavedDocument) {
    setError('')
    try {
      const full = await documents.get(doc.id)
      setEditing({ id: full.id, title: full.title, content: full.content })
      setGenerated(null)
      setStep('result')
    } catch (err) {
      setError(errorMessage(err, 'Не удалось открыть документ'))
    }
  }

  async function saveEdit() {
    if (!editing) return
    setError('')
    setBusy(true)
    try {
      await documents.update(editing.id, { title: editing.title, content: editing.content })
      setNotice('Изменения сохранены.')
      setEditing(null)
      await loadSaved()
    } catch (err) {
      setError(errorMessage(err, 'Не удалось сохранить изменения'))
    } finally {
      setBusy(false)
    }
  }

  async function removeSaved(doc: SavedDocument) {
    if (!window.confirm(`Удалить документ «${doc.title}»?`)) return
    setError('')
    try {
      await documents.remove(doc.id)
      if (editing?.id === doc.id) setEditing(null)
      await loadSaved()
    } catch (err) {
      setError(errorMessage(err, 'Не удалось удалить документ'))
    }
  }

  async function download(id: number, format: 'docx' | 'pdf', title: string) {
    setError('')
    try {
      await documents.download(id, format, title)
    } catch (err) {
      setError(errorMessage(err, 'Ошибка экспорта'))
    }
  }

  const stepIndex = STEPS.findIndex((s) => s.key === step)
  const cfg = docType ? DOC_TYPES[docType] : null

  return (
    <div className="content content-wide">
      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <div className="panel">
        <div className="stepper">
          {STEPS.map((s, i) => (
            <div key={s.key} style={{ display: 'contents' }}>
              {i > 0 && <div className="step-line" />}
              <div className={`step ${i === stepIndex ? 'active' : ''} ${i < stepIndex ? 'done' : ''}`}>
                <span className="n">{i < stepIndex ? '✓' : i + 1}</span>
                {s.label}
              </div>
            </div>
          ))}
        </div>

        {step === 'type' && (
          <div>
            <h2 style={{ marginTop: 0 }}>Что будем создавать?</h2>
            <div className="type-grid">
              {Object.entries(DOC_TYPES).map(([key, c]) => {
                const Icon = TYPE_ICONS[key] ?? PenIcon
                return (
                  <button key={key} type="button" className="type-card" onClick={() => chooseType(key)}>
                    <div className="t-icon">
                      <Icon />
                    </div>
                    <div className="t-name">{c.label}</div>
                    <div className="t-desc">{c.desc}</div>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {step === 'form' && cfg && (
          <div>
            <div className="row" style={{ marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>{cfg.label}</h2>
              <div className="spacer" />
              <button type="button" className="btn-ghost btn-sm" onClick={() => setStep('type')}>
                ← Изменить тип
              </button>
            </div>
            <form onSubmit={onGenerate}>
              <div className="form-row">
                {cfg.fields.map((f) => (
                  <div className="field" key={f.key}>
                    <label htmlFor={`f-${f.key}`}>
                      {f.label}
                      {f.required ? ' *' : ''}
                    </label>
                    <input
                      id={`f-${f.key}`}
                      value={form[f.key] ?? ''}
                      placeholder={f.placeholder}
                      required={f.required}
                      onChange={(e) => setForm((prev) => ({ ...prev, [f.key]: e.target.value }))}
                    />
                  </div>
                ))}
              </div>
              <button type="submit" disabled={busy}>
                {busy && <span className="spinner" />} Сгенерировать документ
              </button>
            </form>
          </div>
        )}

        {step === 'result' && generated && (
          <div>
            <div className="row" style={{ marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>{generated.title}</h2>
              <div className="spacer" />
              {generated.saved_id && (
                <>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void download(generated.saved_id!, 'docx', generated.title)}
                  >
                    DOCX
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void download(generated.saved_id!, 'pdf', generated.title)}
                  >
                    PDF
                  </button>
                </>
              )}
              <button type="button" className="btn-ghost btn-sm" onClick={resetWizard}>
                Новый документ
              </button>
            </div>
            {generated.outdated_warnings && generated.outdated_warnings.length > 0 && (
              <div className="alert alert-error" style={{ marginBottom: 12 }}>
                <b>Внимание: обнаружены ссылки на утратившие силу нормы.</b>
                <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                  {generated.outdated_warnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="doc-preview">
              {generated.clauses.map((c) => (
                <div key={c.heading} className="clause">
                  <h4>{c.heading}</h4>
                  <p>{c.body}</p>
                </div>
              ))}
            </div>
            <Disclaimer />
          </div>
        )}

        {step === 'result' && !generated && editing && (
          <div>
            <div className="row" style={{ marginBottom: 14 }}>
              <h2 style={{ margin: 0 }}>Редактирование: {editing.title}</h2>
              <div className="spacer" />
              <button type="button" className="btn-ghost btn-sm" onClick={resetWizard}>
                Новый документ
              </button>
            </div>
            <div className="field">
              <label htmlFor="edit-title">Название</label>
              <input
                id="edit-title"
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="edit-content">Текст документа</label>
              <textarea
                id="edit-content"
                style={{ minHeight: 260, fontFamily: 'Consolas, monospace', fontSize: 13 }}
                value={editing.content}
                onChange={(e) => setEditing({ ...editing, content: e.target.value })}
              />
            </div>
            <div className="row">
              <button type="button" disabled={busy} onClick={() => void saveEdit()}>
                {busy && <span className="spinner" />} Сохранить изменения
              </button>
              <div className="spacer" />
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void download(editing.id, 'docx', editing.title)}
              >
                Экспорт DOCX
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void download(editing.id, 'pdf', editing.title)}
              >
                Экспорт PDF
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="panel">
        <h2>Сохранённые документы</h2>
        {savedList.length === 0 ? (
          <div className="empty">Пока нет сохранённых документов — создайте первый выше.</div>
        ) : (
          <div className="list">
            {savedList.map((doc) => (
              <div key={doc.id} className="list-item">
                <div>
                  <div style={{ fontWeight: 600 }}>{doc.title}</div>
                  <div className="meta">
                    {DOC_TYPES[doc.document_type]?.label ?? doc.document_type} ·{' '}
                    {STATUS_LABELS[doc.status] ?? doc.status} ·{' '}
                    {new Date(doc.created_at).toLocaleString('ru-RU')}
                  </div>
                </div>
                <div className="actions">
                  <button type="button" className="btn-ghost btn-sm" onClick={() => void openSaved(doc)}>
                    Открыть
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void download(doc.id, 'docx', doc.title)}
                  >
                    DOCX
                  </button>
                  <button
                    type="button"
                    className="btn-secondary btn-sm"
                    onClick={() => void download(doc.id, 'pdf', doc.title)}
                  >
                    PDF
                  </button>
                  <button type="button" className="btn-danger btn-sm" onClick={() => void removeSaved(doc)}>
                    Удалить
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
