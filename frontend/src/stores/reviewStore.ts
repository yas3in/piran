import { create } from 'zustand';
import type { CoachId } from '../coaches/coaches';
import type { AnalysisLevel, PlayerColor } from '../types/piran';
import { parsePathname, pushRoute } from '../utils/router';

export type Locale = 'en' | 'fa';
export type Theme = 'dark' | 'light';
export type PageView = 'home' | 'dashboard' | 'play' | 'review' | 'admin';
export type PieceSet = 'maestro' | 'cburnett' | 'merida' | 'alpha' | 'staunty';
export type BoardTheme = 'piran' | 'classic' | 'walnut' | 'slate';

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
  pieceSet: PieceSet;
  boardTheme: BoardTheme;
  selectedCoachId: CoachId;
  soundEnabled: boolean;

  setLocale: (locale: Locale) => void;
  toggleTheme: () => void;
  setPage: (page: PageView, syncHistory?: boolean) => void;
  openGame: (gameId: string, jobId?: string | null, syncHistory?: boolean) => void;
  setActiveJobId: (jobId: string | null) => void;
  setSelectedPlyIndex: (plyIndex: number) => void;
  flipBoard: () => void;
  toggleBestMoveArrow: () => void;
  setAnalysisLevel: (level: AnalysisLevel) => void;
  setExplorationFen: (fen: string | null) => void;
  setPieceSet: (pieceSet: PieceSet) => void;
  setBoardTheme: (boardTheme: BoardTheme) => void;
  setSelectedCoachId: (coachId: CoachId) => void;
  toggleSound: () => void;
}

const initialRoute =
  typeof window !== 'undefined'
    ? parsePathname(window.location.pathname)
    : { page: 'home' as PageView };

export const useReviewStore = create<ReviewState>((set, get) => ({
  locale: 'en',
  theme: 'dark',
  page: initialRoute.page,
  activeGameId: initialRoute.gameId ?? null,
  activeJobId: null,
  selectedPlyIndex: 0,
  boardOrientation: 'white',
  showBestMoveArrow: true,
  analysisLevel: 'normal',
  explorationFen: null,
  pieceSet: 'maestro',
  boardTheme: 'piran',
  selectedCoachId: 'mustache',
  soundEnabled: true,

  setLocale: (locale) => set({ locale }),
  toggleTheme: () =>
    set((state) => ({ theme: state.theme === 'dark' ? 'light' : 'dark' })),
  setPage: (page, syncHistory = true) => {
    if (syncHistory) {
      pushRoute(page, page === 'review' ? get().activeGameId : null);
    }
    set({ page });
  },
  openGame: (gameId, jobId = null, syncHistory = true) => {
    if (syncHistory) {
      pushRoute('review', gameId);
    }
    set({
      activeGameId: gameId,
      activeJobId: jobId,
      selectedPlyIndex: 0,
      explorationFen: null,
      page: 'review',
    });
  },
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
  setPieceSet: (pieceSet) => set({ pieceSet }),
  setBoardTheme: (boardTheme) => set({ boardTheme }),
  setSelectedCoachId: (selectedCoachId) => set({ selectedCoachId }),
  toggleSound: () => set((state) => ({ soundEnabled: !state.soundEnabled })),
}));
