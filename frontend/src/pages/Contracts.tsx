import { useCallback, useEffect, useRef, useState } from 'react'
import { contractsApi, templates, upload } from '../services/endpoints'
import { errorMessage } from '../services/api'
import Disclaimer from '../components/Disclaimer'
import type { RiskReport, Template, UploadedContract } from '../services/types'

const SEVERITY_LABELS: Record<string, string> = {
  high: 'высокий',
  medium: 'средний',
  low: 'низкий',
  info: 'информация',
}

const RISK_LABELS: Record<string, string> = {
  low: 'низкий риск',
  medium: 'средний риск',
  high: 'высокий риск',
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'ожидает проверки',
  checking: 'проверяется',
  done: 'проверен',
  error: 'ошибка',
}

const ACCEPT = '.txt,.pdf,.doc,.docx,.xml,.csv'

function UploadIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="M17 8l-5-5-5 5" />
      <path d="M12 3v12" />
    </svg>
  )
}

export default function Contracts() {
  const [title, setTitle] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [over, setOver] = useState(false)
  const [list, setList] = useState<UploadedContract[]>([])
  const [report, setReport] = useState<(RiskReport & { contractTitle?: string; uploadId?: number }) | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tplList, setTplList] = useState<Template[]>([])
  const [tplId, setTplId] = useState<number | ''>('')
  const [compareFindings, setCompareFindings] = useState<{ title: string; recommendation: string; severity: string }[] | null>(null)
  const [compareBusy, setCompareBusy] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const loadList = useCallback(async () => {
    try {
      setList(await upload.list())
    } catch (err) {
      setError(errorMessage(err, 'Не удалось загрузить список договоров'))
    }
  }, [])

  useEffect(() => {
    void loadList()
    templates
      .list()
      .then((tpls) => {
        setTplList(tpls)
        if (tpls.length > 0) setTplId(tpls[0].id)
      })
      .catch(() => undefined)
  }, [loadList])

  async function onCompare() {
    if (!report?.uploadId || tplId === '') return
    setCompareBusy(true)
    setError('')
    try {
      const res = await contractsApi.compareWithTemplate(report.uploadId, Number(tplId))
      setCompareFindings(res.findings)
    } catch (err) {
      setError(errorMessage(err, 'Не удалось выполнить сверку с шаблоном'))
    } finally {
      setCompareBusy(false)
    }
  }

  function pickFile(next: File | null) {
    setFile(next)
    if (next && !title.trim()) setTitle(next.name.replace(/\.[^.]+$/, ''))
  }

  async function doUpload(target?: File | null) {
    const f = target ?? file
    if (!f || busy) return
    setError('')
    setBusy(true)
    try {
      await upload.create(title.trim() || f.name, f)
      setTitle('')
      setFile(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
      await loadList()
    } catch (err) {
      setError(errorMessage(err, 'Не удалось загрузить файл'))
    } finally {
      setBusy(false)
    }
  }

  async function onUpload(e: React.FormEvent) {
    e.preventDefault()
    await doUpload()
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setOver(false)
    const dropped = e.dataTransfer.files?.[0]
    if (dropped) void doUpload(dropped)
  }

  async function onAnalyze(contract: UploadedContract) {
    setError('')
    setBusy(true)
    setReport(null)
    try {
      const res = await upload.analyze(contract.id)
      setReport({ ...res, contractTitle: contract.title, uploadId: contract.id })
      setCompareFindings(null)
      await loadList()
    } catch (err) {
      setError(errorMessage(err, 'Не удалось проанализировать договор'))
    } finally {
      setBusy(false)
    }
  }

  const selectedName = file ? `${file.name} · ${(file.size / 1024).toFixed(1)} КБ` : null

  return (
    <div className="content">
      {error && <div className="alert alert-error">{error}</div>}

      <div className="panel">
        <h2>Проверка договора на риски</h2>
        <p className="muted" style={{ marginTop: 0 }}>
          Перетащите договор в область ниже или выберите файл — сервис извлечёт
          текст и проверит его по типовым рискам: одностороннее изменение условий,
          автопролонгация, неустойки, сроки и др.
        </p>
        <form onSubmit={onUpload}>
          <div
            className={`dropzone ${over ? 'over' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault()
              setOver(true)
            }}
            onDragLeave={() => setOver(false)}
            onDrop={onDrop}
          >
            <div className="dz-icon">
              <UploadIcon />
            </div>
            <div className="dz-title">
              {selectedName ?? 'Перетащите файл сюда или нажмите для выбора'}
            </div>
            <div className="dz-sub">PDF, DOCX, DOC, TXT, XML, CSV · до 20 МБ</div>
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPT}
              onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="form-row" style={{ marginTop: 14 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="contract-title">Название договора</label>
              <input
                id="contract-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="например: Договор поставки № 15 с ООО Ромашка"
              />
            </div>
            <div className="field" style={{ marginBottom: 0, alignSelf: 'end' }}>
              <button type="submit" disabled={busy || !file} style={{ width: '100%' }}>
                {busy && <span className="spinner" />} Загрузить договор
              </button>
            </div>
          </div>
        </form>
      </div>

      <div className="panel">
        <h2>Загруженные договоры</h2>
        {list.length === 0 ? (
          <div className="empty">Договоры пока не загружались.</div>
        ) : (
          <div className="list">
            {list.map((c) => (
              <div key={c.id} className="list-item">
                <div>
                  <div style={{ fontWeight: 600 }}>{c.title}</div>
                  <div className="meta">
                    {c.file_name} · {(c.file_size / 1024).toFixed(1)} КБ ·{' '}
                    <span
                      className={`badge ${
                        c.status === 'done' ? 'badge-low' : c.status === 'error' ? 'badge-high' : 'badge-neutral'
                      }`}
                    >
                      {STATUS_LABELS[c.status] ?? c.status}
                    </span>{' '}
                    · {new Date(c.created_at).toLocaleString('ru-RU')}
                  </div>
                </div>
                <div className="actions">
                  <button
                    type="button"
                    className="btn-sm"
                    disabled={busy}
                    onClick={() => void onAnalyze(c)}
                  >
                    {busy ? <span className="spinner" /> : 'Анализировать'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {report && (
        <div className="panel">
          <h2>Отчёт по рискам{report.contractTitle ? `: ${report.contractTitle}` : ''}</h2>
          <div className="report-head">
            <div className={`score-box ${report.risk_level}`}>
              <span className="val">{report.score}</span>
              <span className="of">из 100</span>
            </div>
            <div>
              <div className="row" style={{ marginBottom: 6 }}>
                <span className={`badge badge-${report.risk_level}`} style={{ fontSize: 13 }}>
                  {RISK_LABELS[report.risk_level] ?? report.risk_level}
                </span>
              </div>
              <div className="muted">{report.summary}</div>
            </div>
          </div>

          <div className="filter-panel" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className="filter-toggle"
              disabled={!report.uploadId}
              onClick={() => void contractsApi.downloadCheck(report.uploadId!, 'pdf', report.contractTitle ?? 'check')}
            >
              Экспорт протокола (PDF)
            </button>
            <button
              type="button"
              className="filter-toggle"
              disabled={!report.uploadId}
              onClick={() => void contractsApi.downloadCheck(report.uploadId!, 'docx', report.contractTitle ?? 'check')}
            >
              Экспорт протокола (DOCX)
            </button>
            <div className="spacer" />
            <select value={tplId} onChange={(e) => setTplId(e.target.value === '' ? '' : Number(e.target.value))}>
              {tplList.length === 0 && <option value="">Нет шаблонов</option>}
              {tplList.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="filter-toggle"
              disabled={!report.uploadId || tplId === '' || compareBusy}
              onClick={() => void onCompare()}
            >
              {compareBusy ? 'Сверка…' : 'Сверить с шаблоном'}
            </button>
          </div>

          {compareFindings && (
            <div style={{ marginBottom: 12 }}>
              {compareFindings.length === 0 ? (
                <div className="alert alert-success" style={{ marginBottom: 0 }}>
                  Структура договора соответствует выбранному шаблону.
                </div>
              ) : (
                <div className="list">
                  {compareFindings.map((f, i) => (
                    <div key={i} className="citation" style={{ margin: 0 }}>
                      <div className="row">
                        <span className="badge badge-medium">{SEVERITY_LABELS[f.severity] ?? f.severity}</span>
                        <span className="c-title">{f.title}</span>
                      </div>
                      <div style={{ fontSize: 14, marginTop: 6 }}>
                        <strong>Рекомендация:</strong> {f.recommendation}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {report.findings.length === 0 ? (
            <div className="alert alert-success" style={{ marginBottom: 0 }}>
              Типовых рисков не обнаружено. Рекомендуем в любом случае проверить
              договор профильным юристом перед подписанием.
            </div>
          ) : (
            <div className="list">
              {report.findings.map((f) => (
                <div key={f.code} className="citation" style={{ margin: 0 }}>
                  <div className="row">
                    <span
                      className={`badge ${
                        f.severity === 'info' ? 'badge-neutral' : `badge-${f.severity}`
                      }`}
                    >
                      {SEVERITY_LABELS[f.severity] ?? f.severity}
                    </span>
                    <span className="c-title">{f.title}</span>
                  </div>
                  {f.excerpt && <div className="c-snippet">«{f.excerpt}»</div>}
                  <div style={{ fontSize: 14, marginTop: 6 }}>
                    <strong>Рекомендация:</strong> {f.recommendation}
                  </div>
                </div>
              ))}
            </div>
          )}
          <Disclaimer />
        </div>
      )}
    </div>
  )
}
