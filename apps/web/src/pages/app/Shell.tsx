import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { toast } from 'sonner';
import { ClockCounterClockwise, EnvelopeSimple, GearSix, MagnifyingGlass, Moon, SignOut, Sun } from '@phosphor-icons/react';
import { Logo } from '@/components/ui/Brand';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { useTheme } from '@/lib/theme';

function VerifyBanner() {
  const { me } = useAuth();
  const [sending, setSending] = useState(false);
  if (!me || me.emailVerified) return null;
  const resend = async () => {
    setSending(true);
    try {
      await api('/auth/resend-verification', { method: 'POST' });
      toast.success(`New link sent to ${me.email}.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not send the link.');
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="border-b-2 border-on-sticker bg-sunny text-on-sticker">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-5 py-2.5 text-[15px]">
        <EnvelopeSimple size={20} weight="bold" aria-hidden="true" />
        <p className="flex-1 font-medium">
          Confirm your email to run scans. We sent a link to <strong>{me.email}</strong>.
        </p>
        <button type="button" onClick={() => void resend()} disabled={sending} className="font-bold underline underline-offset-4 disabled:opacity-60">
          {sending ? 'Sending…' : 'Send a new link'}
        </button>
      </div>
    </div>
  );
}

const navCls = ({ isActive }: { isActive: boolean }) =>
  cn('inline-flex h-10 items-center gap-2 rounded-full px-4 text-[15px] font-semibold transition-colors', isActive ? 'bg-ink text-canvas' : 'text-ink-soft hover:bg-well hover:text-ink');

export function AppShell() {
  const { me, logout } = useAuth();
  const { theme, toggle } = useTheme();
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-cobalt focus:px-4 focus:py-2 focus:text-white">
        Skip to content
      </a>
      <VerifyBanner />
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-5">
          <Link to="/app" className="mr-2 rounded-md" aria-label="ShipCheck, new scan">
            <Logo />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-1 sm:flex">
            <NavLink to="/app" end className={navCls}>
              <MagnifyingGlass size={18} weight="bold" aria-hidden="true" /> New scan
            </NavLink>
            <NavLink to="/app/history" className={navCls}>
              <ClockCounterClockwise size={18} weight="bold" aria-hidden="true" /> History
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <button type="button" onClick={toggle} className="grid size-10 place-items-center rounded-full text-ink-soft hover:bg-well hover:text-ink" aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
              {theme === 'dark' ? <Sun size={20} weight="bold" aria-hidden="true" /> : <Moon size={20} weight="bold" aria-hidden="true" />}
            </button>
            <NavLink to="/app/settings" className={({ isActive }) => cn('flex h-10 items-center gap-2 rounded-full pl-1 pr-3 hover:bg-well', isActive && 'bg-well')} aria-label="Account settings">
              <span className="grid size-8 place-items-center rounded-full border-2 border-on-sticker bg-sunny font-display text-sm font-extrabold text-on-sticker">{me?.name.trim()[0]?.toUpperCase() ?? '?'}</span>
              <GearSix size={18} className="hidden text-ink-soft sm:block" aria-hidden="true" />
            </NavLink>
            <button type="button" onClick={() => void logout()} className="hidden size-10 place-items-center rounded-full text-ink-soft hover:bg-well hover:text-ink sm:grid" aria-label="Sign out">
              <SignOut size={20} weight="bold" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-5 pb-28 pt-8 sm:pb-16">
        <Outlet />
      </main>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] sm:hidden">
        {[
          { to: '/app', end: true, label: 'Scan', Icon: MagnifyingGlass },
          { to: '/app/history', label: 'History', Icon: ClockCounterClockwise },
          { to: '/app/settings', label: 'Account', Icon: GearSix },
        ].map(({ to, end, label, Icon }) => (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => cn('flex h-16 flex-col items-center justify-center gap-0.5 text-xs font-semibold', isActive ? 'text-cobalt-text' : 'text-ink-soft')}>
            <Icon size={22} weight="bold" aria-hidden="true" />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
