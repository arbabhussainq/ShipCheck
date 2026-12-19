import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'sunny';
type Size = 'sm' | 'md' | 'lg';

const base =
  'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-semibold transition-[transform,background-color,box-shadow,color] duration-150 ease-out disabled:pointer-events-none disabled:opacity-55 active:translate-y-px';
const variants: Record<Variant, string> = {
  primary: 'bg-cobalt text-white shadow-[0_2px_0_rgba(20,26,46,0.85)] hover:bg-cobalt-hover active:shadow-[0_1px_0_rgba(20,26,46,0.85)] dark:shadow-[0_2px_0_rgba(0,0,0,0.9)]',
  sunny: 'bg-sunny text-on-sticker shadow-[0_2px_0_rgba(20,26,46,0.85)] hover:bg-[#ffdb63] active:shadow-[0_1px_0_rgba(20,26,46,0.85)]',
  secondary: 'border border-line bg-card text-ink hover:border-line-strong hover:bg-well',
  ghost: 'text-ink-soft hover:bg-well hover:text-ink',
  danger: 'bg-[#C92D2D] text-white hover:bg-[#B02424] shadow-[0_2px_0_rgba(20,26,46,0.85)]',
};
const sizes: Record<Size, string> = { sm: 'h-9 px-4 text-sm', md: 'h-11 px-5 text-[15px]', lg: 'h-13 px-7 text-base' };

export const buttonClass = (variant: Variant = 'primary', size: Size = 'md', className?: string) => cn(base, variants[variant], sizes[size], className);

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  busy?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, Props>(function Button({ variant = 'primary', size = 'md', busy, icon, className, children, disabled, type = 'button', ...rest }, ref) {
  return (
    <button ref={ref} type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={buttonClass(variant, size, className)} {...rest}>
      {busy ? <Spinner /> : icon}
      {children}
    </button>
  );
});

export function ButtonLink({ variant = 'primary', size = 'md', className, ...rest }: LinkProps & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn('size-4 animate-spin', className)} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
