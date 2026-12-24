import { useEffect, useState } from 'react';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { translations } from './i18n/translations';
import { AdminPage } from './pages/AdminPage';
import { DashboardPage } from './pages/DashboardPage';
import { GameReviewPage } from './pages/GameReviewPage';
import { HomePage } from './pages/HomePage';
import { PlayPage } from './pages/PlayPage';
import { type PageView, useReviewStore } from './stores/reviewStore';
import { parsePathname } from './utils/router';

const GITHUB_URL = 'https://github.com/yas3in/piran';

export function App() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { locale, theme, page, activeGameId, setLocale, toggleTheme, setPage, openGame } =
    useReviewStore();

  const t = translations[locale];

  useEffect(() => {
    const onPopState = () => {
      const match = parsePathname(window.location.pathname);
      if (match.page === 'review' && match.gameId) {
        openGame(match.gameId, null, false);
      } else {
        setPage(match.page, false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [openGame, setPage]);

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

  const navItems: { id: PageView; label: string; disabled?: boolean }[] = [
    { id: 'home', label: t.navHome },
    { id: 'dashboard', label: t.navDashboard },
    { id: 'play', label: t.navPlay },
    { id: 'review', label: t.navReview, disabled: !activeGameId },
    { id: 'admin', label: t.navAdmin },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* Top Bar */}
      <header className="sticky top-3 z-20 mx-auto max-w-6xl px-4 sm:top-4 sm:px-6">
        <div className="overflow-hidden rounded-2xl border border-[#232931]/25 bg-[var(--bg-surface)]/70 shadow-[0_8px_32px_rgba(35,41,49,0.08)] backdrop-blur-md dark:border-[#F8FAE5]/25 dark:bg-[#232931]/65 dark:shadow-[0_8px_32px_rgba(0,0,0,0.35)]">
          <div className="flex items-center justify-between gap-x-4 px-4 py-2.5 sm:px-6 md:h-16 md:py-0">
          {/* Brand Logo */}
          <button
            type="button"
            onClick={() => {
              setPage('home');
              setMobileMenuOpen(false);
            }}
            className="flex shrink-0 items-center gap-2 text-start transition-opacity hover:opacity-85"
          >
            <span className="inline-flex items-center rounded-md bg-[#232931] px-2.5 py-1 dark:bg-transparent dark:p-0">
              <img
                src="/logo.png"
                alt={t.brandName}
                className="h-7 w-auto object-contain"
              />
            </span>
          </button>

          {/* Centered Desktop Nav */}
          <nav className="hidden items-center justify-center gap-7 md:flex">
            {navItems.map((item) => {
              const isActive = page === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => setPage(item.id)}
                  className={`relative shrink-0 py-2 text-[13px] font-medium whitespace-nowrap transition-colors disabled:opacity-35 ${
                    isActive
                      ? 'font-semibold text-[#76453B] dark:text-[#4f9184]'
                      : 'text-[var(--text-primary)]/80 hover:text-[#76453B] dark:hover:text-[#F8FAE5]'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-[#76453B] dark:bg-[#4f9184]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Language, GitHub, Theme & Mobile Hamburger Controls */}
          <div className="flex shrink-0 items-center gap-2">
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center rounded-full bg-[var(--bg-subtle)] p-0.5 text-[11px] font-semibold"
            >
              {(['fa', 'en'] as const).map((code) => {
                const isSelected = locale === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setLocale(code)}
                    className={`rounded-full px-2.5 py-1 uppercase transition-colors ${
                      isSelected
                        ? 'bg-[#76453B] text-[#F8FAE5]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {code}
                  </button>
                );
              })}
            </div>

            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              aria-label="GitHub"
              title="GitHub"
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              <svg
                viewBox="0 0 24 24"
                fill="currentColor"
                className="h-4 w-4"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  clipRule="evenodd"
                  d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
                />
              </svg>
            </a>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? t.themeLight : t.themeDark}
              title={theme === 'dark' ? t.themeLight : t.themeDark}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)]"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-[#B19470]" />
              ) : (
                <Moon className="h-4 w-4 text-[#76453B]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Menu"
              aria-expanded={mobileMenuOpen}
              className="inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

          {/* Mobile Hamburger Dropdown */}
          {mobileMenuOpen && (
            <nav className="flex flex-col gap-1 border-t border-[#232931]/10 bg-[var(--bg-surface)]/80 px-4 pb-3 pt-2 backdrop-blur-md md:hidden dark:border-[#F8FAE5]/10 dark:bg-[#232931]/80">
              {navItems.map((item) => {
                const isActive = page === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={item.disabled}
                    onClick={() => {
                      setPage(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-start text-sm font-medium transition-colors disabled:opacity-35 ${
                      isActive
                        ? 'bg-[#43766C]/15 font-semibold text-[#76453B] dark:text-[#4f9184]'
                        : 'text-[var(--text-primary)]/85 hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {isActive && (
                      <span className="h-2 w-2 rounded-full bg-[#76453B] dark:bg-[#4f9184]" />
                    )}
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      <main>
        {page === 'home' ? (
          <HomePage t={t} />
        ) : page === 'dashboard' ? (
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
