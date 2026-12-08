import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Languages, Moon, Sun } from 'lucide-react';
import { translations } from './i18n/translations';
import { AdminPage } from './pages/AdminPage';
import { DashboardPage } from './pages/DashboardPage';
import { GameReviewPage } from './pages/GameReviewPage';
import { PlayPage } from './pages/PlayPage';
import { type Locale, useReviewStore } from './stores/reviewStore';

const LOCALE_OPTIONS: { value: Locale; label: string }[] = [
  { value: 'en', label: 'English' },
  { value: 'fa', label: 'فارسی' },
];

export function App() {
  const { locale, theme, page, activeGameId, setLocale, toggleTheme, setPage } =
    useReviewStore();
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const langMenuRef = useRef<HTMLDivElement | null>(null);

  const t = translations[locale];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (langMenuRef.current && !langMenuRef.current.contains(e.target as Node)) {
        setLangMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLangMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.lang = locale;
    root.dir = locale === 'fa' ? 'rtl' : 'ltr';
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [locale, theme]);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur">
        <div className="mx-auto flex h-13 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-6">
            {/* Brand Logo */}
            <button
              type="button"
              onClick={() => setPage('dashboard')}
              className="flex items-center gap-2 text-start"
            >
              <span className="inline-flex items-center rounded-md bg-[#161b22] px-2 py-1 dark:bg-transparent dark:p-0">
                <img
                  src="/logo.png"
                  alt={t.brandName}
                  className="h-7 w-auto object-contain"
                />
              </span>
              <span className="hidden text-xs text-[var(--text-muted)] sm:inline">
                {t.brandSubtitle}
              </span>
            </button>

            {/* Primary Nav */}
            <nav className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setPage('dashboard')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  page === 'dashboard'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {t.navDashboard}
              </button>
              <button
                type="button"
                onClick={() => setPage('play')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  page === 'play'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {t.navPlay}
              </button>
              <button
                type="button"
                disabled={!activeGameId}
                onClick={() => setPage('review')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${
                  page === 'review'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {t.navReview}
              </button>
              <button
                type="button"
                onClick={() => setPage('admin')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  page === 'admin'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                }`}
              >
                {t.navAdmin}
              </button>
            </nav>
          </div>

          {/* Language & Theme Controls */}
          <div className="flex items-center gap-2">
            <div ref={langMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={langMenuOpen}
                onClick={() => setLangMenuOpen((open) => !open)}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <Languages className="h-3.5 w-3.5" />
                <span>{LOCALE_OPTIONS.find((o) => o.value === locale)?.label}</span>
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              </button>

              {langMenuOpen && (
                <ul
                  role="listbox"
                  aria-label="Language"
                  className="absolute end-0 z-30 mt-1.5 w-36 overflow-hidden rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1 shadow-lg"
                >
                  {LOCALE_OPTIONS.map((option) => {
                    const isSelected = option.value === locale;
                    return (
                      <li key={option.value} role="option" aria-selected={isSelected}>
                        <button
                          type="button"
                          onClick={() => {
                            setLocale(option.value);
                            setLangMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between px-3 py-1.5 text-start text-xs transition-colors ${
                            isSelected
                              ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                              : 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span>{option.label}</span>
                          {isSelected && <Check className="h-3.5 w-3.5" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.themeLight : t.themeDark}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              {theme === 'dark' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <Moon className="h-3.5 w-3.5" />
              )}
              <span className="hidden sm:inline">
                {theme === 'dark' ? t.themeLight : t.themeDark}
              </span>
            </button>
          </div>
        </div>
      </header>

      <main>
        {page === 'dashboard' ? (
          <DashboardPage t={t} />
        ) : page === 'play' ? (
          <PlayPage t={t} />
        ) : page === 'admin' ? (
          <AdminPage t={t} />
        ) : (
          <GameReviewPage t={t} />
        )}
      </main>
    </div>
  );
}

export default App;
