import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { isEywaSameOrigin } from '@/lib/sso/eywa-session';
import {
  EXAM_SESSION_COOKIE, EYWA_COOKIE_OPTIONS, SSO_RESPONSE_HEADERS, eywaSessionDigest, getEywaSecret, isEywaToken,
} from '@/lib/sso/eywa-protocol';

export async function POST(request: NextRequest) {
  if (!isEywaSameOrigin(request)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '권한이 없습니다' } },
      { status: 403, headers: SSO_RESPONSE_HEADERS });
  }

  const token = request.cookies.get(EXAM_SESSION_COOKIE)?.value;
  const secret = getEywaSecret();
  let response = new NextResponse(null, { status: 204, headers: SSO_RESPONSE_HEADERS });
  if (secret && isEywaToken(token)) {
    try {
      await prisma.eywaExamSession.updateMany({
        where: { sessionDigest: eywaSessionDigest(token, secret) },
        data: { sessionDigest: null },
      });
    } catch {
      console.error('[eywa-sso] 기출분석 로그아웃 처리 실패');
      response = NextResponse.json({ error: { code: 'UNAVAILABLE', message: '로그아웃 처리에 실패했습니다' } },
        { status: 503, headers: SSO_RESPONSE_HEADERS });
    }
  }
  response.cookies.set(EXAM_SESSION_COOKIE, '', { ...EYWA_COOKIE_OPTIONS, maxAge: 0 });
  return response;
}
