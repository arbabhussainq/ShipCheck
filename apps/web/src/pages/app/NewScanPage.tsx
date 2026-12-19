import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ArrowRight, Globe, Lock } from '@phosphor-icons/react';
import type { ScanListItem } from '@shipcheck/shared/scan';
import { normalizeUrl } from '@shipcheck/shared/url';
import { BadgeSticker, ScoreRing } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { FormError } from '@/components/ui/Field';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { timeAgo } from '@/lib/format';

const CHECKS = [
  { label: 'Works on phones', cls: 'bg-sunny -rotate-2' },
  { label: 'Speed', cls: 'bg-coral rotate-1' },
  { label: 'Accessibility', cls: 'bg-mint -rotate-1' },
  { label: 'Security and links', cls: 'bg-[#9EB2FF] rotate-2' },
];

export function NewScanPage() {
  const { me } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const initial = (loc.state as { firstSite?: string; url?: string } | null)?.url ?? (loc.state as { firstSite?: string } | null)?.firstSite ?? me?.onboarding.firstSiteUrl ?? '';
  const [url, setUrl] = useState(initial);
  const [owner, setOwner] = useState(false);
  const [urlError, setUrlError] = useState('');
  const [error, setError] = useState<{ message: string; scanId?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [recent, setRecent] = useState<ScanListItem[] | null>(null);

  useEffect(() => {
    api<{ scans: ScanListItem[] }>('/scans')
      .then((r) => setRecent(r.scans.slice(0, 4)))
      .catch(() => setRecent([]));
  }, []);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const n = normalizeUrl(url);
    if (!n.ok) {
      setUrlError(n.message);
      document.querySelector<HTMLInputElement>('#scan-url')?.focus();
      return;
    }
    if (!owner) {
      setError({ message: 'Tick the box to confirm you own this site or have permission to test it.' });
      return;
    }
    setBusy(true);
    try {
      const r = await api<{ scanId: string }>('/scans', { body: { url: n.url, ownershipConfirmed: true } });
      nav(`/app/scans/${r.scanId}`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fields.url) setUrlError(err.fields.url);
        else setError({ message: err.message, scanId: err.details?.scanId });
      } else setError({ message: 'Could not start the scan. Try again.' });
    } finally {
      setBusy(false);
    }
  };

  const unverified = !me?.emailVerified;
  return (
    <div className="mx-auto max-w-3xl">
      <section className="pt-4 sm:pt-10">
        <h1 className="text-[2.5rem] font-extrabold leading-[1.02] sm:text-[3.6rem]">Is your site ready to share?</h1>
        <p className="mt-4 max-w-xl text-lg text-ink-soft">Paste a link. In about two minutes you'll know what breaks on phones, what's slow, and exactly what to fix first.</p>
        <ul className="mt-6 flex flex-wrap gap-2" aria-label="What we check">
          {CHECKS.map((c) => (
            <li key={c.label} className={cn('rounded-full border-2 border-on-sticker px-3 py-1 text-sm font-bold text-on-sticker', c.cls)}>
              {c.label}
            </li>
          ))}
        </ul>
      </section>

      <form onSubmit={start} noValidate className="mt-9 rounded-lg border-2 border-ink bg-card p-4 shadow-[0_5px_0_var(--c-ink)] sm:p-6">
        <label htmlFor="scan-url" className="text-sm font-semibold">
          Website address
        </label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Globe size={20} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-soft" aria-hidden="true" />
            <input
              id="scan-url"
              name="url"
              inputMode="url"
              autoComplete="url"
              placeholder="myproject.vercel.app"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setUrlError('');
              }}
              aria-invalid={urlError ? true : undefined}
              aria-describedby={urlError ? 'url-error' : undefined}
              className="control h-14 pl-12 text-[17px]"
            />
          </div>
          <Button type="submit" size="lg" busy={busy} disabled={unverified} className="h-14 sm:px-8">
            Start scan <ArrowRight size={18} weight="bold" aria-hidden="true" />
          </Button>
        </div>
        {urlError && (
          <p id="url-error" className="mt-2 text-sm font-medium text-fixes-text">
            {urlError}
          </p>
        )}
        <label className="mt-4 flex cursor-pointer items-start gap-3 text-[15px]">
          <input type="checkbox" checked={owner} onChange={(e) => setOwner(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-[var(--c-cobalt)]" />
          <span>I own this website or have permission to test it.</span>
        </label>
        {unverified && (
          <p className="mt-4 flex items-center gap-2 text-sm text-ink-soft">
            <Lock size={16} aria-hidden="true" /> Confirm your email first. The link is in your inbox.
          </p>
        )}
        {error && (
          <div className="mt-4">
            <FormError>
              {error.message}{' '}
              {error.scanId && (
                <Link to={`/app/scans/${error.scanId}`} className="font-bold underline">
                  Watch it
                </Link>
              )}
            </FormError>
          </div>
        )}
        <p className="mt-4 text-[13px] text-ink-soft">We only look, like a visitor would: no forms are sent and no logins are tried. Up to 10 pages, 5 scans an hour.</p>
      </form>

      {recent && recent.length > 0 && (
        <section className="mt-14">
          <div className="flex items-baseline justify-between">
            <h2 className="text-2xl font-extrabold">Recent scans</h2>
            <Link to="/app/history" className="text-sm font-semibold text-cobalt-text hover:underline">
              See all
            </Link>
          </div>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {recent.map((s) => (
              <li key={s.id}>
                <ScanCard scan={s} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function ScanCard({ scan }: { scan: ScanListItem }) {
  return (
    <Link to={`/app/scans/${scan.id}`} className="flex items-center gap-4 rounded-md border border-line bg-card p-4 shadow-card transition-[border-color,transform] duration-150 hover:-translate-y-0.5 hover:border-line-strong">
      {scan.status === 'complete' && scan.scores ? (
        <ScoreRing score={scan.scores.overall} size={56} stroke={12} />
      ) : (
        <span className={cn('grid size-14 shrink-0 place-items-center rounded-full bg-well text-xs font-bold', scan.status === 'failed' ? 'text-fixes-text' : 'scan-pulse text-cobalt-text')}>{scan.status === 'failed' ? 'Failed' : 'Live'}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{scan.host}</span>
        <span className="mt-0.5 block text-sm text-ink-soft">
          {timeAgo(scan.createdAt)}
          {scan.status === 'complete' && ` · ${scan.issueCount} issue${scan.issueCount === 1 ? '' : 's'}`}
        </span>
      </span>
      {scan.badge && <BadgeSticker badge={scan.badge} size="sm" />}
    </Link>
  );
}
