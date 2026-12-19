import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CLIENT, GOOD_PASSWORD, makeApp, startDb } from './helpers.js';

let db: Awaited<ReturnType<typeof startDb>>;
beforeAll(async () => {
  db = await startDb();
});
afterAll(async () => db.stop());
beforeEach(async () => db.reset());

const cookieOf = (res: request.Response, name: string) => ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${name}=`))?.split(';')[0];

async function register(t: ReturnType<typeof makeApp>, email = 'ayesha@example.com') {
  const res = await request(t.app).post('/api/v1/auth/register').send({ name: 'Ayesha Khan', email, password: GOOD_PASSWORD });
  expect(res.status).toBe(201);
  return res;
}

describe('register, verify, login', () => {
  it('registers, sends a verification link, and confirms the email', async () => {
    const t = makeApp();
    const res = await register(t);
    expect(res.body.user).toMatchObject({ email: 'ayesha@example.com', emailVerified: false, onboarding: { completedAt: null } });
    expect(res.body.accessToken).toBeTruthy();
    expect(cookieOf(res, 'sc_rt')).toBeTruthy();
    const mail = t.mailer.last('verify-email')!;
    const token = /token=([A-Za-z0-9_-]+)/.exec(mail.text)![1];
    expect((await request(t.app).post('/api/v1/auth/verify-email').send({ token })).status).toBe(200);
    const me = await request(t.app).get('/api/v1/me').set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(me.body.emailVerified).toBe(true);
    // A link works once
    expect((await request(t.app).post('/api/v1/auth/verify-email').send({ token })).status).toBe(410);
  });

  it('rejects a duplicate email and weak passwords with field errors', async () => {
    const t = makeApp();
    await register(t);
    const dup = await request(t.app).post('/api/v1/auth/register').send({ name: 'Other', email: 'AYESHA@example.com', password: GOOD_PASSWORD });
    expect(dup.status).toBe(409);
    expect(dup.body.details.fields.email).toBeTruthy();
    const weak = await request(t.app).post('/api/v1/auth/register').send({ name: 'Other', email: 'b@example.com', password: 'password' });
    expect(weak.status).toBe(422);
    expect(weak.body.details.fields.password).toBeTruthy();
  });

  it('logs in, and locks the account after repeated wrong passwords', async () => {
    const t = makeApp();
    await register(t);
    const ok = await request(t.app).post('/api/v1/auth/login').send({ email: 'ayesha@example.com', password: GOOD_PASSWORD });
    expect(ok.status).toBe(200);
    for (let i = 0; i < 5; i++) expect((await request(t.app).post('/api/v1/auth/login').send({ email: 'ayesha@example.com', password: 'wrong-pass-1' })).status).toBe(401);
    const locked = await request(t.app).post('/api/v1/auth/login').send({ email: 'ayesha@example.com', password: GOOD_PASSWORD });
    expect(locked.status).toBe(429);
    t.clock.advance(16 * 60_000);
    expect((await request(t.app).post('/api/v1/auth/login').send({ email: 'ayesha@example.com', password: GOOD_PASSWORD })).status).toBe(200);
  });

  it('does not say whether an email exists on login', async () => {
    const t = makeApp();
    const res = await request(t.app).post('/api/v1/auth/login').send({ email: 'nobody@example.com', password: GOOD_PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.message).not.toMatch(/no account|not found/i);
  });
});

describe('sessions', () => {
  it('rotates the refresh token and detects reuse', async () => {
    const t = makeApp();
    const res = await register(t);
    const rt = cookieOf(res, 'sc_rt')!;
    expect((await request(t.app).post('/api/v1/auth/refresh').set('Cookie', rt)).status).toBe(403); // missing client header
    const r1 = await request(t.app).post('/api/v1/auth/refresh').set(CLIENT).set('Cookie', rt);
    expect(r1.status).toBe(200);
    const rt2 = cookieOf(r1, 'sc_rt')!;
    expect(rt2).not.toBe(rt);
    t.clock.advance(60_000); // past the grace window
    expect((await request(t.app).post('/api/v1/auth/refresh').set(CLIENT).set('Cookie', rt)).status).toBe(401);
    // Reuse revoked the whole family, so the new token is dead too
    expect((await request(t.app).post('/api/v1/auth/refresh').set(CLIENT).set('Cookie', rt2)).status).toBe(401);
  });

  it('signs out everywhere', async () => {
    const t = makeApp();
    const a = await register(t);
    const b = await request(t.app).post('/api/v1/auth/login').send({ email: 'ayesha@example.com', password: GOOD_PASSWORD });
    const list = await request(t.app).get('/api/v1/me/sessions').set('Authorization', `Bearer ${a.body.accessToken}`);
    expect(list.body.sessions).toHaveLength(2);
    expect((await request(t.app).post('/api/v1/auth/logout-all').set(CLIENT).set('Authorization', `Bearer ${a.body.accessToken}`)).status).toBe(204);
    expect((await request(t.app).get('/api/v1/me').set('Authorization', `Bearer ${b.body.accessToken}`)).status).toBe(401);
  });
});

describe('forgot password', () => {
  it('resets with the emailed 6-digit code and signs out other sessions', async () => {
    const t = makeApp();
    const reg = await register(t);
    const ask = await request(t.app).post('/api/v1/auth/forgot-password').send({ email: 'ayesha@example.com' });
    expect(ask.status).toBe(200);
    const unknown = await request(t.app).post('/api/v1/auth/forgot-password').send({ email: 'nobody@example.com' });
    expect(unknown.body).toEqual(ask.body);
    const code = /\b(\d{6})\b/.exec(t.mailer.last('reset-otp')!.subject)![1]!;
    const wrong = code === '000000' ? '111111' : '000000';
    expect((await request(t.app).post('/api/v1/auth/verify-reset-otp').send({ email: 'ayesha@example.com', otp: wrong })).status).toBe(400);
    const ok = await request(t.app).post('/api/v1/auth/verify-reset-otp').send({ email: 'ayesha@example.com', otp: code });
    expect(ok.status).toBe(200);
    const reset = await request(t.app).post('/api/v1/auth/reset-password').send({ resetToken: ok.body.resetToken, newPassword: 'brand-new-pass-9' });
    expect(reset.status).toBe(200);
    expect((await request(t.app).post('/api/v1/auth/login').send({ email: 'ayesha@example.com', password: GOOD_PASSWORD })).status).toBe(401);
    expect((await request(t.app).post('/api/v1/auth/login').send({ email: 'ayesha@example.com', password: 'brand-new-pass-9' })).status).toBe(200);
    expect((await request(t.app).get('/api/v1/me').set('Authorization', `Bearer ${reg.body.accessToken}`)).status).toBe(401);
    // The reset token works once
    expect((await request(t.app).post('/api/v1/auth/reset-password').send({ resetToken: ok.body.resetToken, newPassword: 'another-pass-77' })).status).toBe(410);
  });

  it('expires the code after 10 minutes', async () => {
    const t = makeApp();
    await register(t);
    await request(t.app).post('/api/v1/auth/forgot-password').send({ email: 'ayesha@example.com' });
    const code = /\b(\d{6})\b/.exec(t.mailer.last('reset-otp')!.subject)![1]!;
    t.clock.advance(11 * 60_000);
    expect((await request(t.app).post('/api/v1/auth/verify-reset-otp').send({ email: 'ayesha@example.com', otp: code })).status).toBe(410);
  });
});

describe('onboarding and account', () => {
  it('walks persona → language → first site, then deletes the account', async () => {
    const t = makeApp();
    const reg = await register(t);
    const auth = { Authorization: `Bearer ${reg.body.accessToken}` };
    expect((await request(t.app).post('/api/v1/me/onboarding').set(auth).send({ step: 'persona', persona: 'student' })).body.persona).toBe('student');
    expect((await request(t.app).post('/api/v1/me/onboarding').set(auth).send({ step: 'language', language: 'ur' })).body.language).toBe('ur');
    const bad = await request(t.app).post('/api/v1/me/onboarding').set(auth).send({ step: 'finish', firstSiteUrl: 'http://localhost:3000' });
    expect(bad.status).toBe(422);
    const done = await request(t.app).post('/api/v1/me/onboarding').set(auth).send({ step: 'finish', firstSiteUrl: 'myproject.vercel.app' });
    expect(done.body.onboarding).toMatchObject({ firstSiteUrl: 'https://myproject.vercel.app/' });
    expect(done.body.onboarding.completedAt).toBeTruthy();
    expect((await request(t.app).post('/api/v1/me/delete').set(auth).send({ password: 'not-it-123' })).status).toBe(401);
    expect((await request(t.app).post('/api/v1/me/delete').set(auth).send({ password: GOOD_PASSWORD })).status).toBe(204);
    expect((await request(t.app).post('/api/v1/auth/login').send({ email: 'ayesha@example.com', password: GOOD_PASSWORD })).status).toBe(401);
  });
});
