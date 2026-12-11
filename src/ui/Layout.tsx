import { Suspense, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { PageHead } from './components/Misc';
import { IconTile } from './components/CatIcon';
import { IconUsers, IconChart, IconHome, IconList, IconLoan, IconMore, IconPlus, IconSettings, IconTarget, IconTag, IconWallet } from './icons';

const SIDE = [
  { to: '/', label: 'Dashboard', icon: <IconHome />, end: true },
  { to: '/transactions', label: 'Transactions', icon: <IconList /> },
  { to: '/accounts', label: 'Accounts', icon: <IconWallet /> },
  { to: '/emi', label: 'EMI & Loans', icon: <IconLoan /> },
  { to: '/lent', label: 'Money lent', icon: <IconUsers /> },
  { to: '/budgets', label: 'Budgets', icon: <IconTarget /> },
  { to: '/reports', label: 'Reports', icon: <IconChart /> },
  { to: '/manage', label: 'Categories & recurring', icon: <IconTag /> },
  { to: '/settings', label: 'Settings & backup', icon: <IconSettings /> },
];
const BOTTOM_LEFT = [
  { to: '/', label: 'Home', icon: <IconHome />, end: true },
  { to: '/transactions', label: 'Activity', icon: <IconList /> },
];
const BOTTOM_RIGHT = [
  { to: '/accounts', label: 'Accounts', icon: <IconWallet /> },
  { to: '/more', label: 'More', icon: <IconMore /> },
];

function NavItem({ n }: { n: { to: string; label: string; icon: ReactNode; end?: boolean } }) {
  return (
    <NavLink to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
      <span className="nav-pill">{n.icon}</span>
      <span>{n.label}</span>
    </NavLink>
  );
}

export function Layout() {
  const nav = useNavigate();
  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">₹</span> Paisa Pilot</div>
        <nav className="nav" aria-label="Main">
          {SIDE.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>{n.icon}{n.label}</NavLink>
          ))}
        </nav>
        <div style={{ marginTop: 'auto' }}>
          <button className="btn primary" style={{ width: '100%' }} onClick={() => nav('/quick-add')}><IconPlus /> Quick add</button>
        </div>
      </aside>
      <main className="main" id="main">
        <Suspense fallback={<div className="route-hold" aria-busy="true" />}><Outlet /></Suspense>
      </main>
      <nav className="bottom-nav" aria-label="Primary">
        {BOTTOM_LEFT.map((n) => <NavItem key={n.to} n={n} />)}
        <button type="button" className="nav-add-slot" aria-label="Quick add transaction" onClick={() => nav('/quick-add')}>
          <span className="nav-add"><IconPlus /></span>
        </button>
        {BOTTOM_RIGHT.map((n) => <NavItem key={n.to} n={n} />)}
      </nav>
    </div>
  );
}

const MORE = [
  { to: '/emi', label: 'EMI & Loans', sub: 'Schedules, payments, card dues', icon: <IconLoan />, color: '#4a6fa5' },
  { to: '/lent', label: 'Money lent', sub: 'Who owes you', icon: <IconUsers />, color: '#c2762b' },
  { to: '/budgets', label: 'Budgets', sub: 'Monthly limits and progress', icon: <IconTarget />, color: '#2f9e5b' },
  { to: '/reports', label: 'Reports', sub: 'Trends, categories, exports', icon: <IconChart />, color: '#3b6fe0' },
  { to: '/manage', label: 'Categories & recurring', sub: 'Organise and automate', icon: <IconTag />, color: '#9a4fd6' },
  { to: '/settings', label: 'Settings & backup', sub: 'Theme, lock, backup, data', icon: <IconSettings />, color: '#64748b' },
];

export function More() {
  return (
    <div className="stack">
      <PageHead title="More" />
      <div className="more-list">
        {MORE.map((n) => (
          <NavLink key={n.to} to={n.to} className="more-item">
            <IconTile icon={() => <>{n.icon}</>} color={n.color} size="sm" />
            <span className="grow"><div className="t">{n.label}</div><div className="s">{n.sub}</div></span>
            <span className="chev" aria-hidden="true">›</span>
          </NavLink>
        ))}
      </div>
    </div>
  );
}
