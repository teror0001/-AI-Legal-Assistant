import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks/useAuth'
import { chatsApi } from '../services/endpoints'
import { errorMessage } from '../services/api'
import type { ChatListItem } from '../services/types'

function ScaleIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v18" />
      <path d="M8 21h8" />
      <path d="M5 7h14" />
      <path d="M7 7l-3 6a3.5 3.5 0 0 0 6 0L7 7z" />
      <path d="M17 7l-3 6a3.5 3.5 0 0 0 6 0l-3-6z" />
    </svg>
  )
}

function ChatIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
    </svg>
  )
}

function DocIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M9 13h6M9 17h6" />
    </svg>
  )
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  )
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v2.5M12 19.5V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.5M19.5 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
    </svg>
  )
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="M16 17l5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  )
}

function ChevronUpIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 15l-6-6-6 6" />
    </svg>
  )
}

function ChevronDownIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9l6 6 6-6" />
    </svg>
  )
}

function PlusIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  )
}

function KebabIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
      <circle cx="12" cy="5" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="12" cy="19" r="1.8" />
    </svg>
  )
}

function PencilIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    </svg>
  )
}

const CHATS_OPEN_KEY = 'ala_chats_open'

export default function Layout() {
  const { user, logout } = useAuth()
  const [menuOpen, setMenuOpen] = useState(false)
  const footerRef = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const navigate = useNavigate()

  const nav = [
    { to: '/assistant', label: 'Ассистент', Icon: ChatIcon, end: true },
    { to: '/documents', label: 'Документы', Icon: DocIcon, end: false },
    { to: '/contracts', label: 'Проверка договоров', Icon: ShieldIcon, end: false },
    { to: '/admin', label: 'Администрирование', Icon: GearIcon, end: false },
  ]

  // --- Секция чатов в сайдбаре ---
  const [chats, setChats] = useState<ChatListItem[]>([])
  const [chatsOpen, setChatsOpen] = useState(() => localStorage.getItem(CHATS_OPEN_KEY) !== '0')
  const [menuFor, setMenuFor] = useState<number | null>(null)
  const [renaming, setRenaming] = useState<number | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const sectionRef = useRef<HTMLDivElement>(null)

  const loadChats = useCallback(async () => {
    try {
      setChats(await chatsApi.list())
    } catch {
      // список чатов некритичен — оставляем текущий
    }
  }, [])

  useEffect(() => {
    void loadChats()
  }, [loadChats, location.pathname])

  // Закрываем меню чатов при клике вне секции и при смене страницы.
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (sectionRef.current && !sectionRef.current.contains(e.target as Node)) {
        setMenuFor(null)
        setRenaming(null)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  useEffect(() => {
    setMenuFor(null)
    setMenuOpen(false)
  }, [location.pathname])

  function toggleChats() {
    setChatsOpen((v) => {
      localStorage.setItem(CHATS_OPEN_KEY, v ? '0' : '1')
      return !v
    })
  }

  async function onRename(chat: ChatListItem) {
    const title = renameValue.trim()
    if (!title || title === chat.title) {
      setRenaming(null)
      return
    }
    try {
      const updated = await chatsApi.rename(chat.id, title)
      setChats((prev) => prev.map((c) => (c.id === chat.id ? updated : c)))
    } catch (err) {
      window.alert(errorMessage(err, 'Не удалось переименовать чат'))
    } finally {
      setRenaming(null)
    }
  }

  async function onDelete(chat: ChatListItem) {
    if (!window.confirm(`Удалить чат «${chat.title}»?`)) return
    try {
      await chatsApi.remove(chat.id)
      setChats((prev) => prev.filter((c) => c.id !== chat.id))
      if (location.pathname === `/assistant/${chat.id}`) {
        navigate('/assistant', { replace: true })
      }
    } catch (err) {
      window.alert(errorMessage(err, 'Не удалось удалить чат'))
    }
  }

  // Закрываем меню пользователя при клике вне его.
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (footerRef.current && !footerRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  const initial = (user?.email ?? '?').trim().charAt(0).toUpperCase()

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="dot">
            <ScaleIcon />
          </span>
          <span>AI Legal Assistant</span>
        </div>
        <nav>
          {nav.map(({ to, label, Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              title={label}
              end={end}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              <Icon />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="chats-section" ref={sectionRef}>
          <div className="chats-head">
            <button
              type="button"
              className="chats-toggle"
              onClick={toggleChats}
              aria-expanded={chatsOpen}
              title={chatsOpen ? 'Скрыть список чатов' : 'Показать список чатов'}
            >
              <span className="chats-title">Чаты</span>
              {chatsOpen ? <ChevronUpIcon /> : <ChevronDownIcon />}
            </button>
            <button
              type="button"
              className="chats-new"
              onClick={() => navigate('/assistant')}
              title="Новый чат"
            >
              <PlusIcon />
            </button>
          </div>
          {chatsOpen && (
            <div className="chats-list">
              {chats.length === 0 ? (
                <div className="chats-empty">Нет чатов — задайте вопрос ассистенту.</div>
              ) : (
                chats.map((chat) => (
                  <div key={chat.id} className="chat-item">
                    {renaming === chat.id ? (
                      <input
                        className="chat-rename"
                        value={renameValue}
                        autoFocus
                        maxLength={120}
                        onChange={(e) => setRenameValue(e.target.value)}
                        onBlur={() => void onRename(chat)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void onRename(chat)
                          if (e.key === 'Escape') setRenaming(null)
                        }}
                      />
                    ) : (
                      <NavLink
                        to={`/assistant/${chat.id}`}
                        title={chat.title}
                        className={({ isActive }) => `chat-link${isActive ? ' active' : ''}`}
                      >
                        <span className="chat-name">{chat.title}</span>
                      </NavLink>
                    )}
                    {renaming !== chat.id && (
                      <div className="chat-item-menu">
                        {menuFor === chat.id && (
                          <div className="chat-menu" role="menu">
                            <button
                              type="button"
                              className="menu-item"
                              role="menuitem"
                              onClick={() => {
                                setMenuFor(null)
                                setRenameValue(chat.title)
                                setRenaming(chat.id)
                              }}
                            >
                              <PencilIcon />
                              Переименовать
                            </button>
                            <button
                              type="button"
                              className="menu-item danger"
                              role="menuitem"
                              onClick={() => {
                                setMenuFor(null)
                                void onDelete(chat)
                              }}
                            >
                              <TrashIcon />
                              Удалить
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          className="kebab"
                          aria-haspopup="menu"
                          aria-expanded={menuFor === chat.id}
                          title="Действия с чатом"
                          onClick={() => setMenuFor((v) => (v === chat.id ? null : chat.id))}
                        >
                          <KebabIcon />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        <div className="sidebar-footer" ref={footerRef}>
          {menuOpen && (
            <div className="user-menu" role="menu">
              <Link to="/settings" className="menu-item" role="menuitem" onClick={() => setMenuOpen(false)}>
                <GearIcon />
                Настройки
              </Link>
              <button
                type="button"
                className="menu-item danger"
                role="menuitem"
                onClick={() => void logout()}
              >
                <LogoutIcon />
                Выйти
              </button>
            </div>
          )}
          <button
            type="button"
            className="user-btn"
            onClick={() => setMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <span className="avatar">{initial}</span>
            <span className="who" title={user?.email}>
              {user?.email}
            </span>
            <ChevronUpIcon />
          </button>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  )
}
