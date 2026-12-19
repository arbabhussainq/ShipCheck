import type { Me } from '@shipcheck/shared';
import { AppError } from '../../core/errors.js';
import { User, type UserDoc } from './model.js';

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

export function toMe(u: UserDoc): Me {
  return {
    id: String(u._id),
    name: u.name,
    email: u.email,
    emailVerified: !!u.emailVerified,
    persona: u.persona ?? null,
    language: (u.language as Me['language']) ?? 'en',
    emailScanDone: !!u.emailScanDone,
    onboarding: {
      personaSetAt: iso(u.onboarding?.personaSetAt),
      languageSetAt: iso(u.onboarding?.languageSetAt),
      completedAt: iso(u.onboarding?.completedAt),
      firstSiteUrl: u.onboarding?.firstSiteUrl ?? null,
    },
    createdAt: iso((u as { createdAt?: Date }).createdAt) ?? new Date(0).toISOString(),
  };
}

export async function loadMe(userId: string): Promise<Me> {
  const u = await User.findById(userId).lean<UserDoc>();
  if (!u) throw new AppError('NOT_FOUND', 'Account not found.');
  return toMe(u);
}
