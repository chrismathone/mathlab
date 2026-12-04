import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { requireOwner, isResponse, getTenantFilter, badRequest } from '@/lib/api';
import { requireExamTeacher } from '@/lib/api/exam-auth';
import { getExamScope } from '@/lib/demo/accounts';

const VALID_FEEDBACK_TYPES = ['wrong_topic', 'wrong_difficulty', 'wrong_recognition', 'other'];

/** GET /api/exam-analysis/feedback — 피드백 목록 (OWNER+) */
export async function GET(request: NextRequest) {
  const user = await requireOwner();
  if (isResponse(user)) return user;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const feedbackType = searchParams.get('feedbackType');
  const examPaperId = searchParams.get('examPaperId');
  const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
  const limit = Math.min(50, Math.max(1, parseInt(searchParams.get('limit') || '20')));

  const tenantWhere = getTenantFilter(user);

  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const where: Record<string, any> = {
      ...tenantWhere,
      ...(status && { status }),
      ...(feedbackType && { feedbackType }),
      ...(examPaperId && { examPaperId }),
    };

    const [items, total] = await Promise.all([
      prisma.examFeedback.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.examFeedback.count({ where }),
    ]);

    return NextResponse.json({
      data: items,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    console.error('[exam-analysis feedback GET] 피드백 목록 조회 에러:', error);
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: '피드백 목록을 불러오는 중 오류가 발생했습니다' } },
      { status: 500 },
    );
  }
}

/** POST /api/exam-analysis/feedback — 피드백 생성 (TEACHER+) */
export async function POST(request: NextRequest) {
  const user = await requireExamTeacher(request);
  if (isResponse(user)) return user;

  const body = await request.json();
  const { examPaperId, analysisId, questionNumber, feedbackType, correction, comment } = body;

  if (!examPaperId) {
    return badRequest('시험지 ID는 필수입니다');
  }
  if (!feedbackType || !VALID_FEEDBACK_TYPES.includes(feedbackType)) {
    return badRequest(`피드백 유형은 ${VALID_FEEDBACK_TYPES.join(', ')} 중 하나여야 합니다`);
  }

  try {
    // 테넌트 격리: 접근 가능한 시험지에만 피드백 생성 (GET과 동일 필터)
    const paper = await prisma.examPaper.findFirst({
      where: { id: examPaperId, ...(await getExamScope(user)) },
      select: { id: true, tenantId: true },
    });
    if (!paper) {
      return badRequest('시험지를 찾을 수 없습니다');
    }
    if (user.authScope === 'exam-analysis' && analysisId) {
      const analysis = typeof analysisId === 'string' && await prisma.examAnalysis.findFirst({
        where: { id: analysisId, examPaperId: paper.id },
        select: { id: true },
      });
      if (!analysis) return badRequest('시험지의 분석 결과를 찾을 수 없습니다');
    }

    const feedback = await prisma.examFeedback.create({
      data: {
        tenantId: paper.tenantId,
        examPaperId,
        analysisId: analysisId || null,
        questionNumber: questionNumber ? parseInt(String(questionNumber)) : null,
        feedbackType,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        correction: correction ? (JSON.parse(JSON.stringify(correction)) as any) : null,
        comment: comment || null,
        teacherId: user.id,
        status: 'pending',
      },
    });

    return NextResponse.json({ data: feedback }, { status: 201 });
  } catch (error) {
    console.error('[exam-analysis feedback POST] 피드백 생성 에러:', error);
    return NextResponse.json(
      { error: { code: 'INTERNAL_ERROR', message: '피드백 등록 중 오류가 발생했습니다' } },
      { status: 500 },
    );
  }
}
