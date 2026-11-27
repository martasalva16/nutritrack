// No accounts: the app is single-user and lives on this device. The "user" is always the local one.
import { createContext, useContext, type ReactNode } from "react";
import { LOCAL_USER_ID, type LocalSession, type LocalUser } from "@/integrations/supabase/client";

const localUser = {
  id: LOCAL_USER_ID,
  email: "yo@este-movil",
  user_metadata: { full_name: "Yo" },
  app_metadata: {},
  aud: "authenticated",
  created_at: "2026-01-01T00:00:00.000Z",
} as LocalUser;

interface AuthCtx {
  user: LocalUser | null;
  session: LocalSession | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const value: AuthCtx = { user: localUser, session: null, loading: false, signOut: async () => {} };
const Ctx = createContext<AuthCtx>(value);

export function AuthProvider({ children }: { children: ReactNode }) {
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
