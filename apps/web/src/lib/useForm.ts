import { useState, type FormEvent } from 'react';
import type { ZodType } from 'zod';
import { ApiError } from './api';

/** Client-side Zod check first (same schema as the server), then server field errors mapped back onto fields. */
export function useForm<T extends Record<string, unknown>>(schema: ZodType, initial: T) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof T | 'form', string>>>({});
  const [busy, setBusy] = useState(false);

  const set = <K extends keyof T>(k: K, v: T[K]) => {
    setValues((s) => ({ ...s, [k]: v }));
    setErrors((e) => (e[k] || e.form ? { ...e, [k]: undefined, form: undefined } : e));
  };

  const submit = (fn: (v: T) => Promise<void>) => async (e?: FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const next: Partial<Record<keyof T, string>> = {};
      for (const issue of parsed.error.issues) {
        const k = issue.path[0] as keyof T;
        next[k] ??= issue.message;
      }
      setErrors(next);
      const first = Object.keys(next)[0];
      if (first) document.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    setBusy(true);
    setErrors({});
    try {
      await fn(parsed.data as T);
    } catch (err) {
      if (err instanceof ApiError) {
        const f = err.fields as Partial<Record<keyof T, string>>;
        setErrors(Object.keys(f).length ? f : { form: err.message } as Partial<Record<keyof T | 'form', string>>);
      } else setErrors({ form: 'Something went wrong. Please try again.' } as Partial<Record<keyof T | 'form', string>>);
    } finally {
      setBusy(false);
    }
  };

  return { values, set, errors, setErrors, busy, submit };
}
