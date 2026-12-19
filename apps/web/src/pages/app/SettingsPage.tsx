import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Desktop } from '@phosphor-icons/react';
import { changePasswordSchema, deleteAccountSchema, PERSONAS, type Me, type Session } from '@shipcheck/shared/auth';
import { Button } from '@/components/ui/Button';
import { Field, FormError, PasswordField } from '@/components/ui/Field';
import { api, ApiError, setAccessToken } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/cn';
import { timeAgo } from '@/lib/format';
import { useForm } from '@/lib/useForm';

function Panel({ title, intro, children, danger }: { title: string; intro?: string; children: ReactNode; danger?: boolean }) {
  return (
    <section className={cn('grid gap-6 border-t py-8 md:grid-cols-[240px_1fr]', danger ? 'border-ring-fixes/40' : 'border-line')}>
      <div>
        <h2 className={cn('text-xl font-extrabold', danger && 'text-fixes-text')}>{title}</h2>
        {intro && <p className="mt-1.5 text-sm text-ink-soft">{intro}</p>}
      </div>
      <div className="min-w-0 max-w-lg">{children}</div>
    </section>
  );
}

const radioCls = (on: boolean) => cn('flex cursor-pointer items-center gap-3 rounded-md border-2 bg-card px-4 py-3 text-[15px] transition-colors', on ? 'border-ink' : 'border-line hover:border-line-strong');

export function SettingsPage() {
  const { me, setMe, logout } = useAuth();
  const nav = useNavigate();
  const [name, setName] = useState(me!.name);
  const [savingName, setSavingName] = useState(false);

  const patch = async (body: Partial<Pick<Me, 'name' | 'language' | 'persona' | 'emailScanDone'>>, done: string) => {
    try {
      setMe(await api<Me>('/me', { method: 'PATCH', body }));
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not save.');
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-[2.4rem] font-extrabold">Account</h1>
      <p className="mt-2 text-ink-soft">{me!.email}</p>
      <div className="mt-8">
        <Panel title="Profile">
          <form
            className="flex items-end gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setSavingName(true);
              await patch({ name: name.trim() }, 'Name saved.');
              setSavingName(false);
            }}
          >
            <Field label="Your name" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="flex-1" />
            <Button type="submit" variant="secondary" busy={savingName} disabled={name.trim() === me!.name || name.trim().length < 2} className="h-12">
              Save
            </Button>
          </form>
          <fieldset className="mt-6">
            <legend className="text-sm font-semibold">What describes you</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {PERSONAS.map((p) => (
                <label key={p.id} className={radioCls(me!.persona === p.id)}>
                  <input type="radio" name="persona" checked={me!.persona === p.id} onChange={() => void patch({ persona: p.id }, 'Saved.')} className="accent-[var(--c-cobalt)]" />
                  {p.label}
                </label>
              ))}
            </div>
          </fieldset>
        </Panel>

        <Panel title="Explanations" intro="The language new scans and reports are written in.">
          <div className="grid gap-2 sm:grid-cols-2">
            {(
              [
                ['en', 'English'],
                ['ur', 'اردو · Urdu'],
              ] as const
            ).map(([id, label]) => (
              <label key={id} className={radioCls(me!.language === id)}>
                <input type="radio" name="language" checked={me!.language === id} onChange={() => void patch({ language: id }, 'Language saved.')} className="accent-[var(--c-cobalt)]" />
                {label}
              </label>
            ))}
          </div>
          <label className="mt-5 flex cursor-pointer items-start gap-3 text-[15px]">
            <input type="checkbox" checked={me!.emailScanDone} onChange={(e) => void patch({ emailScanDone: e.target.checked }, e.target.checked ? "We'll email you when a scan finishes." : 'Scan emails turned off.')} className="mt-0.5 size-5 accent-[var(--c-cobalt)]" />
            <span>Email me when a scan finishes</span>
          </label>
        </Panel>

        <Panel title="Password" intro="Changing it signs out your other devices.">
          <ChangePassword />
        </Panel>

        <Panel title="Where you're signed in">
          <Sessions onSignedOutEverywhere={() => nav('/login', { replace: true })} />
        </Panel>

        <Panel title="Delete account" intro="Removes your account, all scans, reports and screenshots. This can't be undone." danger>
          <DeleteAccount
            onDeleted={() => {
              setAccessToken(null);
              void logout();
              nav('/', { replace: true });
            }}
          />
        </Panel>
      </div>
    </div>
  );
}

function ChangePassword() {
  const f = useForm(changePasswordSchema, { currentPassword: '', newPassword: '' });
  const submit = f.submit(async (v) => {
    await api('/auth/change-password', { body: v });
    f.set('currentPassword', '');
    f.set('newPassword', '');
    toast.success('Password changed. Other devices were signed out.');
  });
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <FormError>{f.errors.form}</FormError>
      <PasswordField label="Current password" name="currentPassword" autoComplete="current-password" value={f.values.currentPassword} onChange={(e) => f.set('currentPassword', e.target.value)} error={f.errors.currentPassword} />
      <PasswordField label="New password" name="newPassword" autoComplete="new-password" showStrength value={f.values.newPassword} onChange={(e) => f.set('newPassword', e.target.value)} error={f.errors.newPassword} />
      <Button type="submit" busy={f.busy} className="self-start">
        Change password
      </Button>
    </form>
  );
}

function Sessions({ onSignedOutEverywhere }: { onSignedOutEverywhere: () => void }) {
  const { logout } = useAuth();
  const [list, setList] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<{ sessions: Session[] }>('/me/sessions')
      .then((r) => setList(r.sessions))
      .catch(() => setList([]));
  }, []);
  useEffect(load, [load]);
  const revoke = async (id: string) => {
    await api(`/me/sessions/${id}`, { method: 'DELETE' }).catch(() => undefined);
    toast.success('Signed out of that device.');
    load();
  };
  const everywhere = async () => {
    setBusy(true);
    try {
      await api('/auth/logout-all', { method: 'POST' });
      await logout();
      onSignedOutEverywhere();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not sign out everywhere.');
      setBusy(false);
    }
  };
  return (
    <div>
      <ul className="space-y-2">
        {list?.map((s) => (
          <li key={s.id} className="flex items-center gap-3 rounded-md border border-line bg-card px-4 py-3">
            <Desktop size={22} className="shrink-0 text-ink-soft" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{s.device}</span>
              <span className="block text-sm text-ink-soft">{s.current ? 'This device' : `Last used ${timeAgo(s.lastUsedAt)}`}</span>
            </span>
            {!s.current && (
              <button type="button" onClick={() => void revoke(s.id)} className="text-sm font-semibold text-fixes-text hover:underline">
                Sign out
              </button>
            )}
          </li>
        ))}
      </ul>
      <Button variant="secondary" busy={busy} onClick={() => void everywhere()} className="mt-4">
        Sign out everywhere
      </Button>
    </div>
  );
}

function DeleteAccount({ onDeleted }: { onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const f = useForm(deleteAccountSchema, { password: '' });
  const submit = f.submit(async (v) => {
    await api('/me/delete', { body: v });
    toast.success('Your account and scans were deleted.');
    onDeleted();
  });
  if (!open)
    return (
      <Button variant="secondary" onClick={() => setOpen(true)} className="border-ring-fixes/50 text-fixes-text">
        Delete my account
      </Button>
    );
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-md border-2 border-ring-fixes/50 p-4">
      <p className="text-[15px]">Enter your password to confirm. Everything is deleted straight away.</p>
      <FormError>{f.errors.form}</FormError>
      <PasswordField label="Password" name="password" autoComplete="current-password" autoFocus value={f.values.password} onChange={(e) => f.set('password', e.target.value)} error={f.errors.password} />
      <div className="flex gap-3">
        <Button type="submit" variant="danger" busy={f.busy}>
          Delete everything
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Keep my account
        </Button>
      </div>
    </form>
  );
}
