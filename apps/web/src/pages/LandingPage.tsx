import { Link } from 'react-router';
import { BadgeSticker, Logo, ScoreRing } from '@/components/ui/Brand';
import { ButtonLink } from '@/components/ui/Button';

const STEPS = [
  { title: 'Paste your link', body: 'The address Vercel, Netlify, Lovable or your host gave you.' },
  { title: 'We test it like a visitor', body: 'Real phone, tablet and laptop screens. Up to 10 pages, about two minutes.' },
  { title: 'Fix what matters first', body: 'Plain-language steps, plus a prompt you can paste straight into your AI tool.' },
];

export function LandingPage() {
  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          <Link to="/login" className="rounded-full px-4 py-2 text-[15px] font-semibold text-ink-soft hover:text-ink">
            Sign in
          </Link>
          <ButtonLink to="/signup" size="sm">
            Get started
          </ButtonLink>
        </nav>
      </header>
      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-10 md:grid-cols-[1.15fr_1fr] md:pt-20">
          <div>
            <h1 className="text-[3rem] font-extrabold leading-[0.98] sm:text-[4.4rem]">Check your site before you ship it.</h1>
            <p className="mt-6 max-w-lg text-xl text-ink-soft">ShipCheck tests how your website does on phones, speed, accessibility and security, then tells you what to fix in words that make sense.</p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <ButtonLink to="/signup" size="lg">
                Scan my site, free
              </ButtonLink>
              <span className="text-sm text-ink-soft">English and اردو</span>
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-[400px]" aria-hidden="true">
            <span className="absolute -left-6 -top-8 h-16 w-44 -rotate-12 rounded-full bg-sunny" />
            <span className="absolute -bottom-6 -right-4 size-24 rounded-full bg-coral" />
            <div className="relative rotate-2 rounded-lg border-2 border-ink bg-card p-6 shadow-[0_6px_0_var(--c-ink)]">
              <p className="text-sm font-semibold text-ink-soft">bakery-orders.netlify.app</p>
              <div className="mt-4 flex items-center gap-5">
                <ScoreRing score={74} size={110} stroke={13} />
                <BadgeSticker badge="almost-ready" />
              </div>
              <div className="mt-5 rounded-md border border-line bg-canvas p-3">
                <p className="text-xs font-bold text-sev-high">High · Works on phones</p>
                <p className="mt-1 font-semibold">Your homepage is wider than a phone screen</p>
                <p className="mt-1 text-sm text-ink-soft">A 1200px image pushes the page sideways at 375px.</p>
              </div>
            </div>
          </div>
        </section>
        <section className="border-y-2 border-ink bg-cobalt py-16 text-white">
          <ol className="mx-auto grid max-w-6xl gap-8 px-5 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title}>
                <span className="grid size-11 place-items-center rounded-full border-2 border-on-sticker bg-sunny font-display text-xl font-extrabold text-on-sticker">{i + 1}</span>
                <h2 className="mt-4 text-2xl font-extrabold">{s.title}</h2>
                <p className="mt-2 text-[17px] text-white">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>
        <footer className="mx-auto max-w-6xl px-5 py-10 text-sm text-ink-soft">Results are guidance, not a certificate. Only scan sites you own or have permission to test.</footer>
      </main>
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="grid min-h-dvh place-items-center px-5 text-center">
      <div>
        <p className="font-display text-[6rem] font-extrabold leading-none text-cobalt">404</p>
        <h1 className="mt-2 text-3xl font-extrabold">This page doesn't exist</h1>
        <p className="mt-2 text-ink-soft">The link may be old, or the scan was deleted after 7 days.</p>
        <ButtonLink to="/" className="mt-6">
          Go home
        </ButtonLink>
      </div>
    </div>
  );
}
