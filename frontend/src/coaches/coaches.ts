import type { Locale } from '../stores/reviewStore';
import type { ClassifiedPly, WhiteEvaluation } from '../types/piran';
import { formatWhiteEval } from '../utils/chessHelpers';

export type CoachId =
  | 'star'
  | 'stefan'
  | 'mamadou-uchiha'
  | 'soozi-jr'
  | 'elfo'
  | 'matriarch'
  | 'amirhossein'
  | 'mustache'
  | 'soozi'
  | 'diyar'
  | 'moji'
  | 'mab-cr'
  | 'bober'
  | 'matin-khan'
  | 'piran'
  | 'gm-carlsen'
  | 'gm-caruana'
  | 'gm-nakamura'
  | 'gm-sindarov'
  | 'gm-weiyi'
  | 'gm-so'
  | 'gm-firouzja'
  | 'gm-giri'
  | 'gm-abdusattorov'
  | 'gm-praggnanandhaa';

export type OpponentCategory = 'coach' | 'grandmaster';

export interface CoachProfile {
  id: CoachId;
  elo: number;
  avatar: string;
  category: OpponentCategory;
  usesPiranEngine?: boolean;
  name: Record<Locale, string>;
  title: Record<Locale, string>;
}

export const COACHES: CoachProfile[] = [
  {
    id: 'star',
    elo: 100,
    avatar: '/coaches/star.jpg',
    category: 'coach',
    name: { en: 'Star', fa: 'استاد ستاره' },
    title: { en: 'Friendly & Fun Coach', fa: 'مربی صمیمی و پرانرژی' },
  },
  {
    id: 'stefan',
    elo: 200,
    avatar: '/coaches/stefan.jpg',
    category: 'coach',
    name: { en: 'Stefan', fa: 'استاد استفان' },
    title: { en: 'Casual & Cheerful Coach', fa: 'مربی خوش‌برخورد و سرزنده' },
  },
  {
    id: 'mamadou-uchiha',
    elo: 300,
    avatar: '/coaches/mamadou-uchiha.jpg',
    category: 'coach',
    name: { en: 'Mamadou Uchiha', fa: 'استاد ممدو اوچیها' },
    title: { en: 'Sharp Instinct & Energy Coach', fa: 'مربی پرانرژی و تیزبین' },
  },
  {
    id: 'soozi-jr',
    elo: 400,
    avatar: '/coaches/soozi-jr.jpg',
    category: 'coach',
    name: { en: 'Soozi JR', fa: 'استاد سوزی جونیور' },
    title: { en: 'Aggressive & Blitz Coach', fa: 'مربی تهاجمی و بلیتس' },
  },
  {
    id: 'elfo',
    elo: 500,
    avatar: '/coaches/elfo.jpg',
    category: 'coach',
    name: { en: 'Elfo', fa: 'استاد الفو' },
    title: { en: 'Smart & Quirky Coach', fa: 'مربی باهوش و خوش‌فکر' },
  },
  {
    id: 'matriarch',
    elo: 600,
    avatar: '/coaches/matriarch.jpg',
    category: 'coach',
    name: { en: 'The Matriarch', fa: 'خانم بزرگ' },
    title: { en: 'Calm & Wise Tactician', fa: 'مربی باوقار و حسابگر' },
  },
  {
    id: 'amirhossein',
    elo: 700,
    avatar: '/coaches/amirhossein.jpg',
    category: 'coach',
    name: { en: 'AmirHossein', fa: 'استاد امیرحسین' },
    title: { en: 'Focused & Disciplined Coach', fa: 'مربی منظم و دقیق' },
  },
  {
    id: 'mustache',
    elo: 800,
    avatar: '/coaches/mustache.jpg',
    category: 'coach',
    name: { en: 'Mustache', fa: 'استاد سیبیل' },
    title: { en: 'Tactical & Practical Coach', fa: 'مربی تاکتیکی و عمل‌گرا' },
  },
  {
    id: 'soozi',
    elo: 1000,
    avatar: '/coaches/soozi.jpg',
    category: 'coach',
    name: { en: 'Soozi', fa: 'استاد سوزی' },
    title: { en: 'Opening & Theory Coach', fa: 'مربی گشایش و تئوری' },
  },
  {
    id: 'diyar',
    elo: 1200,
    avatar: '/coaches/diyar.jpg',
    category: 'coach',
    name: { en: 'Diyar', fa: 'استاد دیار' },
    title: { en: 'Fearless & Sharp Coach', fa: 'مربی جسور و تیزبین' },
  },
  {
    id: 'moji',
    elo: 1400,
    avatar: '/coaches/moji.jpg',
    category: 'coach',
    name: { en: 'Moji', fa: 'استاد موجی' },
    title: { en: 'Creative & Dynamic Coach', fa: 'مربی خلاق و پویا' },
  },
  {
    id: 'mab-cr',
    elo: 1600,
    avatar: '/coaches/mab-cr.jpg',
    category: 'coach',
    name: { en: 'Mab CR', fa: 'استاد ماب سی ار' },
    title: { en: 'Defense & Counterattack Coach', fa: 'مربی دفاع و ضدحمله' },
  },
  {
    id: 'bober',
    elo: 1800,
    avatar: '/coaches/bober.jpg',
    category: 'coach',
    name: { en: 'Bober', fa: 'استاد بوبر' },
    title: { en: 'Positional & Strategic Coach', fa: 'مربی استراتژیک و پوزیشنی' },
  },
  {
    id: 'matin-khan',
    elo: 2200,
    avatar: '/coaches/matin-khan.jpg',
    category: 'coach',
    name: { en: 'Matin Khan', fa: 'استاد متین خان' },
    title: { en: 'Calculation & Endgame Coach', fa: 'مربی محاسبه و آخربازی' },
  },
  {
    id: 'piran',
    elo: 2323,
    avatar: '/coaches/piran.jpg',
    category: 'coach',
    usesPiranEngine: true,
    name: { en: 'Piran (AI Model)', fa: 'حکیم پیران (مدل پیران)' },
    title: {
      en: 'Piran HalfKA NNUE + Lazy SMP Engine',
      fa: 'موتور اختصاصی پیران (HalfKA + Lazy SMP)',
    },
  },
  // --- Section 2: Top 10 World Chess Grandmasters (Real FIDE Classical Ratings) ---
  {
    id: 'gm-carlsen',
    elo: 2804,
    avatar: '/coaches/gm-carlsen.jpg',
    category: 'grandmaster',
    name: { en: 'Magnus Carlsen', fa: 'مگنوس کارلسن' },
    title: { en: 'World #1 • NOR (FIDE 2804)', fa: 'رتبه ۱ جهان • نروژ' },
  },
  {
    id: 'gm-caruana',
    elo: 2792,
    avatar: '/coaches/gm-caruana.jpg',
    category: 'grandmaster',
    name: { en: 'Fabiano Caruana', fa: 'فابیانو کاروانا' },
    title: { en: 'World #2 • USA (FIDE 2792)', fa: 'رتبه ۲ جهان • آمریکا' },
  },
  {
    id: 'gm-nakamura',
    elo: 2792,
    avatar: '/coaches/gm-nakamura.jpg',
    category: 'grandmaster',
    name: { en: 'Hikaru Nakamura', fa: 'هیکارو ناکامورا' },
    title: { en: 'World #2 • USA (FIDE 2792)', fa: 'رتبه ۲ جهان • آمریکا' },
  },
  {
    id: 'gm-sindarov',
    elo: 2782,
    avatar: '/coaches/gm-sindarov.jpg',
    category: 'grandmaster',
    name: { en: 'Javokhir Sindarov', fa: 'جاووهیر سینداروف' },
    title: { en: 'World #4 • UZB (FIDE 2782)', fa: 'رتبه ۴ جهان • ازبکستان' },
  },
  {
    id: 'gm-weiyi',
    elo: 2758,
    avatar: '/coaches/gm-weiyi.jpg',
    category: 'grandmaster',
    name: { en: 'Wei Yi', fa: 'وی یی' },
    title: { en: 'World #5 • CHN (FIDE 2758)', fa: 'رتبه ۵ جهان • چین' },
  },
  {
    id: 'gm-so',
    elo: 2757,
    avatar: '/coaches/gm-so.jpg',
    category: 'grandmaster',
    name: { en: 'Wesley So', fa: 'وسلی سو' },
    title: { en: 'World #6 • USA (FIDE 2757)', fa: 'رتبه ۶ جهان • آمریکا' },
  },
  {
    id: 'gm-firouzja',
    elo: 2756,
    avatar: '/coaches/gm-firouzja.jpg',
    category: 'grandmaster',
    name: { en: 'Alireza Firouzja', fa: 'علیرضا فیروزجا' },
    title: { en: 'World #7 • FRA (FIDE 2756)', fa: 'رتبه ۷ جهان • فرانسه' },
  },
  {
    id: 'gm-giri',
    elo: 2756,
    avatar: '/coaches/gm-giri.jpg',
    category: 'grandmaster',
    name: { en: 'Anish Giri', fa: 'آنیش گیری' },
    title: { en: 'World #7 • NED (FIDE 2756)', fa: 'رتبه ۷ جهان • هلند' },
  },
  {
    id: 'gm-abdusattorov',
    elo: 2751,
    avatar: '/coaches/gm-abdusattorov.jpg',
    category: 'grandmaster',
    name: { en: 'Nodirbek Abdusattorov', fa: 'نودیربک عبدالستاروف' },
    title: { en: 'World #9 • UZB (FIDE 2751)', fa: 'رتبه ۹ جهان • ازبکستان' },
  },
  {
    id: 'gm-praggnanandhaa',
    elo: 2751,
    avatar: '/coaches/gm-praggnanandhaa.jpg',
    category: 'grandmaster',
    name: { en: 'R. Praggnanandhaa', fa: 'پراگناناندا' },
    title: { en: 'World #9 • IND (FIDE 2751)', fa: 'رتبه ۹ جهان • هند' },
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
      if (coachId === 'diyar') {
        return `درود! من دیار هستم. بیایید ترکیب‌های تیز و لحظات سرنوشت‌ساز بازی را بررسی کنیم!${accNote}`;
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
      if (coachId === 'star') {
        return `سلام! من ستاره هستم. بدون استرس و با انرژی بریم سراغ بررسی حرکت‌های بازی!${accNote}`;
      }
      if (coachId === 'stefan') {
        return `سلام رفیق! من استفان هستم. بیا با خیال راحت هر حرکت رو دونه به دونه ببینیم.${accNote}`;
      }
      if (coachId === 'mamadou-uchiha') {
        return `سلام! من ممدو اوچیها هستم. با چشم تیزبین بریم ببینیم کجا می‌تونیم حریف رو غافلگیر کنیم!${accNote}`;
      }
      if (coachId === 'elfo') {
        return `سلام! من الفو هستم. بیا با تمرکز و دقت مرکز صفحه و گسترش مهره‌ها رو چک کنیم.${accNote}`;
      }
      if (coachId === 'matriarch') {
        return `خوش آمدی! من خانم بزرگ هستم. با صبر و دقت تمام تهدیدها و چنگال‌های صفحه را پیدا می‌کنیم.${accNote}`;
      }
      if (coachId === 'amirhossein') {
        return `سلام! من امیرحسین هستم. بیایید با نظم و برنامه‌ریزی ستون‌های باز و امنیت شاه را بررسی کنیم.${accNote}`;
      }
      if (coachId === 'piran') {
        return `درود بر تو! من حکیم پیران هستم. بیایید با دقت موتور HalfKA تمام ظرافت‌های پوزیشن را بررسی کنیم.${accNote}`;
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
    if (coachId === 'diyar') {
      return `Hey! I'm Coach Diyar. Let's analyze the sharpest combinations and turning points.${accNote}`;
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
    if (coachId === 'star') {
      return `Hi! I'm Coach Star. Let's have fun and review your game step by step!${accNote}`;
    }
    if (coachId === 'stefan') {
      return `Hey there! I'm Coach Stefan. Let's keep it relaxed and walk through your moves together.${accNote}`;
    }
    if (coachId === 'mamadou-uchiha') {
      return `Yo! I'm Mamadou Uchiha. Let's spot every hidden tactic on the board together!${accNote}`;
    }
    if (coachId === 'elfo') {
      return `Hi! I'm Coach Elfo. Let's check your center control and piece development step by step.${accNote}`;
    }
    if (coachId === 'matriarch') {
      return `Welcome! I am The Matriarch. Let's spot every fork and tactical nuance with patience.${accNote}`;
    }
    if (coachId === 'amirhossein') {
      return `Hi! I'm Coach AmirHossein. Let's inspect king safety, open files, and solid plans.${accNote}`;
    }
    if (coachId === 'piran') {
      return `Greetings! I am Piran. Let's examine every tactical and positional nuance with my HalfKA engine.${accNote}`;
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
