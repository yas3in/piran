import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cpu, User } from 'lucide-react';
import { COACHES } from '../coaches/coaches';
import type { PlayerColor } from '../types/piran';

interface PlayerAvatarProps {
  name: string;
  side: PlayerColor;
}

const NON_CHESSCOM_NAMES = new Set([
  'white',
  'black',
  'you',
  'unknown',
  'player',
  'سفید',
  'سیاه',
  'شما',
]);

const COACHES_BY_LENGTH = [...COACHES].sort(
  (a, b) => b.name.en.length - a.name.en.length,
);

function findCoachAvatar(name: string): string | null {
  const lower = name.trim().toLowerCase();
  for (const coach of COACHES_BY_LENGTH) {
    const en = coach.name.en.toLowerCase();
    const fa = coach.name.fa.toLowerCase();
    if (
      lower === en ||
      lower.startsWith(`${en} (`) ||
      lower.includes(fa)
    ) {
      return coach.avatar;
    }
  }
  return null;
}

function looksLikeChessComHandle(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || NON_CHESSCOM_NAMES.has(trimmed.toLowerCase())) {
    return false;
  }
  return /^[a-zA-Z0-9_-]{2,32}$/.test(trimmed);
}

async function fetchChessComAvatar(handle: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://api.chess.com/pub/player/${encodeURIComponent(handle)}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { avatar?: string };
    return data.avatar ?? null;
  } catch {
    return null;
  }
}

export function PlayerAvatar({ name, side }: PlayerAvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const lower = name.trim().toLowerCase();

  const coachAvatar = findCoachAvatar(name);
  const isPiran = lower.includes('piran') || lower.includes('پیران');
  const isStockfish = lower.includes('stockfish') || lower.includes('استاک');
  const isGenericYou = lower === 'you' || lower === 'شما';
  const canQueryChessCom =
    !coachAvatar && !isPiran && !isStockfish && looksLikeChessComHandle(name);

  const handle = lower;
  const avatarQuery = useQuery({
    queryKey: ['chesscom-avatar', handle],
    queryFn: () => fetchChessComAvatar(handle),
    enabled: canQueryChessCom,
    staleTime: 1000 * 60 * 30,
    retry: false,
  });

  const frameClass =
    'flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl shadow-sm sm:h-16 sm:w-16';

  if (coachAvatar) {
    return (
      <div className={`${frameClass} bg-white`}>
        <img
          src={coachAvatar}
          alt={name}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  if (isPiran) {
    return (
      <div className={`${frameClass} bg-[#232931]`}>
        <img
          src="/favicon.png"
          alt={name}
          className="h-full w-full object-contain p-1.5"
        />
      </div>
    );
  }

  if (isStockfish) {
    return (
      <div className={`${frameClass} flex-col bg-[#43766C] text-[#F8FAE5]`}>
        <Cpu className="h-7 w-7" />
        <span className="mt-0.5 text-[10px] font-bold tracking-wider uppercase">
          SF
        </span>
      </div>
    );
  }

  const remoteAvatar = avatarQuery.data;
  if (remoteAvatar && failedUrl !== remoteAvatar) {
    return (
      <div className={`${frameClass} bg-[var(--bg-subtle)]`}>
        <img
          src={remoteAvatar}
          alt={name}
          onError={() => setFailedUrl(remoteAvatar)}
          className="h-full w-full object-cover"
        />
      </div>
    );
  }

  if (isGenericYou) {
    return (
      <div
        className={`${frameClass} ${
          side === 'white'
            ? 'bg-[#ede3ca] text-[#232931] dark:bg-[#F8FAE5]'
            : 'bg-[#232931] text-[#F8FAE5]'
        }`}
      >
        <User className="h-7 w-7" />
      </div>
    );
  }

  const initial = name.trim().charAt(0).toUpperCase() || (side === 'white' ? 'W' : 'B');
  return (
    <div
      className={`${frameClass} text-xl font-extrabold ${
        side === 'white'
          ? 'bg-[#ede3ca] text-[#76453B] dark:bg-[#F8FAE5] dark:text-[#232931]'
          : 'bg-[#76453B] text-[#F8FAE5]'
      }`}
    >
      {initial}
    </div>
  );
}
