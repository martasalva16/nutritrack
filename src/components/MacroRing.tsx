import { motion } from "framer-motion";

interface Props {
  consumed: number;
  target: number;
  size?: number;
}

export function MacroRing({ consumed, target, size = 200 }: Props) {
  const pct = target > 0 ? Math.min(1, consumed / target) : 0;
  const stroke = 14;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = c * pct;
  const remaining = Math.max(0, Math.round(target - consumed));

  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <defs>
          <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="oklch(0.66 0.27 303)" />
            <stop offset="100%" stopColor="oklch(0.72 0.25 335)" />
          </linearGradient>
        </defs>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="oklch(0.28 0.02 250)"
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="url(#ringGrad)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c - dash }}
          transition={{ duration: 1, ease: "easeOut" }}
          style={{ filter: "drop-shadow(0 0 12px oklch(0.66 0.27 303 / 0.6))" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <p className="text-[10px] uppercase tracking-widest text-muted-foreground">consumidas</p>
        <p className="font-numeric font-bold text-5xl mt-0.5">{Math.round(consumed)}</p>
        <p className="text-xs text-muted-foreground mt-0.5 font-numeric">de {target} kcal</p>
      </div>
    </div>
  );
}
