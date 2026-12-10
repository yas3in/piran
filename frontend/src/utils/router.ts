import type { PageView } from '../stores/reviewStore';

export interface RouteMatch {
  page: PageView;
  gameId?: string;
}

export function parsePathname(pathname: string): RouteMatch {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/' || clean === '/home') {
    return { page: 'home' };
  }
  if (clean === '/dashboard') {
    return { page: 'dashboard' };
  }
  if (clean === '/play') {
    return { page: 'play' };
  }
  if (clean === '/admin') {
    return { page: 'admin' };
  }
  if (clean === '/review') {
    return { page: 'review' };
  }
  if (clean.startsWith('/review/')) {
    const gameId = decodeURIComponent(clean.slice('/review/'.length));
    return { page: 'review', gameId: gameId || undefined };
  }
  return { page: 'home' };
}

export function pathForPage(page: PageView, gameId?: string | null): string {
  switch (page) {
    case 'home':
      return '/';
    case 'dashboard':
      return '/dashboard';
    case 'play':
      return '/play';
    case 'admin':
      return '/admin';
    case 'review':
      return gameId ? `/review/${encodeURIComponent(gameId)}` : '/review';
  }
}

export function pushRoute(page: PageView, gameId?: string | null): void {
  if (typeof window === 'undefined') return;
  const target = pathForPage(page, gameId);
  if (window.location.pathname !== target) {
    window.history.pushState({ page, gameId: gameId ?? null }, '', target);
  }
}
