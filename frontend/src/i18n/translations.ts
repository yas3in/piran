import type { AnalysisLevel, JobStatus, MoveClassification } from '../types/piran';
import type { BoardTheme, Locale } from '../stores/reviewStore';

export interface TranslationBundle {
  brandName: string;
  brandSubtitle: string;
  navHome: string;
  navDashboard: string;
  navPlay: string;
  navReview: string;
  navAdmin: string;
  homeBadge: string;
  homeHeroTitle: string;
  homeHeroLead: string;
  homeHeroSubtitle: string;
  homeHeroTagline: string;
  homeCtaAnalyze: string;
  homeCtaExplore: string;
  homeCtaPlay: string;
  homeStatEngineLabel: string;
  homeStatAnalyzerLabel: string;
  homeStatDataLabel: string;
  homeWorkspacesTitle: string;
  homeCardDashboardTitle: string;
  homeCardDashboardDesc: string;
  homeCardPlayTitle: string;
  homeCardPlayDesc: string;
  homeCardReviewTitle: string;
  homeCardReviewDesc: string;
  homeCardAdminTitle: string;
  homeCardAdminDesc: string;
  coachesSectionTitle: string;
  grandmastersSectionTitle: string;
  exploringEvaluating: string;
  exploringEvalPrefix: string;
  exploringPvPrefix: string;
  themeDark: string;
  themeLight: string;
  dashboardTitle: string;
  dashboardSubtitle: string;
  pgnInputTitle: string;
  pgnPlaceholder: string;
  uploadPgnFile: string;
  loadSamplePgn: string;
  analyzeButton: string;
  analyzingButton: string;
  analysisLevelLabel: string;
  recentGamesTitle: string;
  noGamesYet: string;
  analyzedGamesStat: string;
  averageAccuracyStat: string;
  activeModelStat: string;
  openReview: string;
  analyzedBadge: string;
  pendingBadge: string;
  pliesCount: string;
  white: string;
  black: string;
  moveListTitle: string;
  engineAnalysisTitle: string;
  gameStatisticsTitle: string;
  evaluationChartTitle: string;
  evaluationLabel: string;
  bestMoveLabel: string;
  cplLabel: string;
  epLossLabel: string;
  depthLabel: string;
  principalVariationLabel: string;
  classificationLabel: string;
  mlPredictionLabel: string;
  reasonsLabel: string;
  playersLabel: string;
  accuracyLabel: string;
  flipBoard: string;
  bestMoveArrow: string;
  resetExploration: string;
  exploringLine: string;
  startPosition: string;
  previousMove: string;
  nextMove: string;
  firstMove: string;
  lastMove: string;
  analysisProgress: string;
  selectGamePrompt: string;
  chessComLookupTitle: string;
  chessComUsernamePlaceholder: string;
  chessComFetchButton: string;
  chessComFetching: string;
  chessComReviewedOnly: string;
  chessComReviewedBadge: string;
  chessComNoGames: string;
  chessComPublicApiNote: string;
  pieceSetLabel: string;
  boardThemeLabel: string;
  coachLabel: string;
  playTitle: string;
  playSubtitle: string;
  playAsWhite: string;
  playAsBlack: string;
  playAsRandom: string;
  timeControlLabel: string;
  unlimitedTime: string;
  minutesShort: string;
  resign: string;
  confirmResign: string;
  resignedMessage: string;
  timeoutMessage: string;
  drawMessage: string;
  youLabel: string;
  newGame: string;
  startMatch: string;
  changeOpponent: string;
  selectOpponentPrompt: string;
  coachThinking: string;
  analyzeInReview: string;
  gameOverLabel: string;
  checkAlert: string;
  checkmateAlert: string;
  whiteWins: string;
  blackWins: string;
  whiteWon: string;
  blackWon: string;
  soundOn: string;
  soundOff: string;
  adminTitle: string;
  adminSubtitle: string;
  adminModelParams: string;
  adminStockfishComparison: string;
  adminPerClassMetrics: string;
  adminConfusionMatrix: string;
  adminEstimatedElo: string;
  adminExactAgreement: string;
  adminDatasetSize: string;
  adminMacroF1: string;
  arenaTitle: string;
  arenaSubtitle: string;
  arenaStart: string;
  arenaPause: string;
  arenaReset: string;
  arenaPiranWhite: string;
  arenaPiranBlack: string;
  arenaPiranTurn: string;
  arenaStockfishTurn: string;
  arenaPiranWon: string;
  arenaStockfishWon: string;
  arenaDrawResult: string;
  arenaReasonCheckmate: string;
  arenaReasonStalemate: string;
  arenaReasonThreefold: string;
  arenaReasonInsufficient: string;
  arenaReasonFiftyMoves: string;
  arenaReasonMoveLimit: string;
  boardThemes: Record<BoardTheme, string>;
  levels: Record<AnalysisLevel, string>;
  jobStatuses: Record<JobStatus, string>;
  classifications: Record<MoveClassification, string>;
}

export const translations: Record<Locale, TranslationBundle> = {
  en: {
    brandName: 'Piran',
    brandSubtitle: 'Chess Analysis',
    navHome: 'Home',
    navDashboard: 'Dashboard',
    navPlay: 'Play vs Coach',
    navReview: 'Game Review',
    navAdmin: 'Admin & Benchmark',
    homeBadge: 'AI Powered Chess Analysis',
    homeHeroTitle: "Don't just play chess; understand it deeper.",
    homeHeroLead: 'With Piran AI, turn every move into an opportunity to improve.',
    homeHeroSubtitle:
      'PIRAN is an intelligent chess analysis system that examines your games in detail, evaluates your decision quality, and reveals your strengths and weaknesses. From spotting best moves to catching critical mistakes, Piran helps you see the logic behind every move beyond the final result.',
    homeHeroTagline: 'Every game is an experience; every analysis is a step toward mastery.',
    homeCtaAnalyze: 'Analyze My Game',
    homeCtaExplore: 'Explore Features',
    homeCtaPlay: 'Play vs Engine',
    homeStatEngineLabel: 'Independent Engine',
    homeStatAnalyzerLabel: 'Move Classifier',
    homeStatDataLabel: 'Training Corpus',
    homeWorkspacesTitle: 'Dedicated Workspaces',
    homeCardDashboardTitle: 'Analysis Dashboard',
    homeCardDashboardDesc:
      'Upload PGNs or fetch your Chess.com games to launch full Stockfish + ML analysis.',
    homeCardPlayTitle: 'Play vs Coach & Engine',
    homeCardPlayDesc:
      'Challenge Piran or personality coaches with custom time controls, side selection, and instant coaching.',
    homeCardReviewTitle: 'Interactive Game Review',
    homeCardReviewDesc:
      'Inspect move-by-move accuracy, Best/Great/Brilliant/Miss labels, evaluation graphs, and coach feedback.',
    homeCardAdminTitle: 'Admin & Live Arena',
    homeCardAdminDesc:
      'Watch Piran Engine compete live against Stockfish Max and inspect ML accuracy and confusion matrices.',
    coachesSectionTitle: 'Coaches & Piran AI',
    grandmastersSectionTitle: 'World Top 10 Grandmasters (Real FIDE Elo)',
    exploringEvaluating: 'Evaluating alternative line...',
    exploringEvalPrefix: 'Exploring alternative line. Evaluation:',
    exploringPvPrefix: 'Top Principal Variation move:',
    themeDark: 'Dark',
    themeLight: 'Light',
    dashboardTitle: 'Analysis Workspace',
    dashboardSubtitle:
      'Upload or paste a PGN to evaluate positions with Stockfish and inspect hybrid move classifications.',
    pgnInputTitle: 'Import PGN',
    pgnPlaceholder: 'Paste PGN text here (headers + moves)...',
    uploadPgnFile: 'Upload PGN',
    loadSamplePgn: 'Load Sample',
    analyzeButton: 'Analyze Game',
    analyzingButton: 'Starting...',
    analysisLevelLabel: 'Analysis Level',
    recentGamesTitle: 'Recent Games',
    noGamesYet: 'No games analyzed yet. Import a PGN to start.',
    analyzedGamesStat: 'Analyzed Games',
    averageAccuracyStat: 'Games in Session',
    activeModelStat: 'Classification Model',
    openReview: 'Open Review',
    analyzedBadge: 'Reviewed',
    pendingBadge: 'Unanalyzed',
    pliesCount: 'plies',
    white: 'White',
    black: 'Black',
    moveListTitle: 'Move List',
    engineAnalysisTitle: 'Engine Analysis',
    gameStatisticsTitle: 'Game Statistics',
    evaluationChartTitle: 'Evaluation Graph',
    evaluationLabel: 'Evaluation',
    bestMoveLabel: 'Best Move',
    cplLabel: 'Centipawn Loss',
    epLossLabel: 'EP Loss',
    depthLabel: 'Search Depth',
    principalVariationLabel: 'Principal Variation',
    classificationLabel: 'Classification',
    mlPredictionLabel: 'ML Prediction',
    reasonsLabel: 'Reasons',
    playersLabel: 'Players',
    accuracyLabel: 'Accuracy',
    flipBoard: 'Flip Board',
    bestMoveArrow: 'Best Move Arrow',
    resetExploration: 'Return to Game',
    exploringLine: 'Exploring alternative line',
    startPosition: 'Start',
    previousMove: 'Prev',
    nextMove: 'Next',
    firstMove: 'First',
    lastMove: 'Last',
    analysisProgress: 'Analysis Progress',
    selectGamePrompt: 'Select a game from the Dashboard to open Game Review.',
    chessComLookupTitle: 'Fetch Games from Chess.com',
    chessComUsernamePlaceholder: 'Enter Chess.com username (e.g. hikaru)...',
    chessComFetchButton: 'Fetch Games',
    chessComFetching: 'Fetching...',
    chessComReviewedOnly: 'Reviewed on Chess.com only',
    chessComReviewedBadge: 'Chess.com Reviewed',
    chessComNoGames: 'No matching games found for this player.',
    chessComPublicApiNote:
      'Chess.com Public API provides game-level Accuracies for reviewed games; per-move ML training labels require authorized Game Review exports.',
    pieceSetLabel: 'Pieces',
    boardThemeLabel: 'Board',
    coachLabel: 'Coach',
    playTitle: 'Play vs Coaches & Bots',
    playSubtitle:
      'Pick a Coach by Elo rating, play a live game, and get real-time explanations after every move.',
    playAsWhite: 'Play as White',
    playAsBlack: 'Play as Black',
    playAsRandom: 'Random',
    timeControlLabel: 'Time Control',
    unlimitedTime: 'Unlimited',
    minutesShort: 'min',
    resign: 'Resign',
    confirmResign: 'Confirm Resign?',
    resignedMessage: 'You resigned',
    timeoutMessage: 'Time out',
    drawMessage: 'Game drawn',
    youLabel: 'You',
    newGame: 'New Game',
    startMatch: 'Start Match',
    changeOpponent: 'Change Opponent',
    selectOpponentPrompt: '1. Choose your opponent & color, then start the match',
    coachThinking: 'Coach is thinking...',
    analyzeInReview: 'Analyze in Game Review',
    gameOverLabel: 'Game Over',
    checkAlert: 'Check!',
    checkmateAlert: 'Checkmate!',
    whiteWins: 'White wins by checkmate',
    blackWins: 'Black wins by checkmate',
    whiteWon: 'White wins',
    blackWon: 'Black wins',
    soundOn: 'Sound On',
    soundOff: 'Muted',
    adminTitle: 'Admin · Model Benchmark & Stockfish Comparison',
    adminSubtitle:
      'Inspect ML model parameters, dataset balance, per-class F1 scores, and alignment with Stockfish.',
    adminModelParams: 'Model Parameters & Dataset',
    adminStockfishComparison: 'Stockfish Alignment',
    adminPerClassMetrics: 'Per-Class Performance (vs Stockfish Ground Truth)',
    adminConfusionMatrix: 'Confusion Matrix',
    adminEstimatedElo: 'Estimated Review Elo',
    adminExactAgreement: 'Stockfish Agreement',
    adminDatasetSize: 'Dataset Samples',
    adminMacroF1: 'Macro F1',
    arenaTitle: 'Live Arena · Piran Model vs Stockfish (Max Level)',
    arenaSubtitle:
      'Watch your trained Piran ML model play live against full-strength Stockfish.',
    arenaStart: 'Start Match',
    arenaPause: 'Pause',
    arenaReset: 'Reset',
    arenaPiranWhite: 'Piran Model: White',
    arenaPiranBlack: 'Piran Model: Black',
    arenaPiranTurn: 'Piran Model is thinking...',
    arenaStockfishTurn: 'Stockfish Max is thinking...',
    arenaPiranWon: 'Piran ML Model won',
    arenaStockfishWon: 'Stockfish Max won',
    arenaDrawResult: 'Draw',
    arenaReasonCheckmate: 'Checkmate',
    arenaReasonStalemate: 'Stalemate',
    arenaReasonThreefold: 'Threefold repetition',
    arenaReasonInsufficient: 'Insufficient material',
    arenaReasonFiftyMoves: '50-move rule',
    arenaReasonMoveLimit: '200-move safety limit',
    boardThemes: {
      piran: 'Piran Teal',
      classic: 'Classic Green',
      walnut: 'Walnut',
      slate: 'Slate',
    },
    levels: {
      quick: 'Quick (D12)',
      normal: 'Normal (D18)',
      deep: 'Deep (D22)',
    },
    jobStatuses: {
      pending: 'Pending',
      queued: 'Queued',
      running: 'Running',
      completed: 'Completed',
      failed: 'Failed',
      cancelled: 'Cancelled',
    },
    classifications: {
      best: 'Best',
      excellent: 'Excellent',
      good: 'Good',
      inaccuracy: 'Inaccuracy',
      mistake: 'Mistake',
      blunder: 'Blunder',
      great: 'Great',
      brilliant: 'Brilliant',
      miss: 'Miss',
    },
  },
  fa: {
    brandName: 'پیران',
    brandSubtitle: 'تحلیل شطرنج',
    navHome: 'خانه',
    navDashboard: 'داشبورد',
    navPlay: 'بازی با استادها',
    navReview: 'مرور بازی',
    navAdmin: 'ادمین و بنچمارک',
    homeBadge: 'تحلیل شطرنج با هوش مصنوعی',
    homeHeroTitle: 'شطرنج را فقط بازی نکن؛ آن را عمیق‌تر درک کن.',
    homeHeroLead: 'با قدرت هوش مصنوعی پیران، هر حرکت را به فرصتی برای پیشرفت تبدیل کن.',
    homeHeroSubtitle:
      'PIRAN یک سیستم هوشمند تحلیل شطرنج است که بازی‌های تو را با دقت بررسی می‌کند، کیفیت تصمیم‌هایت را ارزیابی می‌کند و نقاط قوت و ضعف بازی‌ات را آشکار می‌سازد. از تشخیص بهترین حرکت‌ها تا شناسایی اشتباهات سرنوشت‌ساز، پیران کمک می‌کند فراتر از نتیجه یک بازی، منطق پشت هر حرکت را بشناسی.',
    homeHeroTagline: 'هر بازی یک تجربه است؛ هر تحلیل، یک قدم به سوی استادی.',
    homeCtaAnalyze: 'تحلیل بازی من',
    homeCtaExplore: 'کشف قابلیت‌ها',
    homeCtaPlay: 'بازی با موتور',
    homeStatEngineLabel: 'موتور مستقل شطرنج',
    homeStatAnalyzerLabel: 'تحلیلگر حرکات',
    homeStatDataLabel: 'دیتاست آموزشی',
    homeWorkspacesTitle: 'صفحات اختصاصی پلتفرم',
    homeCardDashboardTitle: 'داشبورد تحلیل بازی',
    homeCardDashboardDesc:
      'فایل PGN آپلود کنید یا بازی‌های Chess.com خود را برای تحلیل کامل و نمره‌دهی حرکات وارد کنید.',
    homeCardPlayTitle: 'بازی با استادها و موتور',
    homeCardPlayDesc:
      'مقابل موتور پیران یا استادهای هوشمند با انتخاب رنگ، کنترل زمان دلخواه و راهنمای لحظه‌ای بازی کنید.',
    homeCardReviewTitle: 'مرور تعاملی بازی',
    homeCardReviewDesc:
      'بررسی دقیق درصد دقت، برچسب‌های Brilliant / Great / Best / Miss، نمودار ارزیابی و توضیحات مربی.',
    homeCardAdminTitle: 'ادمین و آرنای زنده',
    homeCardAdminDesc:
      'تماشای رقابت زنده موتور پیران با Stockfish Max و مشاهده بنچمارک Elo و ماتریس سردرگمی مدل.',
    coachesSectionTitle: 'استادها و هوش مصنوعی پیران',
    grandmastersSectionTitle: '۱۰ استاد بزرگ برتر شطرنج جهان (ریتینگ واقعی FIDE)',
    exploringEvaluating: 'در حال محاسبه ارزیابی شاخه جایگزین...',
    exploringEvalPrefix: 'در حال بررسی شاخه جایگزین. ارزیابی فعلی:',
    exploringPvPrefix: 'بهترین حرکت اصلی:',
    themeDark: 'تیره',
    themeLight: 'روشن',
    dashboardTitle: 'میز کار تحلیل',
    dashboardSubtitle:
      'متن یا داده PGN بازی خود را وارد کنید تا تمام موقعیت‌ها با Stockfish تحلیل و حرکت‌ها دسته‌بندی شوند.',
    pgnInputTitle: 'ورود PGN',
    pgnPlaceholder: 'متن PGN بازی (هدرها و حرکت‌ها) را اینجا قرار دهید...',
    uploadPgnFile: 'آپلود PGN',
    loadSamplePgn: 'نمونه بازی',
    analyzeButton: 'تحلیل بازی',
    analyzingButton: 'در حال شروع...',
    analysisLevelLabel: 'سطح تحلیل',
    recentGamesTitle: 'بازی‌های اخیر',
    noGamesYet: 'هنوز بازی‌ای ثبت نشده است. برای شروع یک PGN وارد کنید.',
    analyzedGamesStat: 'بازی‌های تحلیل‌شده',
    averageAccuracyStat: 'کل بازی‌های نشست',
    activeModelStat: 'مدل طبقه‌بندی',
    openReview: 'مشاهده تحلیل',
    analyzedBadge: 'تحلیل‌شده',
    pendingBadge: 'در انتظار تحلیل',
    pliesCount: 'نیم‌حرکت',
    white: 'سفید',
    black: 'سیاه',
    moveListTitle: 'لیست حرکت‌ها',
    engineAnalysisTitle: 'تحلیل موتور',
    gameStatisticsTitle: 'آمار بازی',
    evaluationChartTitle: 'نمودار ارزیابی',
    evaluationLabel: 'ارزیابی',
    bestMoveLabel: 'بهترین حرکت',
    cplLabel: 'افت سانتی‌پاون',
    epLossLabel: 'افت امتیاز مورد انتظار',
    depthLabel: 'عمق جستجو',
    principalVariationLabel: 'خط اصلی (PV)',
    classificationLabel: 'دسته‌بندی',
    mlPredictionLabel: 'پیش‌بینی مدل ML',
    reasonsLabel: 'دلایل تصمیم',
    playersLabel: 'بازیکنان',
    accuracyLabel: 'دقت',
    flipBoard: 'چرخش صفحه',
    bestMoveArrow: 'فلش بهترین حرکت',
    resetExploration: 'بازگشت به بازی',
    exploringLine: 'در حال بررسی حرکت جایگزین',
    startPosition: 'شروع',
    previousMove: 'قبلی',
    nextMove: 'بعدی',
    firstMove: 'ابتدا',
    lastMove: 'انتها',
    analysisProgress: 'پیشرفت تحلیل',
    selectGamePrompt: 'برای مرور بازی، ابتدا یک بازی را از داشبورد انتخاب کنید.',
    chessComLookupTitle: 'دریافت بازی‌ها از Chess.com',
    chessComUsernamePlaceholder: 'نام کاربری Chess.com را وارد کنید (مثلاً hikaru)...',
    chessComFetchButton: 'دریافت بازی‌ها',
    chessComFetching: 'در حال دریافت...',
    chessComReviewedOnly: 'فقط بازی‌های ریویوشده در Chess.com',
    chessComReviewedBadge: 'ریویوشده در Chess.com',
    chessComNoGames: 'بازی متناسبی برای این کاربر پیدا نشد.',
    chessComPublicApiNote:
      'API عمومی Chess.com دقت (Accuracy) بازی‌های ریویوشده را برمی‌گرداند؛ برچسب حرکت‌به‌حرکت برای آموزش مدل ML نیازمند خروجی مجاز Game Review است.',
    pieceSetLabel: 'مهره‌ها',
    boardThemeLabel: 'تم صفحه',
    coachLabel: 'استاد',
    playTitle: 'بازی زنده با استادها و ربات‌ها',
    playSubtitle:
      'یکی از استادها را بر اساس ریتینگ (Elo) انتخاب کنید، بازی کنید و بعد از هر حرکت توضیح همان استاد را ببینید.',
    playAsWhite: 'بازی با سفید',
    playAsBlack: 'بازی با سیاه',
    playAsRandom: 'تصادفی (رندوم)',
    timeControlLabel: 'زمان بازی',
    unlimitedTime: 'بدون محدودیت زمان',
    minutesShort: 'دقیقه',
    resign: 'تسلیم (ریزاین)',
    confirmResign: 'تایید تسلیم؟',
    resignedMessage: 'شما تسلیم شدید',
    timeoutMessage: 'اتمام وقت',
    drawMessage: 'بازی مساوی شد',
    youLabel: 'شما',
    newGame: 'بازی جدید',
    startMatch: 'شروع بازی',
    changeOpponent: 'تغییر حریف',
    selectOpponentPrompt: '۱. حریف و رنگ مهره‌های خود را انتخاب کنید و سپس بازی را شروع کنید',
    coachThinking: 'استاد در حال فکر کردن...',
    analyzeInReview: 'تحلیل کامل در Game Review',
    gameOverLabel: 'پایان بازی',
    checkAlert: 'کیش!',
    checkmateAlert: 'کیش و مات!',
    whiteWins: 'سفید با کیش و مات برنده شد',
    blackWins: 'سیاه با کیش و مات برنده شد',
    whiteWon: 'سفید برنده شد',
    blackWon: 'سیاه برنده شد',
    soundOn: 'صدا روشن',
    soundOff: 'بی‌صدا',
    adminTitle: 'ادمین · بنچمارک مدل و مقایسه با Stockfish',
    adminSubtitle:
      'بررسی پارامترهای مدل ML، توزیع دیتاست، دقت هر کلاس و میزان نزدیکی به ارزیابی Stockfish.',
    adminModelParams: 'پارامترهای مدل و دیتاست',
    adminStockfishComparison: 'مقایسه با Stockfish',
    adminPerClassMetrics: 'عملکرد در هر کلاس (در برابر مرجع Stockfish)',
    adminConfusionMatrix: 'ماتریس سردرگمی (Confusion Matrix)',
    adminEstimatedElo: 'تخمین ریتینگ (Elo)',
    adminExactAgreement: 'تطابق با Stockfish',
    adminDatasetSize: 'حجم دیتاست',
    adminMacroF1: 'Macro F1',
    arenaTitle: 'آرنای زنده · مدل پیران در برابر Stockfish (بالاترین سطح)',
    arenaSubtitle:
      'رقابت زنده مدل آموزش‌دیده پیران را در برابر قوی‌ترین سطح Stockfish تماشا کنید.',
    arenaStart: 'شروع مسابقه',
    arenaPause: 'توقف موقت',
    arenaReset: 'شروع مجدد',
    arenaPiranWhite: 'مدل پیران: سفید',
    arenaPiranBlack: 'مدل پیران: سیاه',
    arenaPiranTurn: 'مدل پیران در حال انتخاب حرکت...',
    arenaStockfishTurn: 'Stockfish (بالاترین لول) در حال فکر کردن...',
    arenaPiranWon: 'مدل پیران برنده شد',
    arenaStockfishWon: 'Stockfish Max برنده شد',
    arenaDrawResult: 'بازی مساوی شد',
    arenaReasonCheckmate: 'کیش و مات',
    arenaReasonStalemate: 'پات',
    arenaReasonThreefold: 'تکرار سه‌گانه وضعیت',
    arenaReasonInsufficient: 'کمبود مهره برای مات',
    arenaReasonFiftyMoves: 'قانون ۵۰ حرکت',
    arenaReasonMoveLimit: 'سقف ۲۰۰ حرکت بدون پایان قطعی',
    boardThemes: {
      piran: 'پیران (فیروزه‌ای)',
      classic: 'سبز کلاسیک',
      walnut: 'چوب گردو',
      slate: 'خاکستری',
    },
    levels: {
      quick: 'سریع (عمق ۱۲)',
      normal: 'استاندارد (عمق ۱۸)',
      deep: 'عمیق (عمق ۲۲)',
    },
    jobStatuses: {
      pending: 'در انتظار',
      queued: 'در صف',
      running: 'در حال اجرا',
      completed: 'تکمیل‌شده',
      failed: 'ناموفق',
      cancelled: 'لغوشده',
    },
    classifications: {
      best: 'بهترین',
      excellent: 'عالی',
      good: 'خوب',
      inaccuracy: 'نادقیق',
      mistake: 'اشتباه',
      blunder: 'اشتباه فاحش',
      great: 'درخشانِ مهم',
      brilliant: 'شاهکار',
      miss: 'فرصت ازدست‌رفته',
    },
  },
};
