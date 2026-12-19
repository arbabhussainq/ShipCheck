import { useId, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { Eye, EyeSlash, WarningCircle } from '@phosphor-icons/react';
import { cn } from '@/lib/cn';

interface ShellProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  aside?: ReactNode;
  className?: string;
  footer?: ReactNode;
  children: (ids: { id: string; describedBy: string | undefined; invalid: true | undefined }) => ReactNode;
}

export function FieldShell({ label, hint, error, aside, className, footer, children }: ShellProps) {
  const id = useId();
  const describedBy = [hint && !error ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-ink">
          {label}
        </label>
        {aside}
      </div>
      {children({ id, describedBy, invalid: error ? true : undefined })}
      {footer}
      {hint && !error && (
        <p id={`${id}-hint`} className="text-sm text-ink-soft">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} className="flex items-start gap-1.5 text-sm font-medium text-fixes-text">
          <WarningCircle size={17} weight="bold" className="mt-0.5 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
    </div>
  );
}

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  hint?: ReactNode;
  error?: string;
  aside?: ReactNode;
}

export function Field({ label, hint, error, aside, className, ...rest }: FieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} aside={aside} className={className}>
      {({ id, describedBy, invalid }) => <input id={id} aria-invalid={invalid} aria-describedby={describedBy} className="control h-12" {...rest} />}
    </FieldShell>
  );
}

export function passwordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  if (!pw) return 0;
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  if (pw.length < 8) s = Math.min(s, 1);
  return Math.max(1, s) as 1 | 2 | 3 | 4;
}
const STRENGTH = ['', 'Too weak', 'Could be stronger', 'Good', 'Strong'];
const STRENGTH_FILL = ['bg-line', 'bg-tomato', 'bg-sunny', 'bg-cobalt', 'bg-mint'];

export function PasswordField({ label, hint, error, aside, showStrength, value, className, ...rest }: FieldProps & { showStrength?: boolean }) {
  const [visible, setVisible] = useState(false);
  const strength = showStrength && typeof value === 'string' ? passwordStrength(value) : 0;
  return (
    <FieldShell
      label={label}
      hint={hint}
      error={error}
      aside={aside}
      className={className}
      footer={
        showStrength && strength > 0 ? (
          <div className="flex items-center gap-3">
            <div className="grid flex-1 grid-cols-4 gap-1" aria-hidden="true">
              {[1, 2, 3, 4].map((i) => (
                <span key={i} className={cn('h-1.5 rounded-full transition-colors duration-300', i <= strength ? STRENGTH_FILL[strength] : 'bg-line')} />
              ))}
            </div>
            <span className="min-w-32 text-right text-xs font-medium text-ink-soft" aria-live="polite">
              {STRENGTH[strength]}
            </span>
          </div>
        ) : undefined
      }
    >
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <input id={id} type={visible ? 'text' : 'password'} aria-invalid={invalid} aria-describedby={describedBy} value={value} className="control h-12 pr-12" {...rest} />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? 'Hide password' : 'Show password'}
            aria-pressed={visible}
            className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-r-md text-ink-soft hover:text-ink"
          >
            {visible ? <EyeSlash size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
          </button>
        </div>
      )}
    </FieldShell>
  );
}

export function FormError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-md border border-[#F2554A]/40 bg-[#FFECEA] px-4 py-3 text-sm font-medium text-[#A32020] dark:bg-[#3A1F1E] dark:text-[#FF9F97]">
      <WarningCircle size={18} weight="bold" className="mt-px shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}
