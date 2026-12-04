import { create } from 'zustand';
import type { AnalysisLevel, PlayerColor } from '../types/piran';

export type Locale = 'en' | 'fa';
export type Theme = 'dark' | 'light';
export type PageView = 'dashboard' | 'review';

interface ReviewState {
  locale: Locale;
  theme: Theme;
  page: PageView;
  activeGameId: string | null;
  activeJobId: string | null;
  selectedPlyIndex: number;
  boardOrientation: PlayerColor;
  showBestMoveArrow: boolean;
  analysisLevel: AnalysisLevel;
  explorationFen: string | null;

  setLocale: (locale: Locale) => void;
  toggleTheme: () => void;
  setPage: (page: PageView) => void;
  openGame: (gameId: string, jobId?: string | null) => void;
  setActiveJobId: (jobId: string | null) => void;
  setSelectedPlyIndex: (plyIndex: number) => void;
  flipBoard: () => void;
  toggleBestMoveArrow: () => void;
  setAnalysisLevel: (level: AnalysisLevel) => void;
  setExplorationFen: (fen: string | null) => void;
}

export const useReviewStore = create<ReviewState>((set) => ({
  locale: 'en',
  theme: 'dark',
  page: 'dashboard',
  activeGameId: null,
  activeJobId: null,
  selectedPlyIndex: 0,
  boardOrientation: 'white',
  showBestMoveArrow: true,
  analysisLevel: 'normal',
  explorationFen: null,

  setLocale: (locale) => set({ locale }),
  toggleTheme: () =>
    set((state) => ({ theme: state.theme === 'dark' ? 'light' : 'dark' })),
  setPage: (page) => set({ page }),
  openGame: (gameId, jobId = null) =>
    set({
      activeGameId: gameId,
      activeJobId: jobId,
      selectedPlyIndex: 0,
      explorationFen: null,
      page: 'review',
    }),
  setActiveJobId: (jobId) => set({ activeJobId: jobId }),
  setSelectedPlyIndex: (plyIndex) =>
    set({ selectedPlyIndex: Math.max(0, plyIndex), explorationFen: null }),
  flipBoard: () =>
    set((state) => ({
      boardOrientation: state.boardOrientation === 'white' ? 'black' : 'white',
    })),
  toggleBestMoveArrow: () =>
    set((state) => ({ showBestMoveArrow: !state.showBestMoveArrow })),
  setAnalysisLevel: (analysisLevel) => set({ analysisLevel }),
  setExplorationFen: (explorationFen) => set({ explorationFen }),
}));
