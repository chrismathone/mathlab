import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/lib/auth';
import { SubscriptionProvider } from '@/components/providers/SubscriptionProvider';

export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user || user.role === 'STUDENT') redirect('/login');
  return <SubscriptionProvider>{children}</SubscriptionProvider>;
}
