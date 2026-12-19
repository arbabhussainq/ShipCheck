import { cn } from '@/lib/cn';
import { BADGE_LABEL, scoreTone, type Badge } from '@shipcheck/shared/scoring';

export function Mark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true">
      <rect x="4" y="10" width="50" height="50" rx="16" fill="#2F5BFF" />
      <path d="M16.5 35.5 L25.5 44.5 L42 26" fill="none" stroke="#fff" strokeWidth="7.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="51" cy="13" r="11" className="fill-canvas" />
      <circle cx="51" cy="13" r="8" fill="#FFD23F" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Mark size={30} />
      <span className="font-display text-[22px] font-extrabold tracking-[-0.02em] text-ink">ShipCheck</span>
    </span>
  );
}

const BADGE_BG: Record<Badge, string> = { 'ship-it': 'bg-mint', 'almost-ready': 'bg-sunny', 'needs-fixes': 'bg-tomato' };
const BADGE_TILT: Record<Badge, string> = { 'ship-it': '-rotate-3', 'almost-ready': 'rotate-2', 'needs-fixes': '-rotate-2' };

/** The badge sticker: always the label in words, never color alone. */
export function BadgeSticker({ badge, size = 'md', className }: { badge: Badge; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border-2 border-on-sticker font-display font-extrabold text-on-sticker shadow-[0_2px_0_#141A2E]',
        BADGE_BG[badge],
        size === 'lg' ? 'px-5 py-2 text-xl' : size === 'md' ? 'px-3.5 py-1 text-base' : 'px-2.5 py-0.5 text-[13px]',
        size !== 'sm' && BADGE_TILT[badge],
        className,
      )}
    >
      {BADGE_LABEL[badge]}
    </span>
  );
}

const RING: Record<'ship' | 'almost' | 'fixes', string> = { ship: 'stroke-ring-ship', almost: 'stroke-ring-almost', fixes: 'stroke-ring-fixes' };

export function ScoreRing({ score, size = 160, stroke = 14, label, className }: { score: number | null; size?: number; stroke?: number; label?: string; className?: string }) {
  const r = 50 - stroke / 2 - 1;
  const c = 2 * Math.PI * r;
  const dash = score === null ? 0 : (c * score) / 100;
  return (
    <div className={cn('relative inline-grid shrink-0 place-items-center', className)} style={{ width: size, height: size }} role="img" aria-label={label ?? (score === null ? 'Score not available' : `Score ${score} out of 100`)}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 size-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" strokeWidth={stroke} className="stroke-well" />
        {score !== null && <circle cx="50" cy="50" r={r} fill="none" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${dash} ${c}`} className={cn('ring-fill', RING[scoreTone(score)])} />}
      </svg>
      <span className="tnum font-display font-extrabold leading-none text-ink [text-box:trim-both_cap_alphabetic]" style={{ fontSize: size * (score === null ? 0.16 : 0.3) }}>
        {score ?? 'n/a'}
      </span>
    </div>
  );
}

export const SEV_STYLE = {
  critical: { label: 'Critical', chip: 'bg-tomato text-on-sticker border-on-sticker', text: 'text-fixes-text' },
  high: { label: 'High', chip: 'bg-coral text-on-sticker border-on-sticker', text: 'text-sev-high' },
  medium: { label: 'Medium', chip: 'bg-sunny text-on-sticker border-on-sticker', text: 'text-almost-text' },
  low: { label: 'Low', chip: 'bg-well text-ink-soft border-line', text: 'text-ink-soft' },
} as const;

export function SeverityChip({ severity }: { severity: keyof typeof SEV_STYLE }) {
  const s = SEV_STYLE[severity];
  return <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[12.5px] font-bold', s.chip)}>{s.label}</span>;
}
