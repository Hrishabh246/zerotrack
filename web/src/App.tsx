import { Component, useEffect, useState, type ReactNode } from 'react';
import LoginGate from './components/LoginGate';
import { BrowserRouter, Routes, Route, useLocation } from 'react-router-dom';
import {} from 'framer-motion';
void 0;
import { Menu } from 'lucide-react';
import { PeriodProvider } from './hooks/period';
import { Sidebar } from './components/Sidebar';

/** Safety net: a crash inside ONE page must never black out the whole app. */
class RouteErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch() { /* logged to console */ }
  render() {
    if (this.state.error) {
      return (
        <div className="card m-6 flex flex-col items-start gap-3 p-6">
          <h3 className="text-[14px] font-semibold" style={{ color: 'var(--c-ro)' }}>Something went wrong on this page</h3>
          <p className="text-[13px] text-mut">The rest of the app is still working. The error was logged to the browser console.</p>
          <code className="max-w-full break-all rounded-lg bg-raise px-3 py-2 text-[11.5px] text-ro">{String(this.state.error)}</code>
          <button
            onClick={() => { this.setState({ error: null }); window.location.href = '/'; }}
            className="rounded-xl bg-em/15 px-4 py-2 text-[13px] font-semibold text-em transition-all hover:bg-em/25 active:scale-95">
            Back to a working page
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
import { Topbar } from './components/Topbar';
import Dashboard from './pages/Dashboard';
import TransactionsPage from './pages/Transactions';
import PlanningPage from './pages/Planning';
import CategoriesPage from './pages/Categories';
import AccountsPage from './pages/Accounts';
import DebtsPage from './pages/Debts';
import InvestmentsPage from './pages/Investments';
import SettingsPage from './pages/Settings';
import GoalsPage from './pages/Goals';
import ComingSoon from './pages/ComingSoon';

function Shell() {
  const { pathname } = useLocation();
  const [navOpen, setNavOpen] = useState(false);

  // close the mobile drawer whenever the page changes
  useEffect(() => { setNavOpen(false); }, [pathname]);

  return (
      <div className="flex h-full min-h-0">
        {/* Desktop: fixed sidebar. Phones/tablets: hidden — use the floating menu button instead. */}
        <div className="hidden lg:block"><Sidebar variant="desktop" /></div>

        {/* Mobile drawer. Plain conditional render + CSS animations (NO framer exit animation):
            a framer exit that gets interrupted leaves an invisible full-screen overlay behind,
            which swallowed every click/tap/scroll on the page until a hard refresh.
            Removing the element instantly from the DOM makes that impossible. */}
        {navOpen && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div onClick={() => setNavOpen(false)}
              className="zt-backdrop absolute inset-0 bg-black/60 backdrop-blur-[2px]" />
            <div className="zt-drawer absolute inset-y-0 left-0" style={{ boxShadow: 'var(--shadow-card)' }}>
              <Sidebar variant="mobile" onClose={() => setNavOpen(false)} />
            </div>
          </div>
        )}

        {/* Floating menu button — phones/tablets only */}
        <button onClick={() => setNavOpen(true)} aria-label="Open menu"
          className="fixed bottom-5 left-4 z-30 grid h-13 w-13 place-items-center rounded-2xl border border-line text-ink transition-all active:scale-90 lg:hidden"
          style={{ background: 'linear-gradient(135deg, var(--c-em), var(--c-sav))', width: 52, height: 52, color: '#fff', boxShadow: 'var(--shadow-card)' }}>
          <Menu size={22} strokeWidth={2.4} />
        </button>

        <main className="relative flex min-w-0 flex-1 flex-col">
          <Topbar />
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-24 pt-2 sm:px-5 lg:px-8 lg:pb-10">
            <RouteErrorBoundary key={pathname}>
              <Routes>
                <Route path="/" element={<Dashboard />} />
                <Route path="/planning" element={<PlanningPage />} />
                <Route path="/transactions" element={<TransactionsPage />} />
                <Route path="/categories" element={<CategoriesPage />} />
                <Route path="/accounts" element={<AccountsPage />} />
                <Route path="/debts" element={<DebtsPage />} />
                <Route path="/investments" element={<InvestmentsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/goals" element={<GoalsPage />} />
              </Routes>
            </RouteErrorBoundary>
          </div>
        </main>
      </div>
  );
}

function Authed() {
  const [state, setState] = useState<'checking' | 'in' | 'out'>('checking');
  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => setState(r.ok ? 'in' : 'out'))
      .catch(() => setState('out'));
  }, []);
  if (state === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center" style={{ background: 'var(--bg)' }}>
        <div className="h-8 w-8 animate-spin rounded-full border-[3px] border-em/70 border-t-transparent" />
      </div>
    );
  }
  if (state === 'out') return <LoginGate />;
  return (
    <PeriodProvider>
      <Shell />
    </PeriodProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Authed />
    </BrowserRouter>
  );
}
