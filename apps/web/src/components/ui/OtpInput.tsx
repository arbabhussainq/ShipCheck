import { useId, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';

const TILTS = ['-3deg', '2deg', '-1.5deg', '3deg', '-2deg', '1.5deg'];

/** Six boxes: auto-advance, paste fills all, backspace steps back. Each filled digit tilts like a sticker. */
export function OtpInput({ value, onChange, onComplete, label = '6-digit code', status = 'idle', disabled }: { value: string; onChange: (v: string) => void; onComplete?: (v: string) => void; label?: string; status?: 'idle' | 'error' | 'success'; disabled?: boolean }) {
  const length = 6;
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const groupId = useId();
  const [shake, setShake] = useState(false);
  const [last, setLast] = useState(status);
  if (last !== status) {
    setLast(status);
    if (status === 'error') setShake(true);
  }
  const digits = Array.from({ length }, (_, i) => value[i] ?? '');
  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();
  const set = (next: string) => {
    const clean = next.replace(/\D/g, '').slice(0, length);
    onChange(clean);
    if (clean.length === length) onComplete?.(clean);
  };
  const onInput = (i: number, raw: string) => {
    const d = raw.replace(/\D/g, '');
    if (!d) return;
    if (d.length > 1) {
      set(value.slice(0, i) + d);
      focus(i + d.length);
      return;
    }
    const arr = digits.slice();
    arr[i] = d;
    set(arr.join(''));
    focus(i + 1);
  };
  const onKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const arr = digits.slice();
      if (arr[i]) arr[i] = '';
      else if (i > 0) {
        arr[i - 1] = '';
        focus(i - 1);
      }
      onChange(arr.join(''));
    } else if (e.key === 'ArrowLeft') focus(i - 1);
    else if (e.key === 'ArrowRight') focus(i + 1);
  };
  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const d = e.clipboardData.getData('text').replace(/\D/g, '');
    set(d);
    focus(d.length);
  };
  return (
    <div role="group" aria-labelledby={groupId}>
      <span id={groupId} className="mb-2 block text-sm font-semibold text-ink">
        {label}
      </span>
      <div className={cn('flex gap-2', shake && 'otp-shake')} onAnimationEnd={() => setShake(false)} dir="ltr">
        {digits.map((d, i) => (
          <span key={i} className="otp-cell" data-filled={!!d} data-state={status} style={{ ['--tilt' as string]: status === 'success' ? '0deg' : TILTS[i] }}>
            <input
              ref={(el) => {
                refs.current[i] = el;
              }}
              inputMode="numeric"
              autoComplete={i === 0 ? 'one-time-code' : 'off'}
              maxLength={length}
              aria-label={`Digit ${i + 1} of ${length}`}
              aria-invalid={status === 'error' || undefined}
              disabled={disabled}
              value={d}
              onChange={(e) => onInput(i, e.target.value)}
              onKeyDown={(e) => onKey(i, e)}
              onPaste={onPaste}
              onFocus={(e) => e.target.select()}
              className="tnum absolute inset-0 h-full w-full rounded-md bg-transparent text-center font-display text-2xl text-inherit caret-cobalt outline-none"
            />
          </span>
        ))}
      </div>
    </div>
  );
}
