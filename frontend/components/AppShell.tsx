'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BarChart3, Home, LogIn, LogOut, Radio, Shield, Trophy } from 'lucide-react';
import { cn } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';
import { Avatar, Logo } from '@/components/ui';

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

const NAV: NavItem[] = [
  { href: '/dashboard', label: 'Home', icon: Home },
  { href: '/matches/demo', label: 'Live Match', icon: Radio },
  { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { href: '/admin', label: 'Admin', icon: Shield, adminOnly: true },
];

const MOBILE_NAV: NavItem[] = [
  { href: '/dashboard', label: 'Home', icon: Home },
  { href: '/matches/demo', label: 'Live', icon: Radio },
  { href: '/leaderboard', label: 'Ranks', icon: Trophy },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const isActive = (href: string) => pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
  const items = NAV.filter((n) => !n.adminOnly || user?.role === 'ADMIN');

  const handleLogout = () => {
    logout();
    router.push('/');
  };

  return (
    <div className="min-h-dvh">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-white/[0.07] bg-navy-900/80 px-3 py-5 backdrop-blur lg:flex">
        <div className="px-2">
          <Logo />
        </div>
        <nav className="mt-8 flex flex-1 flex-col gap-1" aria-label="Main navigation">
          {items.map((item) => (
            <Link key={item.href} href={item.href} className={cn('nav-link', isActive(item.href) && 'nav-link-active')} aria-current={isActive(item.href) ? 'page' : undefined}>
              <item.icon className="h-[18px] w-[18px]" />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
          {user ? (
            <>
              <div className="flex items-center gap-2.5">
                <Avatar name={user.name} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">{user.name}</p>
                  <p className="truncate text-xs text-ink-muted">{user.role === 'ADMIN' ? 'Admin' : 'Fan'}</p>
                </div>
              </div>
              <button type="button" onClick={handleLogout} className="btn-ghost btn-sm mt-3 w-full">
                <LogOut className="h-3.5 w-3.5" /> Log out
              </button>
            </>
          ) : (
            <Link href="/login" className="btn-primary btn-sm w-full">
              <LogIn className="h-3.5 w-3.5" /> Log in
            </Link>
          )}
        </div>
        <p className="mt-4 px-2 text-[11px] leading-relaxed text-ink-faint">Ball-by-ball updates, over predictions and AI insights. Built for match night.</p>
      </aside>

      {/* Mobile header */}
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-navy-950/85 backdrop-blur lg:hidden">
        <div className="flex h-14 items-center justify-between px-4">
          <Logo />
          {user ? (
            <button type="button" onClick={handleLogout} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-medium text-ink-muted hover:bg-white/5 hover:text-ink" aria-label="Log out">
              <Avatar name={user.name} className="h-7 w-7 text-[10px]" />
              <LogOut className="h-3.5 w-3.5" />
            </button>
          ) : (
            <Link href="/login" className="btn-primary btn-sm">
              Log in
            </Link>
          )}
        </div>
      </header>

      <div className="lg:pl-60">
        <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-5 sm:px-6 lg:pb-10 lg:pt-7">{children}</main>
      </div>

      {/* Mobile bottom navigation */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t border-white/[0.07] bg-navy-900/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-4">
          {[
            ...MOBILE_NAV,
            ...(user?.role === 'ADMIN' ? [NAV[3]] : [{ href: '/leaderboard', label: 'Stats', icon: BarChart3 }]),
          ].map((item) => (
            <Link
              key={item.label}
              href={item.href}
              className={cn(
                'flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition-colors',
                isActive(item.href) ? 'text-electric-400' : 'text-ink-muted hover:text-ink',
              )}
              aria-current={isActive(item.href) ? 'page' : undefined}
            >
              <item.icon className="h-5 w-5" />
              {item.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
