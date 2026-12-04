import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { findEywaExamAccount } from '@/lib/sso/eywa-session';
import {
  EXAM_SESSION_COOKIE, EXAM_SESSION_SECONDS, EYWA_COOKIE_OPTIONS, SSO_RESPONSE_HEADERS, VERIFIER_COOKIE,
  eywaSessionDigest, getEywaSecret, newEywaToken, verifyEywaTicket,
} from '@/lib/sso/eywa-protocol';

function rejected(status = 401) {
  return NextResponse.json({
    error: {
      code: status === 503 ? 'UNAVAILABLE' : 'UNAUTHORIZED',
      message: '기출분석 연결을 완료하지 못했습니다. 에이와에서 다시 시작해 주세요.',
    },
  }, { status, headers: SSO_RESPONSE_HEADERS });
}

export async function GET(request: NextRequest) {
  const secret = getEywaSecret();
  if (!secret) return rejected(503);

  const tickets = request.nextUrl.searchParams.getAll('ticket');
  const verifier = request.cookies.get(VERIFIER_COOKIE)?.value;
  const claims = tickets.length === 1 && verifier ? verifyEywaTicket(tickets[0], verifier, secret) : null;
  if (!claims) return rejected();

  try {
    const account = await findEywaExamAccount();
    if (!account?.tenant || claims.exp * 1000 <= Date.now()) return rejected();

    const token = newEywaToken();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + EXAM_SESSION_SECONDS * 1000);
    // 유니크 키가 서버 인스턴스 간 동시 교환을 막는다. 만료 행만 정리한다.
    await prisma.$transaction([
      prisma.eywaExamSession.deleteMany({ where: { expiresAt: { lte: now } } }),
      prisma.eywaExamSession.create({
        data: {
          ticketId: claims.jti, challenge: claims.challenge, subject: claims.sub,
          userId: account.id, tenantId: account.tenant.id,
          sessionDigest: eywaSessionDigest(token, secret), expiresAt,
        },
      }),
    ]);
    if (claims.exp * 1000 <= Date.now()) return rejected();

    const response = new NextResponse(null, {
      status: 303, headers: { ...SSO_RESPONSE_HEADERS, Location: '/exam-analysis' },
    });
    response.cookies.set(VERIFIER_COOKIE, '', { ...EYWA_COOKIE_OPTIONS, maxAge: 0 });
    response.cookies.set(EXAM_SESSION_COOKIE, token, { ...EYWA_COOKIE_OPTIONS, maxAge: EXAM_SESSION_SECONDS });
    return response;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'P2002') return rejected();
    console.error('[eywa-sso] 기출분석 티켓 교환 실패');
    return rejected(503);
  }
}
