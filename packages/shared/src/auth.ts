import { z } from 'zod';

/** Account, onboarding and session contracts. Shared by API and web so both validate the same way. */

export const PERSONAS = [
  { id: 'vibe-coder', label: 'I build sites with AI tools', hint: 'Lovable, Bolt, Cursor, v0, Claude…' },
  { id: 'student', label: "I'm a student", hint: 'Projects, assignments, portfolios' },
  { id: 'freelancer', label: 'I build sites for clients', hint: 'Reports you can hand over' },
  { id: 'business-owner', label: 'I own a business website', hint: 'Someone else built it for me' },
] as const;
export const PERSONA_IDS = PERSONAS.map((p) => p.id) as [string, ...string[]];
export type Persona = (typeof PERSONAS)[number]['id'];

export const LANGUAGES = ['en', 'ur'] as const;
export type Language = (typeof LANGUAGES)[number];

const COMMON_PASSWORDS = new Set(['password', 'password1', '12345678', '123456789', 'qwerty123', 'iloveyou', 'pakistan', 'pakistan1', 'shipcheck', '11111111', 'abc12345']);

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'Enter an email address like name@example.com.' }));

export const password = z
  .string()
  .min(8, 'Use at least 8 characters.')
  .max(128, 'Use at most 128 characters.')
  .refine((p) => !COMMON_PASSWORDS.has(p.toLowerCase()), 'That password is too easy to guess. Try a short phrase instead.')
  .refine((p) => /[a-zA-Z]/.test(p) && /[^a-zA-Z]/.test(p), 'Mix letters with at least one number or symbol.');

const name = z.string().trim().min(2, 'Enter your name.').max(80, 'Use at most 80 characters.');

export const registerSchema = z.strictObject({ name, email, password });
export type RegisterInput = z.input<typeof registerSchema>;

export const loginSchema = z.strictObject({ email, password: z.string().min(1, 'Enter your password.').max(128) });
export const forgotPasswordSchema = z.strictObject({ email });
export const verifyResetOtpSchema = z.strictObject({ email, otp: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code.') });
export const resetPasswordSchema = z.strictObject({ resetToken: z.string().min(20).max(200), newPassword: password });
export const changePasswordSchema = z.strictObject({ currentPassword: z.string().min(1, 'Enter your current password.').max(128), newPassword: password });
export const verifyEmailSchema = z.strictObject({ token: z.string().min(20).max(200) });
export const deleteAccountSchema = z.strictObject({ password: z.string().min(1, 'Enter your password.').max(128) });

export const updateMeSchema = z.strictObject({
  name: name.optional(),
  language: z.enum(LANGUAGES).optional(),
  persona: z.enum(PERSONA_IDS).optional(),
  emailScanDone: z.boolean().optional(),
});

/** One onboarding step at a time, so a refresh resumes where the person left off. */
export const onboardingSchema = z.discriminatedUnion('step', [
  z.strictObject({ step: z.literal('persona'), persona: z.enum(PERSONA_IDS) }),
  z.strictObject({ step: z.literal('language'), language: z.enum(LANGUAGES) }),
  z.strictObject({ step: z.literal('finish'), firstSiteUrl: z.string().trim().max(2048).optional() }),
]);
export type OnboardingInput = z.infer<typeof onboardingSchema>;

export const meSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  persona: z.string().nullable(),
  language: z.enum(LANGUAGES),
  emailScanDone: z.boolean(),
  onboarding: z.object({
    personaSetAt: z.string().nullable(),
    languageSetAt: z.string().nullable(),
    completedAt: z.string().nullable(),
    firstSiteUrl: z.string().nullable(),
  }),
  createdAt: z.string(),
});
export type Me = z.infer<typeof meSchema>;

export const authResponseSchema = z.object({ accessToken: z.string(), expiresIn: z.number(), user: meSchema });
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const sessionSchema = z.object({
  id: z.string(),
  current: z.boolean(),
  device: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string(),
});
export type Session = z.infer<typeof sessionSchema>;
