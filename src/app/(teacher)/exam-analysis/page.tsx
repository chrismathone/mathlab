import { redirect } from 'next/navigation';
import { getExamPageUser } from '@/lib/api/exam-auth';
import ExamAnalysisClient from './ExamAnalysisClient';

export default async function ExamAnalysisPage() {
  const user = await getExamPageUser();
  if (!user || user.role === 'STUDENT') redirect('/login');
  return <ExamAnalysisClient />;
}
