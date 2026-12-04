import { redirect } from 'next/navigation';
import { EywaExamProvider } from '@/components/providers/EywaExamProvider';
import { SubscriptionProvider } from '@/components/providers/SubscriptionProvider';
import { getExamPageUser } from '@/lib/api/exam-auth';

export default async function ExamAnalysisLayout({ children }: { children: React.ReactNode }) {
  const user = await getExamPageUser();
  if (!user || user.role === 'STUDENT') redirect('/login');

  if (user.authScope === 'exam-analysis') {
    const { id, name, username, role, grade, tenantName } = user;
    return (
      <EywaExamProvider user={{ id, name, username, role, grade, tenantName }}>
        <SubscriptionProvider examOnly>{children}</SubscriptionProvider>
      </EywaExamProvider>
    );
  }
  return <SubscriptionProvider>{children}</SubscriptionProvider>;
}
