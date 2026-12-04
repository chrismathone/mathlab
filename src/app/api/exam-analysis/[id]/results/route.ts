import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { isResponse, notFound } from '@/lib/api';
import { requireExamTeacher } from '@/lib/api/exam-auth';
import { getExamScope } from '@/lib/demo/accounts';

type Params = { params: Promise<{ id: string }> };

/** GET /api/exam-analysis/[id]/results — 분석 결과 전체 조회 */
export async function GET(_request: NextRequest, { params }: Params) {
  const user = await requireExamTeacher(_request);
  if (isResponse(user)) return user;
  const { id } = await params;

  try {
    const tenantWhere = await getExamScope(user);
    const examPaper = await prisma.examPaper.findFirst({
      where: { id, ...tenantWhere },
      select: { id: true },
    });
    if (!examPaper) return notFound('시험지를 찾을 수 없습니다');

    const analyses = await prisma.examAnalysis.findMany({
      where: { examPaperId: id },
      include: {
        extensions: true,
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json({ data: analyses });
  } catch (error) {
    console.error('[exam-analysis results GET] 분석 결과 조회 에러:', error);
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: '분석 결과를 불러오는 중 오류가 발생했습니다' } },
      { status: 500 },
    );
  }
}
