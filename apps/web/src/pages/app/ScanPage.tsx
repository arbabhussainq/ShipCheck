import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowClockwise, ArrowsLeftRight, CaretDown, Check, CheckCircle, Copy, FilePdf, Info, Warning, XCircle } from '@phosphor-icons/react';
import { CATEGORIES, CATEGORY_LABEL, SEVERITIES, type Category, type Severity } from '@shipcheck/shared/catalog';
import { topFixes, type FindingDto, type ScanDto, type ScanEvent } from '@shipcheck/shared/scan';
import { BadgeSticker, ScoreRing, SEV_STYLE, SeverityChip } from '@/components/ui/Brand';
import { Button, ButtonLink, Spinner } from '@/components/ui/Button';
import { api, ApiError, download, streamEvents } from '@/lib/api';
import { cn } from '@/lib/cn';
import { dateTime, pathOf } from '@/lib/format';

type Lang = 'en' | 'ur';

export function ScanPage() {
  const { id = '' } = useParams();
  const [scan, setScan] = useState<ScanDto | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setScan(await api<ScanDto>(`/scans/${id}`));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load this scan.');
    }
  }, [id]);

  useEffect(() => {
    setScan(null);
    setError('');
    void load();
  }, [load]);

  if (error)
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <h1 className="text-3xl font-extrabold">Scan not found</h1>
        <p className="mt-3 text-ink-soft">{error}</p>
        <ButtonLink to="/app" className="mt-6">
          Start a new scan
        </ButtonLink>
      </div>
    );
  if (!scan)
    return (
      <div className="grid place-items-center py-24">
        <Spinner className="size-7 text-cobalt" />
      </div>
    );
  if (scan.status === 'queued' || scan.status === 'running') return <LiveScan scan={scan} onDone={load} />;
  if (scan.status === 'failed') return <FailedScan scan={scan} />;
  return <Results scan={scan} />;
}

/* ───────────── Live progress ───────────── */

function LiveScan({ scan, onDone }: { scan: ScanDto; onDone: () => Promise<void> }) {
  const [events, setEvents] = useState<ScanEvent[]>(scan.events);
  const lastHeard = useRef(Date.now());
  const reduce = useReducedMotion();
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    const same = (a: ScanEvent, b: ScanEvent) => a.at === b.at && a.type === b.type && a.message === b.message;
    let finished = false;
    lastHeard.current = Date.now();
    streamEvents<ScanEvent>(
      `/scans/${scan.id}/events`,
      (_type, e) => {
        lastHeard.current = Date.now();
        // The stream replays earlier events, and polling may already have shown them.
        setEvents((list) => (list.some((x) => same(x, e)) ? list : [...list, e]));
        if (e.type === 'scan.complete' || e.type === 'scan.failed') finished = true;
      },
      ctrl.signal,
    )
      .then(() => {
        if (finished) setTimeout(() => void onDone(), 700);
      })
      .catch(() => undefined);

    // Some proxies (Cloudflare quick tunnels among them) hold the stream back until it ends, and a stream can drop.
    // When nothing has arrived for a few seconds, ask for the scan instead.
    const poll = setInterval(async () => {
      if (Date.now() - lastHeard.current < 5000) return;
      try {
        const fresh = await api<ScanDto>(`/scans/${scan.id}`, { signal: ctrl.signal });
        setEvents((list) => (fresh.events.length > list.length ? fresh.events : list));
        if (fresh.status === 'complete' || fresh.status === 'failed') void onDone();
      } catch {
        /* try again on the next tick */
      }
    }, 3000);
    return () => {
      ctrl.abort();
      clearInterval(poll);
    };
  }, [scan.id, onDone]);

  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [events.length, reduce]);

  const progress = events.at(-1)?.progress ?? 1;
  const current = events.at(-1);
  return (
    <div className="mx-auto max-w-2xl pt-4">
      <p className="text-sm font-semibold text-ink-soft">Scanning</p>
      <h1 className="mt-1 break-all text-[2.2rem] font-extrabold sm:text-[2.8rem]">{scan.host}</h1>
      <div className="mt-8" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Scan progress">
        <div className="relative h-5 overflow-hidden rounded-full border-2 border-ink bg-card">
          <motion.div className="absolute inset-y-0 left-0 rounded-full bg-sunny" initial={false} animate={{ width: `${Math.max(4, progress)}%` }} transition={{ duration: reduce ? 0 : 0.6, ease: [0.22, 1, 0.36, 1] }} />
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-4">
          <p className="font-semibold" aria-live="polite">
            {current?.message ?? 'Getting a test browser ready'}
          </p>
          <span className="tnum font-display text-xl font-extrabold">{progress}%</span>
        </div>
      </div>
      <div className="mt-8 rounded-lg border border-line bg-card p-5 shadow-card">
        <h2 className="text-lg font-extrabold">What's happening</h2>
        <ol ref={listRef} className="mt-3 max-h-[46vh] space-y-2.5 overflow-y-auto pr-1">
          {events.map((e, i) => {
            const last = i === events.length - 1 && e.type !== 'scan.complete';
            return (
              <motion.li key={`${e.at}-${i}`} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="flex gap-3 text-[15px]">
                <span className={cn('mt-1 grid size-5 shrink-0 place-items-center rounded-full', last ? 'bg-cobalt-soft' : e.type === 'scan.failed' ? 'bg-tomato' : 'bg-mint')}>
                  {last ? <Spinner className="size-3 text-cobalt-text" /> : <Check size={12} weight="bold" className="text-on-sticker" aria-hidden="true" />}
                </span>
                <span className="min-w-0">
                  <span className="block">{e.message}</span>
                  {e.detail && <span className="block truncate text-sm text-ink-soft">{e.detail}</span>}
                </span>
              </motion.li>
            );
          })}
        </ol>
      </div>
      <p className="mt-5 text-sm text-ink-soft">This usually takes one to two minutes. You can leave this page; the result will be in your history.</p>
    </div>
  );
}

function FailedScan({ scan }: { scan: ScanDto }) {
  const retest = useRetest(scan.id);
  return (
    <div className="mx-auto max-w-xl py-10">
      <span className="inline-grid size-14 place-items-center rounded-full border-2 border-on-sticker bg-tomato text-on-sticker">
        <XCircle size={30} weight="bold" aria-hidden="true" />
      </span>
      <h1 className="mt-5 text-[2.2rem] font-extrabold">We couldn't finish this scan</h1>
      <p className="mt-3 text-lg text-ink-soft">{scan.error ?? 'Something went wrong.'}</p>
      <div className="mt-7 flex flex-wrap gap-3">
        <Button onClick={() => void retest.run()} busy={retest.busy} icon={<ArrowClockwise size={18} weight="bold" aria-hidden="true" />}>
          Try again
        </Button>
        <ButtonLink to="/app" state={{ url: scan.url }} variant="secondary">
          Change the address
        </ButtonLink>
      </div>
    </div>
  );
}

function useRetest(id: string) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  return {
    busy,
    run: async () => {
      setBusy(true);
      try {
        const r = await api<{ scanId: string }>(`/scans/${id}/retest`, { method: 'POST' });
        nav(`/app/scans/${r.scanId}`);
      } catch (err) {
        toast.error(err instanceof ApiError ? err.message : 'Could not start the re-test.');
      } finally {
        setBusy(false);
      }
    },
  };
}

/* ───────────── Results ───────────── */

const SUB_LABEL: Record<Category, string> = { mobile: 'Works on phones', speed: 'Speed', accessibility: 'Accessibility', securityLinks: 'Security and links' };

function Results({ scan }: { scan: ScanDto }) {
  const [lang, setLang] = useState<Lang>(scan.language);
  const [cat, setCat] = useState<Category | 'all'>('all');
  const [sevs, setSevs] = useState<Set<Severity>>(new Set());
  const retest = useRetest(scan.id);
  const [downloading, setDownloading] = useState(false);
  const sc = scan.scores!;
  const tops = useMemo(() => topFixes(scan.findings, 5), [scan.findings]);
  const shown = scan.findings.filter((f) => (cat === 'all' || f.category === cat) && (sevs.size === 0 || sevs.has(f.severity)));
  const hasUrdu = scan.findings.some((f) => f.text.ur);

  const getPdf = async () => {
    setDownloading(true);
    try {
      await download(`/scans/${scan.id}/report.pdf?lang=${lang}`, 'shipcheck-report.pdf');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not make the report.');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div>
      {/* Hero: the overall score and the badge */}
      <section className="grid items-center gap-8 rounded-lg border-2 border-ink bg-card p-6 shadow-[0_5px_0_var(--c-ink)] sm:p-8 md:grid-cols-[auto_1fr]">
        <ScoreRing score={sc.overall} size={190} stroke={13} className="mx-auto" />
        <div className="min-w-0">
          <a href={scan.url} target="_blank" rel="noreferrer noopener" className="break-all text-sm font-semibold text-ink-soft hover:text-ink hover:underline">
            {scan.url}
          </a>
          <h1 className="mt-1 break-all text-[2.1rem] font-extrabold sm:text-[2.7rem]">{scan.host}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <BadgeSticker badge={scan.badge!} size="lg" />
            <p className="text-[15px] text-ink-soft">
              {scan.findings.length === 0 ? 'No issues found' : `${scan.findings.length} issue${scan.findings.length === 1 ? '' : 's'}`} · {scan.pages.length} page{scan.pages.length === 1 ? '' : 's'} · {dateTime(scan.createdAt)}
            </p>
          </div>
          <div className="mt-6 flex flex-wrap gap-2.5">
            <Button onClick={() => void retest.run()} busy={retest.busy} icon={<ArrowClockwise size={18} weight="bold" aria-hidden="true" />}>
              Re-test
            </Button>
            <Button variant="secondary" onClick={() => void getPdf()} busy={downloading} icon={<FilePdf size={18} aria-hidden="true" />}>
              PDF report
            </Button>
            {scan.previousScanId && (
              <ButtonLink to={`/app/scans/${scan.id}/compare/${scan.previousScanId}`} variant="ghost">
                <ArrowsLeftRight size={18} aria-hidden="true" /> Compare with last scan
              </ButtonLink>
            )}
          </div>
        </div>
      </section>

      {/* Sub-scores */}
      <section aria-label="Scores by area" className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {CATEGORIES.map((c) => {
          const v = sc[c];
          const n = scan.findings.filter((f) => f.category === c).length;
          return (
            <button key={c} type="button" onClick={() => setCat(cat === c ? 'all' : c)} aria-pressed={cat === c} className={cn('flex flex-col items-start gap-3 rounded-md border bg-card p-4 text-left min-[400px]:flex-row min-[400px]:items-center shadow-card transition-[border-color,transform] duration-150 hover:-translate-y-0.5', cat === c ? 'border-ink' : 'border-line hover:border-line-strong')}>
              <ScoreRing score={v} size={54} stroke={12} />
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold leading-tight">{SUB_LABEL[c]}</span>
                <span className="mt-0.5 block text-sm text-ink-soft">{v === null ? 'Not measured' : n === 0 ? 'No issues' : `${n} issue${n === 1 ? '' : 's'}`}</span>
              </span>
            </button>
          );
        })}
      </section>

      {scan.notes.length > 0 && (
        <section className="mt-6 flex gap-3 rounded-md border border-line bg-well p-4 text-[15px]">
          <Info size={20} className="mt-0.5 shrink-0 text-cobalt-text" aria-hidden="true" />
          <div>
            <p className="font-semibold">Some things couldn't be fully tested</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-soft">
              {scan.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <div className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {/* Fix these first */}
          {tops.length > 0 ? (
            <section>
              <h2 className="text-[1.75rem] font-extrabold">Fix these {tops.length} first</h2>
              <ol className="mt-4 space-y-2">
                {tops.map((f, i) => (
                  <li key={f.id}>
                    <a href={`#issue-${f.id}`} className="flex items-center gap-3 rounded-md border border-line bg-card px-4 py-3 hover:border-line-strong">
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink font-display text-sm font-extrabold text-canvas">{i + 1}</span>
                      <span className={cn('min-w-0 flex-1 font-semibold', lang === 'ur' && f.text.ur && 'text-right')} lang={lang === 'ur' && f.text.ur ? 'ur' : undefined} dir={lang === 'ur' && f.text.ur ? 'rtl' : undefined}>{textOf(f, lang).title}</span>
                      <SeverityChip severity={f.severity} />
                    </a>
                  </li>
                ))}
              </ol>
            </section>
          ) : (
            <section className="rounded-lg border-2 border-on-sticker bg-mint p-6 text-on-sticker">
              <CheckCircle size={32} weight="fill" aria-hidden="true" />
              <h2 className="mt-2 text-2xl font-extrabold">Nothing to fix on the pages we tested. Ship it!</h2>
            </section>
          )}

          {/* All issues with filters */}
          {scan.findings.length > 0 && (
            <section className="mt-12">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <h2 className="text-[1.75rem] font-extrabold">All issues</h2>
                {hasUrdu && (
                  <div role="group" aria-label="Explanation language" className="flex rounded-full border border-line bg-card p-1">
                    {(['en', 'ur'] as const).map((l) => (
                      <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={cn('h-8 rounded-full px-3.5 text-sm font-semibold', lang === l ? 'bg-ink text-canvas' : 'text-ink-soft hover:text-ink')}>
                        {l === 'en' ? 'English' : 'اردو'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Filter by area">
                {(['all', ...CATEGORIES] as const).map((c) => (
                  <button key={c} type="button" aria-pressed={cat === c} onClick={() => setCat(c)} className={cn('h-9 rounded-full border px-3.5 text-sm font-semibold', cat === c ? 'border-ink bg-ink text-canvas' : 'border-line bg-card text-ink-soft hover:text-ink')}>
                    {c === 'all' ? 'All' : CATEGORY_LABEL[c]}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Filter by severity">
                {SEVERITIES.map((s) => {
                  const on = sevs.has(s);
                  const n = scan.counts[s];
                  return (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={on}
                      disabled={n === 0}
                      onClick={() =>
                        setSevs((cur) => {
                          const next = new Set(cur);
                          if (next.has(s)) next.delete(s);
                          else next.add(s);
                          return next;
                        })
                      }
                      className={cn('h-8 rounded-full border px-3 text-[13px] font-bold disabled:opacity-40', on ? SEV_STYLE[s].chip : 'border-line bg-card text-ink-soft hover:text-ink')}
                    >
                      {SEV_STYLE[s].label} <span className="tnum">{n}</span>
                    </button>
                  );
                })}
              </div>
              <ul className="mt-5 space-y-3">
                {shown.map((f) => (
                  <li key={f.id}>
                    <IssueCard f={f} lang={lang} />
                  </li>
                ))}
                {shown.length === 0 && <li className="rounded-md border border-dashed border-line p-6 text-center text-ink-soft">No issues match these filters.</li>}
              </ul>
            </section>
          )}
        </div>

        <aside className="space-y-8">
          <Screenshots scan={scan} />
          {scan.pageSpeed.available && (
            <section>
              <h2 className="text-xl font-extrabold">Speed on a phone</h2>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[
                  ['Main content', `${((scan.pageSpeed.lcpMs ?? 0) / 1000).toFixed(1)} s`],
                  ['Layout shift', (scan.pageSpeed.cls ?? 0).toFixed(2)],
                  ['Blocked', `${Math.round(scan.pageSpeed.tbtMs ?? 0)} ms`],
                ].map(([k, v]) => (
                  <div key={k} className="rounded-md border border-line bg-card px-2 py-3">
                    <dd className="tnum font-display text-lg font-extrabold">{v}</dd>
                    <dt className="text-xs text-ink-soft">{k}</dt>
                  </div>
                ))}
              </dl>
              <p className="mt-2 text-xs text-ink-soft">From Google PageSpeed Insights, mobile, homepage.</p>
            </section>
          )}
          <section>
            <h2 className="text-xl font-extrabold">Pages checked</h2>
            <ul className="mt-3 space-y-1.5 text-sm">
              {scan.pages.map((p) => (
                <li key={p.url} className="flex items-center justify-between gap-3 rounded-sm border border-line bg-card px-3 py-2">
                  <span className="min-w-0 truncate font-mono text-[13px]" title={p.url}>
                    {pathOf(p.url)}
                  </span>
                  <span className={cn('tnum shrink-0 text-xs font-bold', p.httpStatus && p.httpStatus >= 400 ? 'text-fixes-text' : 'text-ink-soft')}>{p.httpStatus ?? 'n/a'}</span>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}

const textOf = (f: FindingDto, lang: Lang) => (lang === 'ur' && f.text.ur ? f.text.ur : f.text.en);
const DIFF = { easy: 'Easy fix', medium: 'Medium fix', hard: 'Harder fix' };

function IssueCard({ f, lang }: { f: FindingDto; lang: Lang }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const t = textOf(f, lang);
  const ur = lang === 'ur' && !!f.text.ur;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(f.fixPrompt);
      setCopied(true);
      toast.success('Fix prompt copied. Paste it into your AI tool.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy. Select the prompt text instead.');
      setOpen(true);
    }
  };
  return (
    <article id={`issue-${f.id}`} className="scroll-mt-24 rounded-md border border-line bg-card shadow-card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-3 p-4 text-left sm:p-5">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <SeverityChip severity={f.severity} />
            <span className="text-[13px] text-ink-soft">{CATEGORY_LABEL[f.category]}</span>
            {f.count > 1 && <span className="tnum text-[13px] text-ink-soft">· {f.count} places</span>}
          </span>
          <span className={cn('mt-2 block text-[17px] font-semibold leading-snug', ur && 'text-right')} lang={ur ? 'ur' : undefined} dir={ur ? 'rtl' : undefined}>
            {t.title}
          </span>
          <span className="mt-1 block truncate font-mono text-[12.5px] text-ink-soft">{pathOf(f.pageUrl)}</span>
        </span>
        <CaretDown size={20} className={cn('mt-1 shrink-0 text-ink-soft transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
      </button>
      {open && (
        <div className="border-t border-line px-4 pb-5 pt-4 sm:px-5">
          <div lang={ur ? 'ur' : undefined} dir={ur ? 'rtl' : undefined} className="space-y-4 text-[15.5px]">
            <div>
              <h3 className="font-sans text-sm font-bold text-ink-soft">What's wrong</h3>
              <p className="mt-1">{t.whatIsWrong}</p>
            </div>
            <div>
              <h3 className="font-sans text-sm font-bold text-ink-soft">Why it matters</h3>
              <p className="mt-1">{t.whyItMatters}</p>
            </div>
            <div>
              <h3 className="font-sans text-sm font-bold text-ink-soft">How to fix it</h3>
              <p className="mt-1">{t.howToFix}</p>
            </div>
          </div>
          <div className="mt-4">
            <h3 className="font-sans text-sm font-bold text-ink-soft">What we found</h3>
            <ul className="mt-1 space-y-1 text-[14px]">
              {f.evidence.map((e, i) => (
                <li key={i} className="break-words">
                  {e}
                </li>
              ))}
            </ul>
            {f.snippets.map((s, i) => (
              <pre key={i} className="mt-2 overflow-x-auto whitespace-pre-wrap break-all rounded-sm bg-well p-3 font-mono text-[12.5px]">
                {s}
              </pre>
            ))}
          </div>
          <p className="mt-4 flex items-start gap-2 text-[13px] text-ink-soft">
            <Warning size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>
              {f.severityReason} {DIFF[f.difficulty]}. Found by {f.tool} ({f.ruleId}).
            </span>
          </p>
          <div className="mt-5 rounded-md border-2 border-dashed border-line-strong/60 bg-canvas p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-base font-extrabold">Fix prompt for your AI tool</h3>
              <Button size="sm" variant="sunny" onClick={() => void copy()} icon={copied ? <Check size={16} weight="bold" aria-hidden="true" /> : <Copy size={16} weight="bold" aria-hidden="true" />}>
                {copied ? 'Copied' : 'Copy fix prompt'}
              </Button>
            </div>
            <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap font-mono text-[12.5px] text-ink-soft">{f.fixPrompt}</pre>
          </div>
        </div>
      )}
    </article>
  );
}

function Screenshots({ scan }: { scan: ScanDto }) {
  const [device, setDevice] = useState(scan.screenshots[0]?.device ?? 'mobile');
  const shot = scan.screenshots.find((s) => s.device === device);
  if (!scan.screenshots.length) return null;
  const tooWide = shot && shot.pageWidth > shot.width + 1;
  return (
    <section>
      <h2 className="text-xl font-extrabold">How it looks</h2>
      <div role="tablist" aria-label="Screen size" className="mt-3 flex rounded-full border border-line bg-card p-1">
        {scan.screenshots.map((s) => (
          <button key={s.device} role="tab" type="button" aria-selected={device === s.device} onClick={() => setDevice(s.device)} className={cn('h-8 flex-1 rounded-full text-sm font-semibold capitalize', device === s.device ? 'bg-ink text-canvas' : 'text-ink-soft hover:text-ink')}>
            {s.device}
          </button>
        ))}
      </div>
      {shot && (
        <figure className="mt-3">
          <div className={cn('mx-auto overflow-hidden rounded-md border-2 bg-well', tooWide ? 'border-ring-fixes' : 'border-ink', device === 'mobile' ? 'max-w-[220px]' : device === 'tablet' ? 'max-w-[280px]' : '')}>
            <img src={shot.file} alt={`Homepage at ${shot.width} pixels wide`} width={shot.width} height={shot.height} loading="lazy" className="block h-auto w-full" />
          </div>
          <figcaption className="mt-2 text-center text-[13px] text-ink-soft">
            {shot.width}px screen · page is {shot.pageWidth}px wide{tooWide && <strong className="text-fixes-text"> (too wide)</strong>}
          </figcaption>
        </figure>
      )}
    </section>
  );
}

