import { useCallback, useEffect, useState } from 'react';
import { ArrowClockwise } from '@phosphor-icons/react';
import { Logo } from '@/components/ui/Brand';
import { Button } from '@/components/ui/Button';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { timeAgo } from '@/lib/format';

interface Mail {
  id: string;
  to: string;
  subject: string;
  html: string;
  kind: string;
  sentAt: string;
}

/** Development only: emails the API "sent" to the local outbox. */
export function DevMailPage() {
  const [mails, setMails] = useState<Mail[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ messages: Mail[] }>('/dev/mail')
      .then((r) => {
        setMails(r.messages);
        setOpen((o) => o ?? r.messages[0]?.id ?? null);
      })
      .catch(() => setError('The outbox is only available in development with MAIL_DRIVER=outbox.'));
  }, []);
  useEffect(load, [load]);
  const current = mails?.find((m) => m.id === open);
  return (
    <div className="mx-auto max-w-6xl px-5 py-6">
      <header className="flex items-center gap-4">
        <Logo />
        <h1 className="text-xl font-extrabold">Dev outbox</h1>
        <Button size="sm" variant="secondary" className="ml-auto" onClick={load} icon={<ArrowClockwise size={16} aria-hidden="true" />}>
          Refresh
        </Button>
      </header>
      {error && <p className="mt-8 text-ink-soft">{error}</p>}
      {mails?.length === 0 && <p className="mt-8 text-ink-soft">No emails yet.</p>}
      {mails && mails.length > 0 && (
        <div className="mt-6 grid gap-5 md:grid-cols-[320px_1fr]">
          <ul className="space-y-2">
            {mails.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => setOpen(m.id)} className={cn('w-full rounded-md border bg-card p-3 text-left', open === m.id ? 'border-ink' : 'border-line hover:border-line-strong')}>
                  <span className="block truncate font-semibold">{m.subject}</span>
                  <span className="block truncate text-sm text-ink-soft">
                    {m.to} · {timeAgo(m.sentAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {current && <iframe title={current.subject} sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={current.html.replace('<head>', '<head><base target="_blank">')} className="h-[80vh] w-full rounded-md border border-line bg-white" />}
        </div>
      )}
    </div>
  );
}
