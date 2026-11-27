// No trial / no premium gating: the app is private and always fully unlocked.
// Kept as a thin context so existing screens that call useTrial() keep working.
import { createContext, useContext, type ReactNode } from "react";

export interface TrialStatus {
  loading: boolean;
  isPremium: boolean;
  trialStartedAt: Date | null;
  daysLeft: number;
  isExpired: boolean;
  photoUsed: number;
  photoLimitReached: boolean;
  canAnalyzePhoto: boolean;
  refresh: () => Promise<void>;
  incrementPhotoUsage: () => Promise<void>;
}

const unlocked: TrialStatus = {
  loading: false,
  isPremium: true,
  trialStartedAt: null,
  daysLeft: 9999,
  isExpired: false,
  photoUsed: 0,
  photoLimitReached: false,
  canAnalyzePhoto: true,
  refresh: async () => {},
  incrementPhotoUsage: async () => {},
};

const Ctx = createContext<TrialStatus>(unlocked);

export function TrialProvider({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={unlocked}>{children}</Ctx.Provider>;
}

export const useTrial = () => useContext(Ctx);
