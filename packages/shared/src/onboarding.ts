import type { Me } from './auth.js';

/** Onboarding is done once the last step is saved. No runtime imports, so the route guard stays light. */
export const onboardingComplete = (me: Pick<Me, 'onboarding'>) => !!me.onboarding.completedAt;

/** The step to resume at, for someone who left part-way. */
export function nextOnboardingStep(me: Pick<Me, 'onboarding'>): 'persona' | 'language' | 'site' | null {
  if (me.onboarding.completedAt) return null;
  if (!me.onboarding.personaSetAt) return 'persona';
  if (!me.onboarding.languageSetAt) return 'language';
  return 'site';
}
