import type { NextRequest } from 'next/server';
import type { NextResponse } from 'next/server';
import { cache } from 'react';
import { getCurrentUser } from '@/lib/auth';
import { getEywaExamUser, isEywaSameOrigin, type EywaExamUser } from '@/lib/sso/eywa-session';
import { requireTeacher, type AuthUser } from './auth';
import { forbidden } from './errors';

type DirectExamUser = AuthUser & { authScope?: never };

/** 기출분석 화면에서만 전용 세션을 해석한다. */
export const getExamPageUser = cache(async (): Promise<EywaExamUser | DirectExamUser | null> => {
  return (await getEywaExamUser()) ?? (await getCurrentUser());
});

/** 실제 분석 기능에 연결된 핸들러만 명시적으로 전용 세션을 받는다. */
export async function requireExamTeacher(request: NextRequest): Promise<EywaExamUser | DirectExamUser | NextResponse> {
  const user = await getEywaExamUser();
  if (!user) return requireTeacher();
  if (request.method !== 'GET' && request.method !== 'HEAD' && !isEywaSameOrigin(request)) {
    return forbidden();
  }
  return user;
}
