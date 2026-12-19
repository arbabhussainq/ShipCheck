import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowLeft, Check, Code, GraduationCap, Storefront, Briefcase } from '@phosphor-icons/react';
import { PERSONAS, type Me } from '@shipcheck/shared/auth';
import { nextOnboardingStep } from '@shipcheck/shared/onboarding';
import { normalizeUrl } from '@shipcheck/shared/url';
import { Button } from '@/components/ui/Button';
import { Logo } from '@/components/ui/Brand';
import { Field, FormError } from '@/components/ui/Field';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';

const ICON = { 'vibe-coder': Code, student: GraduationCap, freelancer: Briefcase, 'business-owner': Storefront } as const;
const STICKER = { 'vibe-coder': 'bg-sunny', student: 'bg-mint', freelancer: 'bg-coral', 'business-owner': 'bg-[#9EB2FF]' } as const;
type Step = 'persona' | 'language' | 'site';
const ORDER: Step[] = ['persona', 'language', 'site'];

export function OnboardingPage() {
  const { me, setMe, logout } = useAuth();
  const nav = useNavigate();
  const reduce = useReducedMotion();
  const [step, setStep] = useState<Step>(() => nextOnboardingStep(me!) ?? 'persona');
  const [persona, setPersona] = useState(me!.persona ?? '');
  const [language, setLanguage] = useState(me!.language);
  const [site, setSite] = useState(me!.onboarding.firstSiteUrl ?? '');
  const [siteError, setSiteError] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const at = ORDER.indexOf(step);

  const save = async (body: object, next: Step | 'done') => {
    setBusy(true);
    setError('');
    try {
      const updated = await api<Me>('/me/onboarding', { body });
      setMe(updated);
      if (next === 'done') nav('/app', { replace: true, state: { firstSite: (body as { firstSiteUrl?: string }).firstSiteUrl } });
      else setStep(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
    }
  };
  const finish = (skip: boolean) => {
    if (!skip) {
      const n = normalizeUrl(site);
      if (!n.ok) return setSiteError(n.message);
      return save({ step: 'finish', firstSiteUrl: n.url }, 'done');
    }
    return save({ step: 'finish' }, 'done');
  };

  const first = me!.name.split(' ')[0];
  return (
    <div className="flex min-h-dvh flex-col px-5 py-6 sm:px-10">
      <header className="flex items-center justify-between">
        <Logo />
        <button type="button" onClick={() => void logout()} className="rounded-md px-2 py-1 text-sm font-semibold text-ink-soft hover:text-ink">
          Sign out
        </button>
      </header>
      <main className="mx-auto flex w-full max-w-[600px] flex-1 flex-col py-10 sm:py-16">
        <div className="mb-10 flex items-center gap-3">
          {at > 0 && (
            <button type="button" onClick={() => setStep(ORDER[at - 1]!)} className="grid size-9 place-items-center rounded-full border border-line bg-card hover:border-line-strong" aria-label="Back">
              <ArrowLeft size={18} aria-hidden="true" />
            </button>
          )}
          <p className="text-sm font-semibold text-ink-soft">
            Step {at + 1} of 3
          </p>
          <div className="flex flex-1 gap-1.5" aria-hidden="true">
            {ORDER.map((s, i) => (
              <span key={s} className={cn('h-1.5 flex-1 rounded-full transition-colors duration-300', i <= at ? 'bg-cobalt' : 'bg-line')} />
            ))}
          </div>
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.section key={step} initial={reduce ? false : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? undefined : { opacity: 0, x: -24 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
            {step === 'persona' && (
              <>
                <h1 className="text-[2.2rem] font-extrabold sm:text-[2.6rem]">Hi {first}! What brings you here?</h1>
                <p className="mt-3 text-[17px] text-ink-soft">We'll pitch the explanations at the right level.</p>
                <div role="radiogroup" aria-label="What describes you" className="mt-8 grid gap-3 sm:grid-cols-2">
                  {PERSONAS.map((p) => {
                    const Icon = ICON[p.id];
                    const on = persona === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setPersona(p.id)}
                        className={cn('group flex items-start gap-3.5 rounded-md border-2 bg-card p-4 text-left transition-[border-color,transform,box-shadow] duration-150', on ? 'border-ink shadow-[0_3px_0_var(--c-ink)] -translate-y-0.5' : 'border-line hover:border-line-strong')}
                      >
                        <span className={cn('grid size-11 shrink-0 place-items-center rounded-full border-2 border-on-sticker text-on-sticker transition-transform duration-200', STICKER[p.id], on && '-rotate-6')}>
                          <Icon size={22} weight="bold" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-semibold text-ink">{p.label}</span>
                          <span className="mt-0.5 block text-sm text-ink-soft">{p.hint}</span>
                        </span>
                        {on && <Check size={20} weight="bold" className="mt-1 shrink-0 text-cobalt-text" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
                <FormError>{error}</FormError>
                <Button size="lg" className="mt-8" disabled={!persona} busy={busy} onClick={() => void save({ step: 'persona', persona }, 'language')}>
                  Continue
                </Button>
              </>
            )}
            {step === 'language' && (
              <>
                <h1 className="text-[2.2rem] font-extrabold sm:text-[2.6rem]">Which language should we explain in?</h1>
                <p className="mt-3 text-[17px] text-ink-soft">Fix steps and reports come in this language. You can switch on any result.</p>
                <div role="radiogroup" aria-label="Explanation language" className="mt-8 grid gap-3 sm:grid-cols-2">
                  {(
                    [
                      { id: 'en', name: 'English', sample: 'Your homepage is too wide on phones.', lang: 'en' },
                      { id: 'ur', name: 'اردو · Urdu', sample: 'آپ کا ہوم پیج فون پر بہت چوڑا ہے۔', lang: 'ur' },
                    ] as const
                  ).map((l) => {
                    const on = language === l.id;
                    return (
                      <button key={l.id} type="button" role="radio" aria-checked={on} onClick={() => setLanguage(l.id)} className={cn('flex flex-col items-start gap-3 rounded-md border-2 bg-card p-5 text-left transition-[border-color,transform,box-shadow] duration-150', on ? 'border-ink shadow-[0_3px_0_var(--c-ink)] -translate-y-0.5' : 'border-line hover:border-line-strong')}>
                        <span className="flex w-full items-center justify-between font-display text-xl font-extrabold">
                          {l.name}
                          {on && <Check size={20} weight="bold" className="text-cobalt-text" aria-hidden="true" />}
                        </span>
                        <span lang={l.lang} dir={l.lang === 'ur' ? 'rtl' : 'ltr'} className="w-full rounded-sm bg-well px-3 py-2 text-[15px] text-ink-soft">
                          {l.sample}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <FormError>{error}</FormError>
                <Button size="lg" className="mt-8" busy={busy} onClick={() => void save({ step: 'language', language }, 'site')}>
                  Continue
                </Button>
              </>
            )}
            {step === 'site' && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void finish(false);
                }}
                noValidate
              >
                <h1 className="text-[2.2rem] font-extrabold sm:text-[2.6rem]">What site do you want to check first?</h1>
                <p className="mt-3 text-[17px] text-ink-soft">Paste the public link, like the one Vercel, Netlify or Lovable gave you. It takes about two minutes.</p>
                <div className="mt-8 flex flex-col gap-4">
                  <Field label="Website address" name="site" inputMode="url" autoComplete="url" placeholder="myproject.vercel.app" value={site} onChange={(e) => { setSite(e.target.value); setSiteError(''); }} error={siteError} />
                  <FormError>{error}</FormError>
                  <div className="flex flex-wrap items-center gap-3">
                    <Button type="submit" size="lg" busy={busy} disabled={!site.trim()}>
                      Finish setup
                    </Button>
                    <Button variant="ghost" onClick={() => void finish(true)} disabled={busy}>
                      I'll do it later
                    </Button>
                  </div>
                </div>
              </form>
            )}
          </motion.section>
        </AnimatePresence>
      </main>
    </div>
  );
}
