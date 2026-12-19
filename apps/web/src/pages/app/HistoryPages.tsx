import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowRight } from '@phosphor-icons/react';
import { CATEGORIES } from '@shipcheck/shared/catalog';
import type { CompareDto, FindingDto, ScanListItem } from '@shipcheck/shared/scan';
import { BadgeSticker, ScoreRing, SeverityChip } from '@/components/ui/Brand';
import { ButtonLink, Spinner } from '@/components/ui/Button';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dateTime, pathOf } from '@/lib/format';
import { ScanCard } from './NewScanPage';

export function HistoryPage() {
  const [scans, setScans] = useState<ScanListItem[] | null>(null);
  useEffect(() => {
    api<{ scans: ScanListItem[] }>('/scans')
      .then((r) => setScans(r.scans))
      .catch(() => setScans([]));
  }, []);
  const byHost = new Map<string, ScanListItem[]>();
  for (const s of scans ?? []) byHost.set(s.host, [...(byHost.get(s.host) ?? []), s]);
  return (
    <div className="mx-auto max-w-3xl">
      <h1 className="text-[2.4rem] font-extrabold">Your scans</h1>
      <p className="mt-2 text-ink-soft">Scans are kept for 7 days, then deleted with their screenshots.</p>
      {!scans && <Spinner className="mt-10 size-6 text-cobalt" />}
      {scans?.length === 0 && (
        <div className="mt-10 rounded-lg border-2 border-dashed border-line p-10 text-center">
          <p className="font-display text-2xl font-extrabold">No scans yet</p>
          <p className="mt-2 text-ink-soft">Paste a link and see how your site does in about two minutes.</p>
          <ButtonLink to="/app" className="mt-6">
            Run your first scan
          </ButtonLink>
        </div>
      )}
      {[...byHost].map(([host, list]) => (
        <section key={host} className="mt-10">
          <h2 className="break-all text-xl font-extrabold">{host}</h2>
          <ul className="mt-3 space-y-2.5">
            {list.map((s, i) => {
              const prev = list[i + 1];
              return (
                <li key={s.id} className="flex flex-col gap-1.5">
                  <ScanCard scan={s} />
                  {prev && s.status === 'complete' && prev.status === 'complete' && (
                    <Link to={`/app/scans/${s.id}/compare/${prev.id}`} className="ml-auto text-sm font-semibold text-cobalt-text hover:underline">
                      Compare with the scan before
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

const LABEL = { mobile: 'Phones', speed: 'Speed', accessibility: 'Accessibility', securityLinks: 'Security and links' } as const;

export function ComparePage() {
  const { id = '', otherId = '' } = useParams();
  const [data, setData] = useState<CompareDto | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<CompareDto>(`/scans/${id}/compare/${otherId}`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not compare these scans.'));
  }, [id, otherId]);
  if (error) return <p className="py-16 text-center text-ink-soft">{error}</p>;
  if (!data) return <Spinner className="mx-auto mt-16 size-6 text-cobalt" />;
  const b = data.before.scores;
  const a = data.after.scores;
  const delta = a && b ? a.overall - b.overall : 0;
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-[2.4rem] font-extrabold">What changed</h1>
      <p className="mt-2 text-ink-soft">
        {dateTime(data.before.createdAt)} compared with {dateTime(data.after.createdAt)}
      </p>
      <section className="mt-8 grid items-center gap-6 rounded-lg border-2 border-ink bg-card p-6 shadow-[0_5px_0_var(--c-ink)] sm:grid-cols-[1fr_auto_1fr]">
        {[data.before, data.after].map((s, i) => (
          <Link key={s.id} to={`/app/scans/${s.id}`} className={cn('flex flex-col items-center gap-3 rounded-md p-2 hover:bg-well', i === 1 && 'sm:order-3')}>
            <span className="text-sm font-semibold text-ink-soft">{i === 0 ? 'Before' : 'After'}</span>
            <ScoreRing score={s.scores?.overall ?? null} size={120} stroke={13} />
            {s.badge && <BadgeSticker badge={s.badge} size="sm" />}
          </Link>
        ))}
        <div className="flex flex-col items-center gap-1 sm:order-2">
          <ArrowRight size={28} weight="bold" className="hidden sm:block" aria-hidden="true" />
          <span className={cn('tnum font-display text-3xl font-extrabold', delta > 0 ? 'text-ship-text' : delta < 0 ? 'text-fixes-text' : 'text-ink-soft')}>
            {delta > 0 ? '+' : ''}
            {delta}
          </span>
        </div>
      </section>
      {a && b && (
        <section className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
          {CATEGORIES.map((c) => {
            const d = a[c] !== null && b[c] !== null ? a[c]! - b[c]! : null;
            return (
              <div key={c} className="rounded-md border border-line bg-card p-4">
                <p className="text-sm font-semibold text-ink-soft">{LABEL[c]}</p>
                <p className="tnum mt-1 font-display text-2xl font-extrabold">
                  {b[c] ?? 'n/a'} → {a[c] ?? 'n/a'}
                </p>
                {d !== null && d !== 0 && <p className={cn('tnum text-sm font-bold', d > 0 ? 'text-ship-text' : 'text-fixes-text')}>{d > 0 ? `+${d}` : d}</p>}
              </div>
            );
          })}
        </section>
      )}
      <div className="mt-10 grid gap-8 md:grid-cols-3">
        <DiffList title="Fixed" tone="bg-mint" items={data.fixed} empty="Nothing fixed yet." />
        <DiffList title="Still there" tone="bg-sunny" items={data.remaining} empty="Nothing left over." />
        <DiffList title="New" tone="bg-tomato" items={data.added} empty="No new issues." />
      </div>
    </div>
  );
}

function DiffList({ title, tone, items, empty }: { title: string; tone: string; items: FindingDto[]; empty: string }) {
  return (
    <section>
      <h2 className="flex items-center gap-2 text-xl font-extrabold">
        <span className={cn('inline-grid min-w-8 place-items-center rounded-full border-2 border-on-sticker px-2 font-display text-base text-on-sticker', tone)}>{items.length}</span>
        {title}
      </h2>
      <ul className="mt-3 space-y-2">
        {items.map((f) => (
          <li key={f.id} className="rounded-md border border-line bg-card p-3">
            <SeverityChip severity={f.severity} />
            <p className="mt-1.5 text-[15px] font-semibold leading-snug">{f.text.en.title}</p>
            <p className="mt-0.5 truncate font-mono text-xs text-ink-soft">{pathOf(f.pageUrl)}</p>
          </li>
        ))}
        {items.length === 0 && <li className="text-sm text-ink-soft">{empty}</li>}
      </ul>
    </section>
  );
}
