import { NextRequest, NextResponse } from 'next/server';
import { isResponse } from '@/lib/api';
import { requireExamTeacher } from '@/lib/api/exam-auth';
import { getTenantPlan } from '@/lib/billing/guard';
import { getPlanConfig } from '@/lib/billing/plans';

/** 기출분석 UI 표시용 기능 플래그. 결제·이용권 데이터는 반환하지 않는다. */
export async function GET(request: NextRequest) {
  const user = await requireExamTeacher(request);
  if (isResponse(user)) return user;
  const tenantId = user.viewingTenantId ?? user.tenantId;
  const { commentary, nearby } = tenantId
    ? getPlanConfig(await getTenantPlan(tenantId))
    : { commentary: true, nearby: true };
  return NextResponse.json({ data: { features: { commentary, nearby } } }, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}
