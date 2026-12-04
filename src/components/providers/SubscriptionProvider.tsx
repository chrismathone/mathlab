'use client';

/**
 * 테넌트 구독 상태(plan/usage/features)를 클라이언트 트리에 제공.
 * useAuth().user엔 tenantId/plan이 없으므로 GET /api/billing을 1회 fetch.
 * 비-2xx/네트워크오류/미설정 → FREE_FALLBACK (절대 throw 안 함) → 게이트는 항상 안전.
 */
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PlanId } from '@/lib/billing/plans';

export type SubStatus = 'inactive' | 'active' | 'cancelled' | 'expired' | 'past_due';
export interface SubUsage { used: number; limit: number | null; resetAt: string | null; poolBalance: number } // used=무료한도 사용, poolBalance=이용권 잔여, limit null = 무제한
export interface SubFeatures { commentary: boolean; nearby: boolean }
/** 데모 계정 체험 상태 — 잔여 분석 횟수 + 계정별 권한(분석/총평/블로그). 비-데모면 null. */
export interface DemoInfo {
  isDemo: boolean;
  limit: number;
  used: number;
  remaining: number;
  perms: { analyze: boolean; commentary: boolean; blog: boolean };
}
export interface SubscriptionState {
  plan: PlanId;
  status: SubStatus;
  usage: SubUsage;
  features: SubFeatures;
  demo: DemoInfo | null;
  /** 결제 허브가 관리하는 정기결제 구독 — true 일 때만 해지 UI를 노출한다. 비-OWNER 에겐 항상 false. */
  billingManaged: boolean;
  /** 현재 결제 주기 종료일(ISO). 해지 후 언제까지 쓸 수 있는지 표시용. 비-OWNER 에겐 null. */
  currentPeriodEnd: string | null;
  loading: boolean;
  refetch: () => Promise<void>;
}

const FREE_FALLBACK = {
  plan: 'free' as PlanId,
  status: 'inactive' as SubStatus,
  usage: { used: 0, limit: 3 as number | null, resetAt: null as string | null, poolBalance: 0 },
  features: { commentary: false, nearby: false },
  demo: null as DemoInfo | null,
  billingManaged: false,
  currentPeriodEnd: null as string | null,
};

const Ctx = createContext<SubscriptionState | null>(null);

export function SubscriptionProvider({ children, examOnly = false }: { children: React.ReactNode; examOnly?: boolean }) {
  const [data, setData] = useState(FREE_FALLBACK);
  const [loading, setLoading] = useState(true);

  const refetch = useCallback(async () => {
    try {
      const res = await fetch(examOnly ? '/api/exam-analysis/features' : '/api/billing', { cache: 'no-store' });
      if (!res.ok) {
        // ⚠️ free 폴백은 Pro 지점이어도 총평·주변비교를 잠근다. 조용히 떨어지면 원인 추적이 어려워
        // (실제로 강사 403 → 오잠금 사례가 있었음) 콘솔에 남긴다.
        console.warn(`[구독] 상태 조회 실패(${res.status}) — 무료 플랜으로 폴백합니다.`);
        setData(FREE_FALLBACK);
        return;
      }
      const j = (await res.json())?.data ?? {};
      setData({
        plan: j.plan ?? 'free',
        status: j.status ?? 'inactive',
        usage: j.usage ?? FREE_FALLBACK.usage,
        features: j.features ?? FREE_FALLBACK.features,
        demo: j.demo ?? null,
        billingManaged: !!j.billingManaged,
        currentPeriodEnd: j.currentPeriodEnd ?? null,
      });
    } catch {
      setData(FREE_FALLBACK);
    } finally {
      setLoading(false);
    }
  }, [examOnly]);

  useEffect(() => { refetch(); }, [refetch]);

  return <Ctx.Provider value={{ ...data, loading, refetch }}>{children}</Ctx.Provider>;
}

export function useSubscription(): SubscriptionState {
  const v = useContext(Ctx);
  if (!v) return { ...FREE_FALLBACK, loading: false, refetch: async () => {} };
  return v;
}

/**
 * 데모 전용 정적 프로바이더 — fetch 없이 Pro 기능 해금 상태를 고정 제공.
 * 공개 /demo 페이지에서 AnalysisDetail 등 실제 컴포넌트의 플랜 게이트(commentary 등)를
 * 열어 전 과정을 체험하게 한다. 서버 가드와 무관한 클라이언트 표시 전용 (실제 권한 아님).
 */
export function DemoSubscriptionProvider({ children }: { children: React.ReactNode }) {
  const value: SubscriptionState = {
    plan: 'pro',
    status: 'active',
    usage: { used: 0, limit: null, resetAt: null, poolBalance: 0 },
    features: { commentary: true, nearby: true },
    demo: null,
    billingManaged: false,
    currentPeriodEnd: null,
    loading: false,
    refetch: async () => {},
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// 순수 헬퍼 — 모든 게이트가 동일 기준으로 읽도록
export const quotaExceeded = (u: SubUsage) => u.limit !== null && u.used >= u.limit;
export const quotaLabel = (u: SubUsage) => (u.limit === null ? `${u.used}/무제한` : `${u.used}/${u.limit}`);
export const remaining = (u: SubUsage) => (u.limit === null ? Infinity : Math.max(0, u.limit - u.used));
