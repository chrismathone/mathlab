import { NextResponse } from 'next/server';
import { EYWA_COOKIE_OPTIONS, EYWA_ORIGIN, SSO_RESPONSE_HEADERS, VERIFIER_COOKIE, eywaChallenge, getEywaSecret, newEywaToken } from '@/lib/sso/eywa-protocol';

export async function GET() {
  if (!getEywaSecret()) {
    return NextResponse.json({ error: { code: 'UNAVAILABLE', message: '기출분석 연결을 사용할 수 없습니다' } },
      { status: 503, headers: SSO_RESPONSE_HEADERS });
  }
  const verifier = newEywaToken();
  const authorize = new URL('/api/connected-apps/mathlab/authorize', EYWA_ORIGIN);
  authorize.searchParams.set('challenge', eywaChallenge(verifier));
  const response = new NextResponse(null, {
    status: 303, headers: { ...SSO_RESPONSE_HEADERS, Location: authorize.toString() },
  });
  response.cookies.set(VERIFIER_COOKIE, verifier, { ...EYWA_COOKIE_OPTIONS, maxAge: 300 });
  return response;
}
