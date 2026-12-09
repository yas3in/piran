import { useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileUp, Play, Search, Sparkles, UserCheck } from 'lucide-react';
import { piranApi } from '../api/client';
import type { TranslationBundle } from '../i18n/translations';
import { useReviewStore } from '../stores/reviewStore';
import type { AnalysisLevel, ChessComPlayerGames } from '../types/piran';

const SAMPLE_PGN = `[Event "Piran Showcase"]
[Site "Tehran"]
[Date "2026.12.04"]
[White "Alireza"]
[Black "Magnus"]
[Result "1-0"]

1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5 7. Bb3 d6 8. c3 O-O 9. h3 Na5 10. Bc2 c5 1-0`;

interface DashboardPageProps {
  t: TranslationBundle;
}

export function DashboardPage({ t }: DashboardPageProps) {
  const [pgnText, setPgnText] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [chessComUser, setChessComUser] = useState('');
  const [reviewedOnly, setReviewedOnly] = useState(true);
  const [chessComResult, setChessComResult] = useState<ChessComPlayerGames | null>(null);
  const [chessComError, setChessComError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const queryClient = useQueryClient();
  const { analysisLevel, setAnalysisLevel, openGame } = useReviewStore();

  const gamesQuery = useQuery({
    queryKey: ['games'],
    queryFn: piranApi.listGames,
  });

  const modelQuery = useQuery({
    queryKey: ['current-model'],
    queryFn: piranApi.getCurrentModel,
  });

  const analyzeMutation = useMutation({
    mutationFn: async (pgn: string) => {
      const created = await piranApi.createGame(pgn);
      const started = await piranApi.startAnalysis(created.game_id, analysisLevel);
      return { gameId: created.game_id, jobId: started.job_id };
    },
    onSuccess: async ({ gameId, jobId }) => {
      setErrorMsg(null);
      await queryClient.invalidateQueries({ queryKey: ['games'] });
      openGame(gameId, jobId);
    },
    onError: (err: Error) => {
      setErrorMsg(err.message);
    },
  });

  const fetchChessComMutation = useMutation({
    mutationFn: async ({ username, onlyReviewed }: { username: string; onlyReviewed: boolean }) =>
      piranApi.fetchChessComGames(username, onlyReviewed),
    onSuccess: (data) => {
      setChessComResult(data);
      setChessComError(null);
    },
    onError: (err: Error) => {
      setChessComError(err.message);
      setChessComResult(null);
    },
  });

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPgnText(reader.result);
        setErrorMsg(null);
      }
    };
    reader.readAsText(file);
  };

  const games = gamesQuery.data ?? [];
  const analyzedCount = games.filter((g) => g.has_report).length;

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-6">
      {/* Header */}
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
          {t.dashboardTitle}
        </h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{t.dashboardSubtitle}</p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-[var(--accent)]/35 bg-[var(--accent-soft)] p-4">
          <div className="text-xs font-medium text-[var(--accent)]">{t.analyzedGamesStat}</div>
          <div className="tabular-nums mt-1 text-2xl font-semibold text-[var(--text-primary)]">
            {analyzedCount}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            {t.averageAccuracyStat}
          </div>
          <div className="tabular-nums mt-1 text-2xl font-semibold text-[var(--text-primary)]">
            {games.length}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="text-xs font-medium text-[var(--text-muted)]">{t.activeModelStat}</div>
          <div className="mt-1 truncate font-mono text-sm font-semibold text-[var(--text-primary)]">
            {modelQuery.data?.model_id ?? 'piran-rule-fallback'}
          </div>
        </div>
      </div>

      {/* Chess.com Username Lookup */}
      <section className="flex flex-col gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t.chessComLookupTitle}
            </h2>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={reviewedOnly}
              onChange={(e) => {
                const next = e.target.checked;
                setReviewedOnly(next);
                if (chessComUser.trim()) {
                  fetchChessComMutation.mutate({
                    username: chessComUser,
                    onlyReviewed: next,
                  });
                }
              }}
              className="h-3.5 w-3.5 rounded accent-[var(--accent)]"
            />
            <span>{t.chessComReviewedOnly}</span>
          </label>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!chessComUser.trim()) return;
            fetchChessComMutation.mutate({
              username: chessComUser,
              onlyReviewed: reviewedOnly,
            });
          }}
          className="flex flex-wrap items-center gap-2"
        >
          <input
            type="text"
            value={chessComUser}
            onChange={(e) => setChessComUser(e.target.value)}
            placeholder={t.chessComUsernamePlaceholder}
            dir="ltr"
            className="min-w-[220px] flex-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          <button
            type="submit"
            disabled={!chessComUser.trim() || fetchChessComMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
          >
            <Search className="h-3.5 w-3.5" />
            {fetchChessComMutation.isPending ? t.chessComFetching : t.chessComFetchButton}
          </button>
        </form>

        <p className="text-[11px] text-[var(--text-muted)]">{t.chessComPublicApiNote}</p>

        {chessComError && (
          <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
            {chessComError}
          </div>
        )}

        {chessComResult && (
          <div className="flex flex-col gap-2 pt-1">
            <div className="flex items-center gap-2.5 text-xs">
              {chessComResult.profile.avatar && (
                <img
                  src={chessComResult.profile.avatar}
                  alt={chessComResult.profile.username}
                  className="h-7 w-7 rounded-full border border-[var(--border-hairline)] object-cover"
                />
              )}
              <span className="font-semibold text-[var(--text-primary)]" dir="ltr">
                {chessComResult.profile.title ? `${chessComResult.profile.title} ` : ''}
                {chessComResult.profile.username}
              </span>
              <span className="tabular-nums text-[var(--text-muted)]">
                ({chessComResult.games.length})
              </span>
            </div>

            {chessComResult.games.length === 0 ? (
              <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                {t.chessComNoGames}
              </p>
            ) : (
              <div className="max-h-96 divide-y divide-[var(--border-hairline)]/60 overflow-y-auto rounded-md border border-[var(--border-hairline)]">
                {chessComResult.games.map((g) => (
                  <div
                    key={g.url}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[var(--text-primary)]" dir="ltr">
                        {g.white.username} ({g.white.rating}) vs {g.black.username} ({g.black.rating})
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                        <span className="font-mono uppercase">{g.time_class}</span>
                        {g.has_chesscom_review && g.accuracies && (
                          <span className="tabular-nums rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-500">
                            {t.chessComReviewedBadge}: {g.accuracies.white.toFixed(1)}% /{' '}
                            {g.accuracies.black.toFixed(1)}%
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={analyzeMutation.isPending}
                      onClick={() => analyzeMutation.mutate(g.pgn)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-40"
                    >
                      <Play className="h-3 w-3 text-[var(--accent)]" />
                      {t.analyzeButton}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Main Grid: PGN Input + Recent Games */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* PGN Import */}
        <section className="flex flex-col gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {t.pgnInputTitle}
            </h2>
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".pgn,text/plain"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <FileUp className="h-3.5 w-3.5" />
                {t.uploadPgnFile}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPgnText(SAMPLE_PGN);
                  setErrorMsg(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                {t.loadSamplePgn}
              </button>
            </div>
          </div>

          <textarea
            value={pgnText}
            onChange={(e) => setPgnText(e.target.value)}
            placeholder={t.pgnPlaceholder}
            rows={9}
            dir="ltr"
            className="w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
          />

          {errorMsg && (
            <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-400">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <label
                htmlFor="piran-level-select"
                className="text-xs font-medium text-[var(--text-secondary)]"
              >
                {t.analysisLevelLabel}
              </label>
              <select
                id="piran-level-select"
                value={analysisLevel}
                onChange={(e) => setAnalysisLevel(e.target.value as AnalysisLevel)}
                className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="quick">{t.levels.quick}</option>
                <option value="normal">{t.levels.normal}</option>
                <option value="deep">{t.levels.deep}</option>
              </select>
            </div>

            <button
              type="button"
              disabled={!pgnText.trim() || analyzeMutation.isPending}
              onClick={() => analyzeMutation.mutate(pgnText)}
              className="inline-flex items-center gap-2 rounded-md bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-40"
            >
              <Play className="h-3.5 w-3.5" />
              {analyzeMutation.isPending ? t.analyzingButton : t.analyzeButton}
            </button>
          </div>
        </section>

        {/* Recent Games */}
        <section className="flex flex-col rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 lg:col-span-5">
          <h2 className="border-b border-[var(--border-hairline)] pb-2.5 text-sm font-semibold text-[var(--text-primary)]">
            {t.recentGamesTitle}
          </h2>

          {games.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">{t.noGamesYet}</p>
          ) : (
            <div className="mt-2 divide-y divide-[var(--border-hairline)]/60">
              {games.map((g) => (
                <div
                  key={g.game_id}
                  className="flex items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--text-primary)]">
                      {g.white} vs {g.black}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="tabular-nums">
                        {g.total_plies} {t.pliesCount}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                          g.has_report
                            ? 'bg-emerald-500/15 text-emerald-500'
                            : 'bg-amber-500/15 text-amber-400'
                        }`}
                      >
                        {g.has_report ? t.analyzedBadge : t.pendingBadge}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openGame(g.game_id)}
                    className="shrink-0 rounded-md border border-[var(--border-hairline)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    {t.openReview}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
