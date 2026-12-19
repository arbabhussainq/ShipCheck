import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { BadgeSticker, Logo, ScoreRing } from './ui/Brand';

/**
 * Auth screens: the form on the left, and on wide screens a cobalt panel showing what you get:
 * a finished result card, stuck on like a sticker.
 */
export function AuthFrame({ title, intro, children, footer }: { title: string; intro?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="flex flex-col px-5 py-6 sm:px-10">
        <header className="self-start">
          <Link to="/" className="block rounded-md" aria-label="ShipCheck home">
            <Logo />
          </Link>
        </header>
        <main className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-10">
          <h1 className="text-[2.1rem] font-extrabold sm:text-[2.5rem]">{title}</h1>
          {intro && <div className="mt-2.5 text-[17px] text-ink-soft">{intro}</div>}
          <div className="mt-8">{children}</div>
          {footer && <div className="mt-8 text-[15px] text-ink-soft">{footer}</div>}
        </main>
      </div>
      <aside aria-hidden="true" className="relative hidden overflow-hidden bg-cobalt lg:block">
        <span className="absolute -left-16 top-[12%] h-24 w-72 -rotate-12 rounded-full bg-sunny" />
        <span className="absolute right-[-40px] top-[8%] size-40 rounded-full bg-coral" />
        <span className="absolute bottom-[10%] left-[10%] size-16 rounded-full bg-mint" />
        <span className="absolute bottom-[-60px] right-[12%] h-40 w-80 rotate-6 rounded-[48px] bg-[#1E44E6]" />
        <div className="absolute inset-0 grid place-items-center p-12">
          <div className="w-full max-w-[380px] -rotate-2 rounded-lg border-2 border-on-sticker bg-white p-7 text-[#141A2E] shadow-[0_6px_0_#141A2E]">
            <p className="text-sm font-semibold text-[#4A5272]">myportfolio.vercel.app</p>
            <div className="mt-4 flex items-center gap-5">
              <div className="[--c-well:#EEF1FA]">
                <ScoreRing score={92} size={112} stroke={13} />
              </div>
              <div className="flex flex-col items-start gap-2">
                <BadgeSticker badge="ship-it" />
                <p className="text-sm text-[#4A5272]">0 critical · 0 high</p>
              </div>
            </div>
            <ul className="mt-6 space-y-2.5 text-[15px]">
              {[
                ['Works on phones', '96'],
                ['Speed', '88'],
                ['Accessibility', '91'],
                ['Security and links', '93'],
              ].map(([k, v]) => (
                <li key={k} className="flex items-center justify-between border-b border-[#E2E6F3] pb-2 last:border-0">
                  <span>{k}</span>
                  <span className="font-display text-lg font-extrabold">{v}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="absolute bottom-10 left-12 right-12 max-w-md font-display text-[1.7rem] font-extrabold leading-tight text-white">Know your site is ready before anyone else finds out it isn't.</p>
        </div>
      </aside>
    </div>
  );
}
