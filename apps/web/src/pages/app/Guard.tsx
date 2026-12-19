import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { onboardingComplete } from '@shipcheck/shared/onboarding';
import { Mark } from '@/components/ui/Brand';
import { useAuth } from '@/lib/auth';

export function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center" aria-busy="true" aria-label="Loading">
      <Mark size={52} className="scan-pulse" />
    </div>
  );
}

/** Signed-in only. Unfinished onboarding sends people back to it; finished onboarding skips it. */
export function RequireAuth({ children, onboarding = false }: { children: ReactNode; onboarding?: boolean }) {
  const { status, me } = useAuth();
  const loc = useLocation();
  if (status === 'loading') return <Splash />;
  if (status === 'signedOut' || !me) return <Navigate to="/login" replace state={{ from: loc.pathname + loc.search }} />;
  const done = onboardingComplete(me);
  if (!onboarding && !done) return <Navigate to="/onboarding" replace />;
  if (onboarding && done) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

/** Signed-out only (sign in, sign up): signed-in people go to the app. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { status, me } = useAuth();
  if (status === 'loading') return <Splash />;
  if (status === 'signedIn' && me) return <Navigate to={onboardingComplete(me) ? '/app' : '/onboarding'} replace />;
  return <>{children}</>;
}
