import { cookies } from 'next/headers';
import { cache } from 'react';
import type { NextRequest } from 'next/server';
import type { AuthUser } from '@/lib/api/auth';
import { prisma } from '@/lib/db';
import {
  EXAM_SESSION_COOKIE, MATHLAB_ORIGIN, eywaSessionDigest, getEywaSecret, isEywaToken,
} from './eywa-protocol';

/** 비밀번호 관련 필드는 조회하지 않는다. 계정이 비활성화되거나 역할이 바뀌면 세션도 거절한다. */
export async function findEywaExamAccount(id?: string) {
  return prisma.user.findFirst({
    where: {
      id,
      username: 'injaewon',
      role: 'OWNER',
      deletedAt: null,
      tenant: { slug: 'csganga', isActive: true },
    },
    select: {
      id: true, name: true, username: true, grade: true,
      tenant: { select: { id: true, name: true, slug: true } },
    },
  });
}

/** undefined는 쿠키 없음, null은 만료되었거나 검증에 실패한 쿠키. */
export type EywaExamUser = AuthUser & {
  role: 'OWNER';
  tenantId: string;
  tenantName: string;
  authScope: 'exam-analysis';
};

export const getEywaExamUser = cache(async (): Promise<EywaExamUser | null | undefined> => {
  const token = (await cookies()).get(EXAM_SESSION_COOKIE)?.value;
  if (token === undefined) return undefined;
  const secret = getEywaSecret();
  if (!secret || !isEywaToken(token)) return null;

  try {
    const session = await prisma.eywaExamSession.findUnique({
      where: { sessionDigest: eywaSessionDigest(token, secret), expiresAt: { gt: new Date() } },
      select: { userId: true, tenantId: true },
    });
    if (!session) return null;
    const account = await findEywaExamAccount(session.userId);
    if (!account?.tenant || account.tenant.id !== session.tenantId) return null;
    return {
      id: account.id, name: account.name, username: account.username, grade: account.grade,
      role: 'OWNER', tenantId: account.tenant.id,
      tenantName: account.tenant.name, tenantSlug: account.tenant.slug,
      authScope: 'exam-analysis',
    };
  } catch {
    console.error('[eywa-sso] 기출분석 세션 조회 실패');
    return null;
  }
});

export function isEywaSameOrigin(request: NextRequest) {
  const origin = request.headers.get('origin');
  const fetchSite = request.headers.get('sec-fetch-site');
  return (!fetchSite || fetchSite === 'same-origin') &&
    (origin === MATHLAB_ORIGIN || origin === request.nextUrl.origin);
}
