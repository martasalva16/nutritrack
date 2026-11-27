import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";



export interface AccountProfile {
  id: string;
  owner_user_id: string;
  display_name: string;
  is_primary: boolean;
  is_premium: boolean;
  email: string | null;
}

interface Ctx {
  loading: boolean;
  profiles: AccountProfile[];
  activeProfile: AccountProfile | null;
  activeProfileId: string | null;
  isOwner: boolean;
  setActiveProfileId: (id: string) => void;
  refresh: () => Promise<void>;
  addProfile: (name: string, email?: string) => Promise<AccountProfile | null>;
  removeProfile: (id: string) => Promise<void>;
  renameProfile: (id: string, name: string) => Promise<void>;
}

const Context = createContext<Ctx>({
  loading: true,
  profiles: [],
  activeProfile: null,
  activeProfileId: null,
  isOwner: true,
  setActiveProfileId: () => {},
  refresh: async () => {},
  addProfile: async () => null,
  removeProfile: async () => {},
  renameProfile: async () => {},
});

const STORAGE_KEY = (uid: string) => `nutritrack:active_profile:${uid}`;

export function ActiveProfileProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [profiles, setProfiles] = useState<AccountProfile[]>([]);
  const [activeProfileId, setActiveProfileIdState] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) {
      setProfiles([]);
      setActiveProfileIdState(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    const { data, error } = await supabase
      .from("account_profiles")
      .select("id, owner_user_id, display_name, is_primary, is_premium, email")
      .eq("owner_user_id", user.id)
      .order("is_primary", { ascending: false })
      .order("created_at", { ascending: true });
    if (error) {
      console.error(error);
      setLoading(false);
      return;
    }
    const list = (data ?? []) as AccountProfile[];
    setProfiles(list);

    // Resolver perfil activo
    const stored = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY(user.id)) : null;
    const found = list.find((p) => p.id === stored);
    const fallback = list.find((p) => p.is_primary) ?? list[0] ?? null;
    setActiveProfileIdState(found?.id ?? fallback?.id ?? null);
    setLoading(false);
  }, [user]);

  useEffect(() => { load(); }, [load]);

  const setActiveProfileId = useCallback((id: string) => {
    if (!user) return;
    localStorage.setItem(STORAGE_KEY(user.id), id);
    setActiveProfileIdState(id);
  }, [user]);

  const addProfile = useCallback(async (name: string, email?: string): Promise<AccountProfile | null> => {
    if (!user) return null;
    const cleanEmail = email?.trim().toLowerCase() || undefined;
    const { data: newId, error: rpcError } = await supabase.rpc("create_secondary_profile", {
      p_display_name: name.trim() || "Nuevo perfil",
      p_email: cleanEmail,
    });
    if (rpcError) throw rpcError;
    const { data, error } = await supabase
      .from("account_profiles")
      .select("id, owner_user_id, display_name, is_primary, is_premium, email")
      .eq("id", newId as string)
      .single();
    if (error) throw error;
    await load();
    return data as AccountProfile;
  }, [user, load]);

  const removeProfile = useCallback(async (id: string) => {
    if (!user) return;
    const target = profiles.find((p) => p.id === id);
    if (!target || target.is_primary) return;
    // Borrar datos asociados (en cascada manual, ya que no hay FK)
    await supabase.from("meals").delete().eq("profile_id", id);
    await supabase.from("daily_logs").delete().eq("profile_id", id);
    await supabase.from("daily_activity").delete().eq("profile_id", id);
    await supabase.from("user_trials").delete().eq("profile_id", id);
    await supabase.from("profiles").delete().eq("profile_id", id);
    await supabase.from("account_profiles").delete().eq("id", id);
    if (activeProfileId === id) {
      const primary = profiles.find((p) => p.is_primary);
      if (primary) setActiveProfileId(primary.id);
    }
    await load();
  }, [user, profiles, activeProfileId, setActiveProfileId, load]);

  const renameProfile = useCallback(async (id: string, name: string) => {
    await supabase.from("account_profiles").update({ display_name: name }).eq("id", id);
    await supabase.from("profiles").update({ display_name: name }).eq("profile_id", id);
    await load();
  }, [load]);

  const activeProfile = profiles.find((p) => p.id === activeProfileId) ?? null;

  return (
    <Context.Provider
      value={{
        loading,
        profiles,
        activeProfile,
        activeProfileId,
        isOwner: true,
        setActiveProfileId,
        refresh: load,
        addProfile,
        removeProfile,
        renameProfile,
      }}
    >
      {children}
    </Context.Provider>
  );
}

export const useActiveProfile = () => useContext(Context);
