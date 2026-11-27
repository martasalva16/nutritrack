import { Link } from "@tanstack/react-router";
import { Home, Plus, History, Dumbbell } from "lucide-react";

export function BottomNav({ active }: { active: "home" | "history" | "training" }) {
  return (
    <nav className="fixed bottom-0 left-0 right-0 z-50">
      <div className="px-5 pb-5 pt-2 bg-gradient-to-t from-background via-background to-transparent">
        <div className="surface-card rounded-2xl flex items-center justify-around p-1.5 max-w-md mx-auto">
          <NavItem to="/" icon={<Home className="h-5 w-5" />} label="Hoy" active={active === "home"} />
          <NavItem to="/training" icon={<Dumbbell className="h-5 w-5" />} label="Entreno" active={active === "training"} />
          <Link
            to="/add-meal"
            search={{ date: undefined }}
            className="h-12 w-12 -mt-7 rounded-full bg-primary text-primary-foreground flex items-center justify-center glow-primary"
            aria-label="Añadir comida"
          >
            <Plus className="h-6 w-6" strokeWidth={3} />
          </Link>
          <NavItem to="/history" icon={<History className="h-5 w-5" />} label="Historial" active={active === "history"} />
        </div>
      </div>
    </nav>
  );
}

function NavItem({ to, icon, label, active }: { to: string; icon: React.ReactNode; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      className={`flex-1 flex flex-col items-center gap-0.5 py-2 rounded-xl transition ${
        active ? "text-primary" : "text-muted-foreground"
      }`}
    >
      {icon}
      <span className="text-[10px] uppercase tracking-widest font-semibold">{label}</span>
    </Link>
  );
}
