import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

interface Props {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
}

/**
 * Sección plegable ligera. El contenido se mantiene montado (solo se oculta)
 * para no perder estado ni cálculos internos de las tarjetas.
 */
export function CollapsibleSection({ title, subtitle, icon, summary, defaultOpen = false, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="surface-card rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-3 p-4 text-left hover:bg-accent/20 transition-colors"
      >
        {icon ? (
          <span className="h-9 w-9 rounded-xl bg-primary/10 border border-primary/25 flex items-center justify-center text-primary shrink-0">
            {icon}
          </span>
        ) : null}
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold truncate">{title}</span>
          {subtitle ? <span className="block text-xs text-muted-foreground truncate">{subtitle}</span> : null}
        </span>
        {summary ? <span className="text-xs font-numeric text-muted-foreground shrink-0">{summary}</span> : null}
        <ChevronDown className={`h-4 w-4 text-muted-foreground shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div className={open ? "px-3 pb-3" : "hidden"}>{children}</div>
    </div>
  );
}
