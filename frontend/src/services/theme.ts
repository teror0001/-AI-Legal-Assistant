// Управление темой оформления: светлая / тёмная.
// Выбор хранится в localStorage и применяется через data-theme на <html>,
// чтобы CSS-переменные переключались без перезагрузки.

export type Theme = 'light' | 'dark'

const STORAGE_KEY = 'ala_theme'

export function getTheme(): Theme {
  return localStorage.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light'
}

export function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  localStorage.setItem(STORAGE_KEY, theme)
}

/** Применить сохранённую тему до первого рендера (вызывается в main.tsx). */
export function initTheme(): void {
  applyTheme(getTheme())
}
