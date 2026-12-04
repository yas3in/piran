import { useEffect } from 'react';
import { Languages, Moon, Sun } from 'lucide-react';
import { translations } from './i18n/translations';
import { DashboardPage } from './pages/DashboardPage';
import { GameReviewPage } from './pages/GameReviewPage';
import { useReviewStore } from './stores/reviewStore';

export function App() {
  const { locale, theme, page, activeGameId, setLocale, toggleTheme, setPage } =
    useReviewStore();

  const t = translations[locale];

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
            {/* Brand SVG Mark */}
            <button
              type="button"
              onClick={() => setPage('dashboard')}
              className="flex items-center gap-2 text-start"
            >
              <svg
                viewBox="0 0 28 28"
                className="h-7 w-7 text-[var(--accent)]"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="2"
                  y="2"
                  width="24"
                  height="24"
                  rx="6"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M9 20h10M10.5 17l1-7.5L14 7l2.5 2.5 1 7.5h-7z"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <div>
                <span className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                  {t.brandName}
                </span>
                <span className="ms-2 hidden text-xs text-[var(--text-muted)] sm:inline">
                  {t.brandSubtitle}
                </span>
              </div>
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
            </nav>
          </div>

          {/* Language & Theme Controls */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLocale(locale === 'en' ? 'fa' : 'en')}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            >
              <Languages className="h-3.5 w-3.5" />
              <span>{locale === 'en' ? 'فارسی' : 'English'}</span>
            </button>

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
        {page === 'dashboard' ? <DashboardPage t={t} /> : <GameReviewPage t={t} />}
      </main>
    </div>
  );
}

export default App;
