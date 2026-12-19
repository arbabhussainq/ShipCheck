import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { CheckCircle, EnvelopeSimple, XCircle } from '@phosphor-icons/react';
import { forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, type AuthResponse } from '@shipcheck/shared/auth';
import { onboardingComplete } from '@shipcheck/shared/onboarding';
import { AuthFrame } from '@/components/AuthFrame';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Field, FormError, PasswordField } from '@/components/ui/Field';
import { OtpInput } from '@/components/ui/OtpInput';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useForm } from '@/lib/useForm';

const linkCls = 'font-semibold text-cobalt-text underline-offset-4 hover:underline';

export function SignupPage() {
  const { accept } = useAuth();
  const nav = useNavigate();
  const f = useForm(registerSchema, { name: '', email: '', password: '' });
  const submit = f.submit(async (v) => {
    const r = await api<AuthResponse>('/auth/register', { body: v, noRetry: true });
    accept(r);
    toast.success(`We sent a confirmation link to ${r.user.email}.`);
    nav('/onboarding', { replace: true });
  });
  return (
    <AuthFrame
      title="Make your free account"
      intro="Test any site you've built: phones, speed, accessibility and security, explained in plain words."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className={linkCls}>
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <FormError>{f.errors.form}</FormError>
        <Field label="Your name" name="name" autoComplete="name" value={f.values.name} onChange={(e) => f.set('name', e.target.value)} error={f.errors.name} />
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} error={f.errors.email} />
        <PasswordField label="Password" name="password" autoComplete="new-password" showStrength value={f.values.password} onChange={(e) => f.set('password', e.target.value)} error={f.errors.password} hint="At least 8 characters, with a number or symbol." />
        <Button type="submit" size="lg" busy={f.busy} className="mt-1 w-full">
          Create account
        </Button>
        <p className="text-center text-[13px] text-ink-soft">Only scan sites you own or have permission to test.</p>
      </form>
    </AuthFrame>
  );
}

export function LoginPage() {
  const { accept } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from;
  const f = useForm(loginSchema, { email: '', password: '' });
  const submit = f.submit(async (v) => {
    const r = await api<AuthResponse>('/auth/login', { body: v, noRetry: true });
    accept(r);
    nav(onboardingComplete(r.user) ? (from ?? '/app') : '/onboarding', { replace: true });
  });
  return (
    <AuthFrame
      title="Welcome back"
      intro="Sign in to run a scan or see your reports."
      footer={
        <>
          New to ShipCheck?{' '}
          <Link to="/signup" className={linkCls}>
            Make a free account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-5">
        <FormError>{f.errors.form}</FormError>
        <Field label="Email" name="email" type="email" autoComplete="email" inputMode="email" value={f.values.email} onChange={(e) => f.set('email', e.target.value)} error={f.errors.email} />
        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          value={f.values.password}
          onChange={(e) => f.set('password', e.target.value)}
          error={f.errors.password}
          aside={
            <Link to="/forgot-password" state={{ email: f.values.email }} className="text-sm font-semibold text-cobalt-text hover:underline">
              Forgot password?
            </Link>
          }
        />
        <Button type="submit" size="lg" busy={f.busy} className="mt-1 w-full">
          Sign in
        </Button>
      </form>
    </AuthFrame>
  );
}

/** Forgot password: email → 6-digit code → new password, all on one page. */
export function ForgotPasswordPage() {
  const nav = useNavigate();
  const loc = useLocation();
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const ef = useForm(forgotPasswordSchema, { email: (loc.state as { email?: string } | null)?.email ?? '' });
  const pf = useForm(resetPasswordSchema.pick({ newPassword: true }), { newPassword: '' });
  const [code, setCode] = useState('');
  const [codeState, setCodeState] = useState<'idle' | 'error' | 'success'>('idle');
  const [codeError, setCodeError] = useState('');
  const [checking, setChecking] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const send = ef.submit(async (v) => {
    await api('/auth/forgot-password', { body: v, noRetry: true });
    setEmail(v.email);
    setStep('code');
    setCooldown(60);
  });
  const resend = async () => {
    try {
      await api('/auth/forgot-password', { body: { email }, noRetry: true });
      setCooldown(60);
      setCode('');
      setCodeState('idle');
      setCodeError('');
      toast.success('We sent a new code.');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not send a new code.');
    }
  };
  const check = async (otp: string) => {
    setChecking(true);
    setCodeError('');
    try {
      const r = await api<{ resetToken: string }>('/auth/verify-reset-otp', { body: { email, otp }, noRetry: true });
      setCodeState('success');
      setResetToken(r.resetToken);
      setTimeout(() => setStep('password'), 450);
    } catch (err) {
      setCodeState('error');
      setCodeError(err instanceof ApiError ? err.message : 'That code did not work.');
    } finally {
      setChecking(false);
    }
  };
  const save = pf.submit(async (v) => {
    try {
      await api('/auth/reset-password', { body: { resetToken, newPassword: v.newPassword }, noRetry: true });
    } catch (err) {
      if (err instanceof ApiError && err.code !== 'VALIDATION_FAILED') {
        toast.error('That reset took too long. Ask for a new code.');
        setStep('email');
        return;
      }
      throw err;
    }
    toast.success('Password changed. Sign in with your new password.');
    nav('/login', { replace: true });
  });

  const steps = ['Email', 'Code', 'New password'];
  const at = step === 'email' ? 0 : step === 'code' ? 1 : 2;
  return (
    <AuthFrame
      title={step === 'email' ? 'Reset your password' : step === 'code' ? 'Check your email' : 'Choose a new password'}
      intro={step === 'email' ? "Enter your email and we'll send you a 6-digit code." : step === 'code' ? <>We sent a code to <strong className="text-ink">{email}</strong>. It works for 10 minutes.</> : 'Use one you don’t use anywhere else.'}
      footer={
        <Link to="/login" className={linkCls}>
          Back to sign in
        </Link>
      }
    >
      <ol className="mb-7 flex items-center gap-2" aria-label="Steps">
        {steps.map((s, i) => (
          <li key={s} className="flex flex-1 flex-col gap-1.5" aria-current={i === at ? 'step' : undefined}>
            <span className={`h-1.5 rounded-full transition-colors duration-300 ${i <= at ? 'bg-cobalt' : 'bg-line'}`} />
            <span className={`text-xs font-semibold ${i === at ? 'text-ink' : 'text-ink-soft'}`}>{s}</span>
          </li>
        ))}
      </ol>
      {step === 'email' && (
        <form onSubmit={send} noValidate className="flex flex-col gap-5">
          <FormError>{ef.errors.form}</FormError>
          <Field label="Email" name="email" type="email" autoComplete="email" value={ef.values.email} onChange={(e) => ef.set('email', e.target.value)} error={ef.errors.email} />
          <Button type="submit" size="lg" busy={ef.busy} className="w-full">
            Send code
          </Button>
        </form>
      )}
      {step === 'code' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (code.length === 6) void check(code);
          }}
          className="flex flex-col gap-5"
        >
          <OtpInput value={code} onChange={(v) => { setCode(v); if (codeState !== 'idle') setCodeState('idle'); }} onComplete={(v) => void check(v)} status={codeState} disabled={checking} />
          {codeError && <FormError>{codeError}</FormError>}
          <Button type="submit" size="lg" busy={checking} disabled={code.length < 6} className="w-full">
            Check code
          </Button>
          <p className="text-sm text-ink-soft">
            No email? Check spam, or{' '}
            {cooldown > 0 ? (
              <span className="tnum">send a new code in {cooldown}s</span>
            ) : (
              <button type="button" onClick={() => void resend()} className="font-semibold text-cobalt-text hover:underline">
                send a new code
              </button>
            )}
            .
          </p>
        </form>
      )}
      {step === 'password' && (
        <form onSubmit={save} noValidate className="flex flex-col gap-5">
          <FormError>{pf.errors.form}</FormError>
          <PasswordField label="New password" name="newPassword" autoComplete="new-password" showStrength autoFocus value={pf.values.newPassword} onChange={(e) => pf.set('newPassword', e.target.value)} error={pf.errors.newPassword} hint="At least 8 characters, with a number or symbol." />
          <Button type="submit" size="lg" busy={pf.busy} className="w-full">
            Save new password
          </Button>
        </form>
      )}
    </AuthFrame>
  );
}

/** Opened from the email link: /verify-email?token=… */
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const { status, reload } = useAuth();
  const [state, setState] = useState<'working' | 'done' | 'failed'>('working');
  const [message, setMessage] = useState('');
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const token = params.get('token') ?? '';
    api('/auth/verify-email', { body: { token }, noRetry: true })
      .then(() => setState('done'))
      .catch((err) => {
        setState('failed');
        setMessage(err instanceof ApiError ? err.message : 'This link did not work.');
      });
  }, [params]);
  useEffect(() => {
    if (state === 'done' && status === 'signedIn') void reload().catch(() => undefined);
  }, [state, status, reload]);
  return (
    <AuthFrame title={state === 'working' ? 'Confirming your email' : state === 'done' ? 'Email confirmed' : 'That link didn’t work'}>
      {state === 'working' && <p className="scan-pulse text-ink-soft">One moment…</p>}
      {state === 'done' && (
        <div className="flex flex-col items-start gap-6">
          <p className="flex items-center gap-2.5 text-[17px]">
            <CheckCircle size={26} weight="fill" className="text-ring-ship" aria-hidden="true" />
            You can now run scans.
          </p>
          <ButtonLink to={status === 'signedIn' ? '/app' : '/login'} size="lg">
            {status === 'signedIn' ? 'Run your first scan' : 'Sign in'}
          </ButtonLink>
        </div>
      )}
      {state === 'failed' && (
        <div className="flex flex-col items-start gap-6">
          <p className="flex items-start gap-2.5 text-[17px] text-ink-soft">
            <XCircle size={26} weight="fill" className="shrink-0 text-ring-fixes" aria-hidden="true" />
            {message} Links work for 24 hours and only once. Sign in and send a new one from the banner at the top.
          </p>
          <ButtonLink to={status === 'signedIn' ? '/app' : '/login'} variant="secondary">
            {status === 'signedIn' ? 'Back to ShipCheck' : 'Sign in'}
          </ButtonLink>
        </div>
      )}
    </AuthFrame>
  );
}

export function CheckInboxNote({ email }: { email: string }) {
  return (
    <p className="flex items-center gap-2 text-sm text-ink-soft">
      <EnvelopeSimple size={18} aria-hidden="true" /> Confirmation sent to {email}
    </p>
  );
}
