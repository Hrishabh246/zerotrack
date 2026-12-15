import { motion } from 'framer-motion';
import type { ReactNode } from 'react';
import { useCountUp } from '../lib/useCountUp';

export function KpiCard({
  label,
  value,
  format,
  sub,
  accent = 'var(--c-em)',
  icon,
  delay = 0,
}: {
  label: string;
  value: number;
  format?: (v: number) => string;
  sub?: ReactNode;
  accent?: string;
  icon?: ReactNode;
  delay?: number;
}) {
  const v = useCountUp(value);
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 210, damping: 26, delay }}
      whileHover={{ y: -3 }}
      className="card relative overflow-hidden p-5"
    >
      <div
        className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full opacity-[0.09]"
        style={{ background: accent }}
      />
      <div className="flex items-center justify-between">
        <span className="text-[12.5px] font-medium tracking-wide text-mut">{label}</span>
        {icon && (
          <span className="grid h-8 w-8 place-items-center rounded-lg" style={{ background: `color-mix(in srgb, ${accent} 14%, transparent)`, color: accent }}>
            {icon}
          </span>
        )}
      </div>
      <div className="num mt-2 text-[26px] font-semibold leading-tight">{format ? format(v) : Math.round(v).toLocaleString()}</div>
      {sub && <div className="mt-1.5 text-[12px] text-mut">{sub}</div>}
    </motion.div>
  );
}
