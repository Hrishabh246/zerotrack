import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { LayoutDashboard, CalendarRange, Table2, FolderTree, Landmark, BadgeDollarSign, Settings2, Target, TrendingUp, LogOut, X } from 'lucide-react';

const core = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/planning', label: 'Planning', icon: CalendarRange },
  { to: '/transactions', label: 'Transactions', icon: Table2 },
  { to: '/goals', label: 'Goals & Predictions', icon: Target },
];

const setup = [
  { to: '/categories', label: 'Categories', icon: FolderTree },
  { to: '/accounts', label: 'Accounts', icon: Landmark },
  { to: '/debts', label: 'Debts', icon: BadgeDollarSign },
  { to: '/investments', label: 'Investments', icon: TrendingUp },
  { to: '/settings', label: 'Settings', icon: Settings2 },
];

function Item({ to, label, icon: Icon, end, idPrefix }: { to: string; label: string; icon: any; end?: boolean; idPrefix: string }) {
  return (
    <NavLink to={to} end={end}>
      {({ isActive }) => (
        <span className={`relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-[13.5px] font-medium transition-colors ${isActive ? 'text-ink' : 'text-mut hover:bg-raise hover:text-ink'}`}>
          {isActive && (
            <motion.span
              layoutId={`${idPrefix}-nav-pill`}
              className="absolute inset-0 rounded-xl border border-line bg-raise"
              style={{ boxShadow: 'var(--shadow-card)' }}
              transition={{ type: 'spring', stiffness: 350, damping: 32 }}
            />
          )}
          {isActive && (
            <motion.span layoutId={`${idPrefix}-nav-bar`} className="absolute left-0 h-5 w-[3px] rounded-full bg-em" transition={{ type: 'spring', stiffness: 350, damping: 32 }} />
          )}
          <Icon size={18} strokeWidth={2.1} className="relative z-10 shrink-0" style={isActive ? { color: 'var(--c-em)' } : undefined} />
          <span className="relative z-10 truncate">{label}</span>
        </span>
      )}
    </NavLink>
  );
}

/**
 * Full navigation panel. Used two ways:
 *   - variant="desktop": fixed column on the left (lg screens only)
 *   - variant="mobile" : slide-in drawer on phones, closed with the X / backdrop
 */
export function Sidebar({ variant = 'desktop', onClose }: { variant?: 'desktop' | 'mobile'; onClose?: () => void }) {
  const isMobile = variant === 'mobile';
  const idPrefix = variant; // unique layout ids so desktop + drawer don't fight over the same motion ids
  return (
    <aside className={"flex min-h-0 flex-col border-line bg-surface/60 px-4 py-5 backdrop-blur " + (isMobile ? "w-[280px] max-w-[85vw] border-r" : "h-full w-[232px] shrink-0 border-r")}>
      {/* Brand */}
      <div className="mb-7 flex items-center gap-3 px-1">
        <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: 'linear-gradient(135deg, var(--c-em), var(--c-sav))' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
            <circle cx="12" cy="12" r="8.2" stroke="white" strokeWidth="2.6" strokeDasharray="38 14" strokeLinecap="round" transform="rotate(-90 12 12)" />
            <circle cx="12" cy="12" r="2.4" fill="white" />
          </svg>
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-semibold leading-none tracking-tight">ZeroTrack</div>
          <div className="mt-1 truncate text-[10.5px] font-medium uppercase tracking-[0.14em] text-mut">Zero-based</div>
        </div>
        {isMobile && (
          <button onClick={onClose} aria-label="Close menu"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-line text-mut transition-colors hover:bg-raise hover:text-ink active:scale-95">
            <X size={16} />
          </button>
        )}
      </div>

      {/* Scrollable middle: brand stays pinned on top, status card stays at the bottom,
          and when the window is short (devtools docked, laptop) the list scrolls instead of cutting off */}
      <div className="min-h-0 flex-1 overflow-y-auto pb-1 pr-0.5">
      {/* Nav — core */}
      <nav className="flex flex-col gap-1">
        {core.map((it) => (
          <Item key={it.to} {...it} end={it.to === '/'} idPrefix={idPrefix} />
        ))}
      </nav>

      {/* Nav — setup */}
      <div className="mt-6 mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-mut/60">Setup</div>
      <nav className="flex flex-col gap-1">
        {setup.map((it) => (
          <Item key={it.to} {...it} idPrefix={idPrefix} />
        ))}
      </nav>

      {/* Sign out */}
      <button
        onClick={() => { fetch('/api/auth/logout', { method: 'POST' }).then(() => { window.location.href = '/'; }); }}
        className="mb-2 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-[12.5px] font-medium text-mut transition-colors hover:bg-ro/10 hover:text-ro">
        <LogOut size={15} /> Sign out
      </button>
      </div>

      {/* Footer status */}
      <div className="mt-auto rounded-xl border border-line bg-raise/70 px-3 py-2.5">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-em opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-em" />
          </span>
          <span className="text-[11.5px] font-medium text-mut">Local · offline-ready</span>
        </div>
        <div className="mt-1 text-[10.5px] text-mut/70">v0.1.0 · data stays on this machine</div>
        <div className="mt-0.5 text-[10.5px] font-medium text-mut">Crafted by Hrishabh Divya Jha</div>
      </div>
    </aside>
  );
}
