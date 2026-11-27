import { useState } from "react";
import { Check, ChevronDown, Plus, Settings, Crown, UserCog } from "lucide-react";
import { useActiveProfile } from "@/lib/active-profile";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "@tanstack/react-router";

export function ProfileSwitcher() {
  const { profiles, activeProfile, setActiveProfileId, loading } = useActiveProfile();
  const [open, setOpen] = useState(false);

  if (loading || !activeProfile) return null;

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          className="flex items-center gap-2 h-9 pl-2 pr-3 rounded-full surface-card hover:bg-accent/50 transition"
          aria-label="Cambiar perfil"
        >
          <div className="h-7 w-7 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-xs font-bold text-primary">
            {activeProfile.display_name.charAt(0).toUpperCase()}
          </div>
          <span className="text-sm font-semibold max-w-[110px] truncate">
            {activeProfile.display_name}
          </span>
          {activeProfile.is_premium && <Crown className="h-3.5 w-3.5 text-primary" />}
          <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 rounded-2xl">
        <div className="px-2 py-1.5 text-[10px] uppercase tracking-widest text-muted-foreground">
          Perfiles de la cuenta
        </div>
        {profiles.map((p) => {
          const active = p.id === activeProfile.id;
          return (
            <DropdownMenuItem
              key={p.id}
              onClick={() => setActiveProfileId(p.id)}
              className="cursor-pointer rounded-xl py-2.5"
            >
              <div className="h-7 w-7 rounded-full bg-primary/15 border border-primary/30 flex items-center justify-center text-xs font-bold text-primary mr-2">
                {p.display_name.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-medium truncate">{p.display_name}</span>
                  {p.is_premium && <Crown className="h-3 w-3 text-primary shrink-0" />}
                </div>
                {p.is_primary && (
                  <p className="text-[10px] text-muted-foreground">Principal</p>
                )}
              </div>
              {active && <Check className="h-4 w-4 text-primary" />}
            </DropdownMenuItem>
          );
        })}
        <DropdownMenuSeparator />
        <Link to="/account">
          <DropdownMenuItem className="cursor-pointer rounded-xl">
            <UserCog className="h-4 w-4 mr-2" />
            Mis datos y objetivo
          </DropdownMenuItem>
        </Link>
        <Link to="/profiles">
          <DropdownMenuItem className="cursor-pointer rounded-xl">
            <Settings className="h-4 w-4 mr-2" />
            Gestionar perfiles
          </DropdownMenuItem>
        </Link>
        <Link to="/profiles">
          <DropdownMenuItem className="cursor-pointer rounded-xl text-primary">
            <Plus className="h-4 w-4 mr-2" />
            Añadir perfil
          </DropdownMenuItem>
        </Link>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
