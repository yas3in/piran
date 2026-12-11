import type {
  AdminBenchmarkResponse,
  AnalysisLevel,
  ArenaActor,
  ArenaStepResponse,
  BotMoveResponse,
  ChessComPlayerGames,
  CreateGameResponse,
  GameDetailResponse,
  GameReport,
  GameSummary,
  JobStatusResponse,
  ModelMetadata,
  PositionEvalResponse,
  StartAnalysisResponse,
} from '../types/piran';

export class ApiClientError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) {
        message = body.error;
      }
    } catch {
      // keep default HTTP status message
    }
    throw new ApiClientError(response.status, message);
  }

  return (await response.json()) as T;
}

export const piranApi = {
  listGames: (): Promise<GameSummary[]> => requestJson<GameSummary[]>('/api/v1/games'),

  createGame: (pgn: string): Promise<CreateGameResponse> =>
    requestJson<CreateGameResponse>('/api/v1/games', {
      method: 'POST',
      body: JSON.stringify({ pgn }),
    }),

  getGame: (gameId: string): Promise<GameDetailResponse> =>
    requestJson<GameDetailResponse>(`/api/v1/games/${gameId}`),

  startAnalysis: (gameId: string, level: AnalysisLevel): Promise<StartAnalysisResponse> =>
    requestJson<StartAnalysisResponse>(`/api/v1/games/${gameId}/analysis`, {
      method: 'POST',
      body: JSON.stringify({ level }),
    }),

  getJobStatus: (jobId: string): Promise<JobStatusResponse> =>
    requestJson<JobStatusResponse>(`/api/v1/analysis/${jobId}`),

  getGameAnalysis: (gameId: string): Promise<GameReport> =>
    requestJson<GameReport>(`/api/v1/games/${gameId}/analysis`),

  getCurrentModel: (): Promise<ModelMetadata> =>
    requestJson<ModelMetadata>('/api/v1/models/current'),

  fetchChessComGames: (
    username: string,
    reviewedOnly: boolean,
  ): Promise<ChessComPlayerGames> =>
    requestJson<ChessComPlayerGames>(
      `/api/v1/chesscom/players/${encodeURIComponent(username.trim())}/games?reviewed_only=${reviewedOnly}`,
    ),

  playBotMove: (
    fen: string,
    targetElo: number,
    usePiranEngine = false,
  ): Promise<BotMoveResponse> =>
    requestJson<BotMoveResponse>('/api/v1/bot/move', {
      method: 'POST',
      body: JSON.stringify({
        fen,
        target_elo: targetElo,
        use_piran_engine: usePiranEngine,
      }),
    }),

  getAdminBenchmark: (): Promise<AdminBenchmarkResponse> =>
    requestJson<AdminBenchmarkResponse>('/api/v1/admin/benchmark'),

  arenaStep: (fen: string, actor: ArenaActor): Promise<ArenaStepResponse> =>
    requestJson<ArenaStepResponse>('/api/v1/arena/step', {
      method: 'POST',
      body: JSON.stringify({ fen, actor }),
    }),

  evaluatePosition: (fen: string): Promise<PositionEvalResponse> =>
    requestJson<PositionEvalResponse>('/api/v1/engine/eval', {
      method: 'POST',
      body: JSON.stringify({ fen }),
    }),
};
