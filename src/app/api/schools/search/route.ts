import type { NextRequest } from 'next/server';
import { requireTeacher, isResponse } from '@/lib/api';
import { searchExamSchools } from '@/lib/exam-analysis/school-search';

export async function GET(req: NextRequest) {
  const user = await requireTeacher();
  if (isResponse(user)) return user;
  return searchExamSchools(req);
}
