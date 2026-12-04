import type { NextRequest } from 'next/server';
import { isResponse } from '@/lib/api';
import { requireExamTeacher } from '@/lib/api/exam-auth';
import { searchExamSchools } from '@/lib/exam-analysis/school-search';

export async function GET(req: NextRequest) {
  const user = await requireExamTeacher(req);
  if (isResponse(user)) return user;
  return searchExamSchools(req);
}
