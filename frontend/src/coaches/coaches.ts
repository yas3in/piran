import type { Locale } from '../stores/reviewStore';
import type { ClassifiedPly, WhiteEvaluation } from '../types/piran';
import { formatWhiteEval } from '../utils/chessHelpers';

export type CoachId =
  | 'mustache'
  | 'bober'
  | 'matin-khan'
  | 'soozi'
  | 'soozi-jr'
  | 'mab-cr'
  | 'moji';

export interface CoachProfile {
  id: CoachId;
  elo: number;
  avatar: string;
  name: Record<Locale, string>;
  title: Record<Locale, string>;
}

export const COACHES: CoachProfile[] = [
  {
    id: 'soozi-jr',
    elo: 800,
    avatar: '/coaches/soozi-jr.jpg',
    name: {
      en: 'Soozi JR',
      fa: 'استاد سوزی جونیور',
    },
    title: {
      en: 'Aggressive & Blitz Coach',
      fa: 'مربی تهاجمی و بلیتس',
    },
  },
  {
    id: 'mustache',
    elo: 1000,
    avatar: '/coaches/mustache.jpg',
    name: {
      en: 'Mustache',
      fa: 'استاد سیبیل',
    },
    title: {
      en: 'Tactical & Practical Coach',
      fa: 'مربی تاکتیکی و عمل‌گرا',
    },
  },
  {
    id: 'soozi',
    elo: 1200,
    avatar: '/coaches/soozi.jpg',
    name: {
      en: 'Soozi',
      fa: 'استاد سوزی',
    },
    title: {
      en: 'Opening & Theory Coach',
      fa: 'مربی گشایش و تئوری',
    },
  },
  {
    id: 'moji',
    elo: 1350,
    avatar: '/coaches/moji.jpg',
    name: {
      en: 'Moji',
      fa: 'استاد موجی',
    },
    title: {
      en: 'Creative & Dynamic Coach',
      fa: 'مربی خلاق و پویا',
    },
  },
  {
    id: 'mab-cr',
    elo: 1450,
    avatar: '/coaches/mab-cr.jpg',
    name: {
      en: 'Mab CR',
      fa: 'استاد ماب سی ار',
    },
    title: {
      en: 'Defense & Counterattack Coach',
      fa: 'مربی دفاع و ضدحمله',
    },
  },
  {
    id: 'bober',
    elo: 1650,
    avatar: '/coaches/bober.jpg',
    name: {
      en: 'Bober',
      fa: 'استاد بوبر',
    },
    title: {
      en: 'Positional & Strategic Coach',
      fa: 'مربی استراتژیک و پوزیشنی',
    },
  },
  {
    id: 'matin-khan',
    elo: 1900,
    avatar: '/coaches/matin-khan.jpg',
    name: {
      en: 'Matin Khan',
      fa: 'استاد متین خان',
    },
    title: {
      en: 'Calculation & Endgame Coach',
      fa: 'مربی محاسبه و آخربازی',
    },
  },
];

export function getCoachById(id: CoachId): CoachProfile {
  return COACHES.find((c) => c.id === id) ?? COACHES[0]!;
}

export function generateCoachCommentary(
  coachId: CoachId,
  ply: ClassifiedPly | null,
  locale: Locale,
  whiteAccuracy?: number,
  blackAccuracy?: number,
): string {
  if (!ply) {
    if (locale === 'fa') {
      const accNote =
        whiteAccuracy !== undefined && blackAccuracy !== undefined
          ? ` دقت سفید ${whiteAccuracy.toFixed(1)}٪ و سیاه ${blackAccuracy.toFixed(1)}٪ بود.`
          : '';
      if (coachId === 'bober') {
        return `درود! من استاد بوبر هستم. بیا ساختار و طرح بازی را حرکت‌به‌حرکت بررسی کنیم.${accNote}`;
      }
      if (coachId === 'matin-khan') {
        return `خوش آمدی! من متین خان هستم. بیایید محاسبه‌ها و لحظات حساس بازی را دقیق چک کنیم.${accNote}`;
      }
      if (coachId === 'soozi') {
        return `سلام! من استاد سوزی هستم. بیا ببینیم از گشایش تا میانه بازی چطور طرح‌ریزی کردی.${accNote}`;
      }
      if (coachId === 'soozi-jr') {
        return `ایول! من سوزی جونیور هستم. بریم ببینیم کجاها حمله کردی و کجاها رقیب رو غافلگیر کردی!${accNote}`;
      }
      if (coachId === 'mab-cr') {
        return `سلام! من ماب سی ار هستم. بیایید ببینیم چطور دفاع کردی و کجا می‌شد ضدحمله زد.${accNote}`;
      }
      if (coachId === 'moji') {
        return `سلام! من موجی هستم. بیایید ایده‌های خلاقانه و پویایی مهره‌ها را بررسی کنیم!${accNote}`;
      }
      return `سلام! من استاد سیبیل هستم. روی هر حرکت کلیک کن تا باهم بررسیش کنیم.${accNote}`;
    }
    const accNote =
      whiteAccuracy !== undefined && blackAccuracy !== undefined
        ? ` White played at ${whiteAccuracy.toFixed(1)}% accuracy and Black at ${blackAccuracy.toFixed(1)}%.`
        : '';
    if (coachId === 'bober') {
      return `Hello! I'm Coach Bober. Let's analyze the plans and positional flow move by move.${accNote}`;
    }
    if (coachId === 'matin-khan') {
      return `Welcome! I'm Matin Khan. Let's calculate the critical moments of this game together.${accNote}`;
    }
    if (coachId === 'soozi') {
      return `Hi! I'm Coach Soozi. Let's review your opening ideas and middlegame transitions.${accNote}`;
    }
    if (coachId === 'soozi-jr') {
      return `Yo! I'm Soozi JR. Let's check the sharpest attacks and fastest tactical shots in your game!${accNote}`;
    }
    if (coachId === 'mab-cr') {
      return `Hey! I'm Mab CR. Let's inspect your defensive resources and counterattacking chances.${accNote}`;
    }
    if (coachId === 'moji') {
      return `Hey! I'm Coach Moji. Let's look at the creative ideas and dynamic piece play!${accNote}`;
    }
    return `Hey! I'm Coach Mustache. Click any move and let's break it down together.${accNote}`;
  }

  const { analysis, classification } = ply;
  const move = analysis.actual_move_san;
  const best = analysis.best_move_uci;
  const isEngineTopMove = analysis.actual_move_uci === analysis.best_move_uci;
  const cpl = analysis.centipawn_loss;
  const evalStr = formatWhiteEval(analysis.evaluation_after);
  const cls = classification.classification;

  if (locale === 'fa') {
    switch (cls) {
      case 'brilliant':
        return `عجب حرکتی! ${move} یک شاهکار واقعی با قربانی حساب‌شده بود و ارزیابی روی ${evalStr} ایستاد.`;
      case 'great':
        return `${move} تنها حرکت درست در این پوزیشن حساس بود! بقیه گزینه‌ها برتری را از دست می‌دادند (${evalStr}).`;
      case 'best':
        return isEngineTopMove
          ? `${move} دقیقاً بهترین انتخاب موتور است. کنترل پوزیشن حفظ شد (ارزیابی: ${evalStr}).`
          : `${move} از نظر ارزیابی هم‌سطح بهترین حرکت موتور (${evalStr}) است.`;
      case 'excellent':
        return cpl === 0
          ? `${move} حرکت فوق‌العاده و هم‌ارز با گزینه اول موتور (${best}) است (ارزیابی: ${evalStr}).`
          : `${move} حرکت بسیار محکم و دقیقی است (فقط ${cpl} سانتی‌پاون افت). گزینه اول موتور ${best} بود.`;
      case 'good':
        return `${move} حرکت قابل قبولی است، هرچند با ${best} می‌شد فشار بیشتری آورد (ارزیابی: ${evalStr}).`;
      case 'inaccuracy':
        return `${move} کمی نادقیق بود (${cpl} سانتی‌پاون افت). بهتر بود ${best} را بازی کنی تا برتری حفظ شود.`;
      case 'mistake':
        return `${move} یک اشتباه مهم است که ${cpl} سانتی‌پاون از امتیازت کم کرد! حرکت درست ${best} بود.`;
      case 'blunder':
        return `وای! ${move} یک اشتباه فاحش بود (${cpl} سانتی‌پاون افت، ارزیابی: ${evalStr}). با ${best} بازی کاملاً در کنترل بود.`;
      case 'miss':
        return `حیف شد! با ${move} یک فرصت تاکتیکی بزرگ را از دست دادی؛ ${best} ضربه تعیین‌کننده‌ای می‌زد.`;
    }
  }

  switch (cls) {
    case 'brilliant':
      return `What a find! ${move} is a brilliant sacrifice that keeps the evaluation at ${evalStr}.`;
    case 'great':
      return `${move} was the only winning move in a sharp position! Any alternative would slip (${evalStr}).`;
    case 'best':
      return isEngineTopMove
        ? `${move} is the engine's top choice, keeping full control of the board (${evalStr}).`
        : `${move} holds the exact top engine evaluation (${evalStr}).`;
    case 'excellent':
      return cpl === 0
        ? `${move} is an excellent choice, virtually equal to the top engine move ${best} (${evalStr}).`
        : `${move} is very strong (only ${cpl} cp loss). The top engine line was ${best}.`;
    case 'good':
      return `${move} is a solid practical move, though ${best} kept slightly more pressure (${evalStr}).`;
    case 'inaccuracy':
      return `${move} is a slight inaccuracy (${cpl} cp loss). Playing ${best} was cleaner here.`;
    case 'mistake':
      return `${move} is a costly mistake, dropping ${cpl} cp. ${best} was much stronger.`;
    case 'blunder':
      return `Ouch! ${move} is a blunder (${cpl} cp loss, eval ${evalStr}). ${best} kept things safe.`;
    case 'miss':
      return `Missed chance! ${move} let a big tactical blow slip — ${best} was decisive here.`;
  }
}

export function generateLiveMoveCommentary(
  coachId: CoachId,
  moveSan: string | null,
  evalObj: WhiteEvaluation,
  isCheck: boolean,
  isCheckmate: boolean,
  locale: Locale,
): string {
  const coach = getCoachById(coachId);
  if (!moveSan) {
    return locale === 'fa'
      ? `آماده بازی هستی؟ من ${coach.name.fa} (ریتینگ ${coach.elo}) هستم. حرکت اول با توست!`
      : `Ready to play? I'm ${coach.name.en} (${coach.elo} Elo). Make your move whenever you're ready!`;
  }

  const evalStr = formatWhiteEval(evalObj);
  if (locale === 'fa') {
    if (isCheckmate) {
      return `کیش و مات با ${moveSan}! بازی تمام شد.`;
    }
    if (isCheck) {
      return `من ${moveSan} بازی کردم و شاهت در کیش است! حواست به دفاع باشد (ارزیابی: ${evalStr}).`;
    }
    return `من با ${moveSan} جواب دادم تا مرکز و مهره‌هایم فعال بمانند. ارزیابی الان روی ${evalStr} است — نوبت توست!`;
  }

  if (isCheckmate) {
    return `Checkmate with ${moveSan}! Great game.`;
  }
  if (isCheck) {
    return `I played ${moveSan} with check! Watch your king safety (eval: ${evalStr}).`;
  }
  return `I answered with ${moveSan} to keep my pieces active. Evaluation is ${evalStr} — your move!`;
}
