'use client';

import { createContext } from 'react';

type EywaExamIdentity = {
  id: string;
  name: string;
  username: string;
  grade: number | null;
  tenantName: string;
  role: 'OWNER';
};

export const EywaExamContext = createContext<EywaExamIdentity | null>(null);

export function EywaExamProvider({ user, children }: { user: EywaExamIdentity; children: React.ReactNode }) {
  return <EywaExamContext.Provider value={user}>{children}</EywaExamContext.Provider>;
}
