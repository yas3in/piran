import { Activity, ArrowRight, BarChart3, Compass, Cpu, FileSearch, Swords } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import { type PageView, useReviewStore } from '../stores/reviewStore';

interface HomePageProps {
  t: TranslationBundle;
}

export function HomePage({ t }: HomePageProps) {
  const { locale, setPage, activeGameId } = useReviewStore();

  const featureCards: {
    id: PageView;
    title: string;
    desc: string;
    cta: string;
    icon: typeof FileSearch;
    accent: string;
    disabled?: boolean;
  }[] = [
    {
      id: 'dashboard',
      title: t.homeCardDashboardTitle,
      desc: t.homeCardDashboardDesc,
      cta: t.navDashboard,
      icon: FileSearch,
      accent: 'bg-[#43766C]/15 text-[#43766C] dark:text-[#4f9184]',
    },
    {
      id: 'play',
      title: t.homeCardPlayTitle,
      desc: t.homeCardPlayDesc,
      cta: t.navPlay,
      icon: Swords,
      accent: 'bg-[#B19470]/20 text-[#76453B] dark:text-[#B19470]',
    },
    {
      id: 'review',
      title: t.homeCardReviewTitle,
      desc: t.homeCardReviewDesc,
      cta: t.navReview,
      icon: Activity,
      accent: 'bg-[#76453B]/15 text-[#76453B] dark:text-[#d88c7e]',
      disabled: !activeGameId,
    },
    {
      id: 'admin',
      title: t.homeCardAdminTitle,
      desc: t.homeCardAdminDesc,
      cta: t.navAdmin,
      icon: BarChart3,
      accent: 'bg-[#43766C]/15 text-[#43766C] dark:text-[#4f9184]',
    },
  ];

  const stats = [
    { label: t.homeStatEngineLabel, value: 'HalfKA + Lazy SMP', sub: '~2323 Elo' },
    { label: t.homeStatAnalyzerLabel, value: 'piran-chessnet-v2', sub: '95.4% Accuracy' },
    { label: t.homeStatDataLabel, value: '663K+ Positions', sub: 'Lichess + Chess.com + Maizelis' },
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-10 sm:px-6">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-2xl bg-[#0e1b1d] shadow-[0_10px_36px_rgba(35,41,49,0.14)] dark:shadow-[0_12px_40px_rgba(0,0,0,0.4)]">
        {/* Desktop Banner with Overlaid Content */}
        <div className="relative hidden md:block">
          <img
            src={locale === 'fa' ? '/banners/hero-fa.jpg?v=3' : '/banners/hero-en.jpg?v=3'}
            alt={t.homeHeroTitle}
            className={`block h-auto min-h-[450px] w-full select-none object-cover lg:min-h-[480px] ${
              locale === 'fa' ? 'object-left' : 'object-right'
            }`}
          />
          <div className="absolute inset-0 flex items-center justify-start px-8 py-8 lg:px-12 lg:py-10">
            <div className="flex w-[56%] flex-col items-start gap-2.5 lg:w-[54%] lg:gap-3">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#43766C]/30 px-3.5 py-1.5 text-xs font-semibold text-[#F8FAE5] backdrop-blur-xs">
                <Cpu className="h-4 w-4 text-[#4f9184]" />
                <span>{t.homeBadge}</span>
              </div>
              <h1 className="text-2xl font-extrabold leading-snug tracking-tight text-[#F8FAE5] lg:text-3xl">
                {t.homeHeroTitle}
              </h1>
              <p className="text-sm font-semibold leading-snug text-[#B19470] lg:text-base">
                {t.homeHeroLead}
              </p>
              <p className="max-w-xl text-xs leading-relaxed text-[#F8FAE5]/85 lg:text-sm">
                {t.homeHeroSubtitle}
              </p>
              <p className="text-xs font-medium text-[#B19470]/90">
                {t.homeHeroTagline}
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1.5">
                <button
                  type="button"
                  onClick={() => setPage('dashboard')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#43766C] px-5 py-2.5 text-sm font-semibold text-[#F8FAE5] shadow-md transition-colors hover:bg-[#38645b]"
                >
                  <span>{t.homeCtaAnalyze}</span>
                  <ArrowRight className="h-4 w-4 rtl:rotate-180" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    document.getElementById('workspaces')?.scrollIntoView({ behavior: 'smooth' })
                  }
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#76453B] px-5 py-2.5 text-sm font-semibold text-[#F8FAE5] shadow-md transition-colors hover:bg-[#61382f]"
                >
                  <Compass className="h-4 w-4" />
                  <span>{t.homeCtaExplore}</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile Banner with Overlaid Content */}
        <div className="relative h-[640px] sm:h-[680px] md:hidden">
          <img
            src={locale === 'fa' ? '/banners/hero-mobile-fa.jpg?v=2' : '/banners/hero-mobile-en.jpg?v=2'}
            alt={t.homeHeroTitle}
            className="block h-full w-full select-none object-cover object-bottom"
          />
          <div className="absolute inset-x-0 top-0 flex flex-col items-start gap-2 bg-gradient-to-b from-[#0b1618]/92 via-[#0b1618]/75 to-transparent p-5 pb-10">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[#43766C]/30 px-3 py-1 text-[11px] font-semibold text-[#F8FAE5] backdrop-blur-xs">
              <Cpu className="h-3.5 w-3.5 text-[#4f9184]" />
              <span>{t.homeBadge}</span>
            </div>
            <h1 className="text-lg font-extrabold leading-snug tracking-tight text-[#F8FAE5] sm:text-xl">
              {t.homeHeroTitle}
            </h1>
            <p className="text-xs font-semibold leading-snug text-[#B19470]">
              {t.homeHeroLead}
            </p>
            <p className="text-[11px] leading-relaxed text-[#F8FAE5]/85">
              {t.homeHeroSubtitle}
            </p>
            <p className="text-[11px] font-medium text-[#B19470]/90">
              {t.homeHeroTagline}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPage('dashboard')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#43766C] px-4 py-2.5 text-xs font-semibold text-[#F8FAE5] shadow-md transition-colors hover:bg-[#38645b]"
              >
                <span>{t.homeCtaAnalyze}</span>
                <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
              </button>
              <button
                type="button"
                onClick={() =>
                  document.getElementById('workspaces')?.scrollIntoView({ behavior: 'smooth' })
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#76453B] px-4 py-2.5 text-xs font-semibold text-[#F8FAE5] shadow-md transition-colors hover:bg-[#61382f]"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>{t.homeCtaExplore}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* System Snapshot */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {stats.map((st) => (
          <div
            key={st.label}
            className="rounded-xl bg-[var(--bg-surface)] p-5 shadow-[0_4px_20px_rgba(35,41,49,0.05)] dark:shadow-[0_4px_20px_rgba(0,0,0,0.22)]"
          >
            <p className="text-xs font-medium text-[var(--text-secondary)]">{st.label}</p>
            <p className="mt-1 text-lg font-bold text-[var(--text-primary)]">{st.value}</p>
            <p className="mt-0.5 text-xs font-medium text-[#43766C] dark:text-[#4f9184]">{st.sub}</p>
          </div>
        ))}
      </section>

      {/* Dedicated Pages Directory */}
      <section id="workspaces" className="space-y-4 scroll-mt-24">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">{t.homeWorkspacesTitle}</h2>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {featureCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.id}
                className="flex flex-col justify-between rounded-2xl bg-[var(--bg-surface)] p-6 shadow-[0_4px_22px_rgba(35,41,49,0.06)] transition-transform hover:-translate-y-0.5 dark:shadow-[0_6px_24px_rgba(0,0,0,0.25)]"
              >
                <div className="space-y-3">
                  <div className={`inline-flex h-10 w-10 items-center justify-center rounded-xl ${card.accent}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">{card.title}</h3>
                  <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{card.desc}</p>
                </div>
                <div className="pt-5">
                  <button
                    type="button"
                    disabled={card.disabled}
                    onClick={() => setPage(card.id)}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#76453B] transition-opacity hover:opacity-80 disabled:opacity-40 dark:text-[#4f9184]"
                  >
                    <span>{card.disabled ? t.selectGamePrompt : card.cta}</span>
                    <ArrowRight className="h-4 w-4 rtl:rotate-180" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
