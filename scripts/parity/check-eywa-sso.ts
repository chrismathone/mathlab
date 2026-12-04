/**
 * Disposable PostgreSQL only, after applying the schema and manual migration.
 * DATABASE_URL must point to localhost/mathlab_sso_test. Run npm run build first.
 * Use PLAYWRIGHT_CHROME_EXECUTABLE for a locally installed Chrome, or install Playwright Chromium.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { PrismaClient, type ExamSubject } from '@prisma/client';
import { chromium, expect } from '@playwright/test';
import { encode } from 'next-auth/jwt';
import { GET as startWithoutServer } from '../../src/app/api/sso/eywa/start/route';
import { PROMPT_VERSION } from '../../src/lib/exam-analysis/constants';

const dbUrl = new URL(process.env.DATABASE_URL ?? '');
assert(['localhost', '127.0.0.1'].includes(dbUrl.hostname) && dbUrl.pathname === '/mathlab_sso_test');
const prisma = new PrismaClient();
const origin = 'http://localhost:3447';
const signingSecret = randomBytes(32).toString('hex');
const nextAuthSecret = randomBytes(32).toString('hex');
const verifierName = '__Host-mathlab-eywa-verifier';
const sessionName = '__Host-mathlab-eywa-exam';
const subject = randomUUID();
const examiner = '합성 시험 계정';

function signTicket(challenge: string, overrides: Record<string, unknown> = {}, key = signingSecret) {
  const iat = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(JSON.stringify({
    iss: 'https://www.aywa.co.kr',
    aud: 'https://mathlab.para-x.co.kr',
    tenant: 'becaa316-e636-42e9-9d09-08b133e0b094',
    scope: 'exam-analysis',
    sub: subject,
    challenge, jti: randomUUID(), iat, exp: iat + 60, ...overrides,
  })).toString('base64url');
  return `${payload}.${createHmac('sha256', key).update(payload).digest('base64url')}`;
}

function request(path: string, options?: RequestInit) {
  return fetch(`${origin}${path}`, { ...options, redirect: 'manual' });
}

async function start() {
  const response = await request('/api/sso/eywa/start?redirect=https://example.invalid');
  assert.equal(response.status, 303);
  const authorize = new URL(response.headers.get('location') ?? '');
  assert.equal(authorize.origin + authorize.pathname, 'https://www.aywa.co.kr/api/connected-apps/mathlab/authorize');
  assert.deepEqual([...authorize.searchParams.keys()], ['challenge']);
  const header = response.headers.getSetCookie()[0];
  for (const flag of ['HttpOnly', 'Secure', 'SameSite=lax', 'Path=/']) {
    assert(header.toLowerCase().includes(flag.toLowerCase()), `Missing verifier flag ${flag}`);
  }
  assert(!/domain=/i.test(header));
  const cookie = header.split(';')[0];
  assert(cookie.startsWith(`${verifierName}=`));
  const verifier = cookie.slice(verifierName.length + 1);
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  assert(challenge === authorize.searchParams.get('challenge'), 'Redirect must match verifier challenge');
  return { cookie, challenge };
}

function callback(ticket: string, cookie: string) {
  return request(`/api/sso/eywa/callback?ticket=${ticket}`, { headers: { Cookie: cookie } });
}

async function seed() {
  assert.equal(await prisma.tenant.count(), 0, 'Use a fresh disposable test database');
  const tenant = await prisma.tenant.create({ data: {
    slug: 'csganga', name: '합성 학원',
    subscription: { create: { plan: 'pro', status: 'active' } },
  } });
  const other = await prisma.tenant.create({ data: { slug: 'unrelated', name: '다른 학원' } });
  const shared = await prisma.user.create({ data: {
    username: 'injaewon', name: examiner, role: 'OWNER', tenantId: tenant.id, passwordHash: 'unusable-fixture',
  } });
  const peer = await prisma.user.create({ data: {
    username: 'synthetic-teacher', name: '합성 강사', role: 'TEACHER', tenantId: tenant.id, passwordHash: 'unusable-fixture',
  } });
  const outsider = await prisma.user.create({ data: {
    username: 'unrelated-teacher', name: '다른 강사', role: 'TEACHER', tenantId: other.id, passwordHash: 'unusable-fixture',
  } });
  const papers = await Promise.all(([
    ['sso-fixture-math', '합성 수학 시험지', 'MATH', peer],
    ['sso-fixture-english', '합성 영어 시험지', 'ENGLISH', shared],
    ['sso-fixture-other', '다른 지점 시험지', 'MATH', outsider],
  ] as const).map(([id, title, paperSubject, teacher]) => prisma.examPaper.create({
    data: {
      id, title, subject: paperSubject as ExamSubject, grade: '고1', teacherId: teacher.id, tenantId: teacher.tenantId!,
      fileUrls: '', fileType: 'pdf', status: 'COMPLETED',
      analyses: { create: {
        modelVersion: `fixture / prompt ${PROMPT_VERSION}`, totalQuestions: 1, totalPoints: 5,
        questions: [{
          question_number: 1, difficulty: '2', points: 5, question_format: 'multiple_choice',
          question_type: paperSubject === 'MATH' ? 'algebra' : 'reading', ai_comment: '합성 문항 분석',
        }],
        summary: { difficulty_distribution: { '2': 1 }, type_distribution: {}, average_difficulty: 2 },
      } },
    },
  })));
  return { tenant, shared, papers };
}

async function main() {
  delete process.env.MATHLAB_EYWA_SSO_SECRET;
  assert.equal((await startWithoutServer()).status, 503, 'Missing secret must close the start endpoint');
  const { tenant, shared, papers: [math, english, foreign] } = await seed();
  const app = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', '3447'], {
    env: { ...process.env, NEXTAUTH_URL: origin, NEXTAUTH_SECRET: nextAuthSecret, MATHLAB_EYWA_SSO_SECRET: signingSecret },
    stdio: 'ignore',
  });

  try {
    for (let retries = 0; retries < 40; retries++) {
      if (app.exitCode !== null) throw new Error(`Next.js exited with code ${app.exitCode}`);
      if (await request('/api/auth/session').then(r => r.ok, () => false)) break;
      await setTimeout(250);
    }
    assert.equal((await request('/api/exam-analysis')).status, 401);
    const browserA = await start();
    const browserB = await start();
    const goodTicket = signTicket(browserA.challenge);
    assert.equal((await callback(goodTicket, '')).status, 401);
    assert.equal((await callback(goodTicket, browserB.cookie)).status, 401);
    await prisma.user.update({ where: { id: shared.id }, data: { role: 'TEACHER' } });
    assert.equal((await callback(goodTicket, browserA.cookie)).status, 401);
    await prisma.user.update({ where: { id: shared.id }, data: { role: 'OWNER' } });
    const now = Math.floor(Date.now() / 1000);
    for (const overrides of [
      { iss: 'https://example.invalid' }, { aud: 'https://example.invalid' },
      { scope: 'billing' }, { tenant: randomUUID() }, { sub: 'invalid' }, { jti: 'invalid' },
      { iat: now - 61, exp: now - 1 }, { iat: now + 10, exp: now + 70 }, { iat: now, exp: now + 61 },
    ]) {
      assert.equal((await callback(signTicket(browserA.challenge, overrides), browserA.cookie)).status, 401);
    }
    assert.equal((await callback(signTicket(browserA.challenge, {}, randomBytes(32).toString('hex')), browserA.cookie)).status, 401);

    const exchanges = await Promise.all([
      callback(goodTicket, browserA.cookie), callback(goodTicket, browserA.cookie),
    ]);
    assert.deepEqual(exchanges.map(r => r.status).sort(), [303, 401]);
    const accepted = exchanges.find(r => r.status === 303)!;
    assert.equal(new URL(accepted.headers.get('location')!, origin).pathname, '/exam-analysis');
    const sessionHeader = accepted.headers.getSetCookie().find(value => value.startsWith(`${sessionName}=`))!;
    assert(/HttpOnly/i.test(sessionHeader) && /Secure/i.test(sessionHeader) && /Max-Age=3600/i.test(sessionHeader));
    const cookie = sessionHeader.split(';')[0];
    assert.equal((await callback(signTicket(browserA.challenge), browserA.cookie)).status, 401, 'Browser challenge is also single-use');
    const headers = { Cookie: cookie };

    const list = await (await request('/api/exam-analysis', { headers })).json();
    assert.deepEqual(list.data.map((paper: { id: string }) => paper.id).sort(), [english.id, math.id].sort());
    for (const paper of [math, english]) {
      for (const suffix of ['', '/results', '/template']) {
        assert.equal((await request(`/api/exam-analysis/${paper.id}${suffix}`, { headers })).status, 200);
      }
    }
    const flags = await (await request('/api/exam-analysis/features', { headers })).json();
    assert.deepEqual(flags, { data: { features: { commentary: true, nearby: true } } });
    assert.equal((await request('/api/exam-analysis/school-search?q=합성', { headers })).status, 200);
    for (const suffix of ['', '/results', '/chart/difficulty', '/section-image/intro']) {
      assert.equal((await request(`/api/exam-analysis/${foreign.id}${suffix}`, { headers })).status, 404);
    }
    assert.deepEqual(await (await request('/api/auth/session', { headers })).json(), {});
    for (const path of [
      '/api/billing', '/api/entitlements', '/api/admin/users', '/api/schools/search?q=합성', '/api/parax/checkout',
      '/api/exam-analysis/teacher-usage', '/api/exam-analysis/templates',
    ]) {
      assert.equal((await request(path, { headers })).status, 401, path);
    }
    for (const path of ['/billing', '/entitlements', '/admin/users', '/exam-analysis/admin']) {
      const blocked = await request(path, { headers });
      assert.equal(blocked.status, 307, path);
      assert.equal(new URL(blocked.headers.get('location')!, origin).pathname, '/login', path);
    }
    const patch = { method: 'PATCH', body: JSON.stringify({ title: '합성 수학 시험지' }) };
    assert.equal((await request(`/api/exam-analysis/${math.id}`, { ...patch, headers })).status, 403);
    assert.equal((await request(`/api/exam-analysis/${math.id}`, { ...patch, headers: { ...headers, Origin: origin } })).status, 200);
    assert.equal((await request('/api/billing/checkout', { method: 'POST', headers: { ...headers, Origin: origin } })).status, 401);
    assert.equal((await request(`/api/users/${shared.id}`, { ...patch, headers: { ...headers, Origin: origin } })).status, 401);

    const normalToken = await encode({
      secret: nextAuthSecret,
      token: { id: shared.id, role: 'OWNER', username: shared.username, name: shared.name, tenantId: tenant.id },
    });
    const normalHeaders = { Cookie: `next-auth.session-token=${normalToken}` };
    for (const path of ['/api/exam-analysis', '/api/billing', '/api/entitlements', '/exam-analysis/admin']) {
      assert.equal((await request(path, { headers: normalHeaders })).status, 200, path);
    }

    const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROME_EXECUTABLE });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      // APIRequestContext와 브라우저가 같은 쿠키 저장소를 쓴다. 발급 서버로 이동하기 전에 로컬 티켓을 만든다.
      const browserStart = await page.request.get(`${origin}/api/sso/eywa/start`, { maxRedirects: 0 });
      assert.equal(browserStart.status(), 303);
      const challenge = new URL(browserStart.headers().location).searchParams.get('challenge')!;
      await page.goto(`${origin}/api/sso/eywa/callback?ticket=${signTicket(challenge)}`);
      await expect(page).toHaveURL(`${origin}/exam-analysis`);
      await expect(page.getByText(examiner, { exact: true })).toBeVisible();
      await expect(page.locator('a[href="/billing"], a[href="/entitlements"], a[href="/exam-analysis/admin"]')).toHaveCount(0);
      for (const paper of [math, english]) {
        await page.getByText(paper.title, { exact: true }).first().click();
        await expect(page.getByRole('button', { name: '기본 분석', exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'AI 코멘트' }).click();
        await expect(page.getByText('합성 문항 분석')).toBeVisible();
      }
      await page.getByTitle('로그아웃').click();
      await expect(page).toHaveURL(`${origin}/login`);
      assert.equal((await page.request.get(`${origin}/api/exam-analysis`)).status(), 401);
      const loggedOut = await prisma.eywaExamSession.findUniqueOrThrow({ where: { challenge } });
      assert.equal(loggedOut.sessionDigest, null);
    } finally {
      await browser.close();
    }

    const row = await prisma.eywaExamSession.findFirstOrThrow({ where: { challenge: browserA.challenge } });
    assert.equal(row.subject, subject);
    await prisma.eywaExamSession.update({ where: { ticketId: row.ticketId }, data: { expiresAt: new Date(0) } });
    assert.equal((await request('/api/exam-analysis', { headers })).status, 401);
    console.log('PASS: Eywa exchange, replay, scoped APIs and browser, ordinary NextAuth session, logout and expiry');
  } finally {
    app.kill();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
