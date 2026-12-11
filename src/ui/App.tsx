import { lazy, useCallback, useEffect, useRef, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { App as CapApp } from '@capacitor/app';
import { AppProvider, useApp } from './AppContext';
import { Layout, More } from './Layout';
import { LockScreen } from './LockScreen';
import { Dashboard } from './screens/Dashboard';
import { QuickAdd } from './screens/QuickAdd';
import { Transactions } from './screens/Transactions';
import { listenForNotificationTaps, setQuickAddNotification, syncEmiReminders } from '../platform/notifications';
import { isNative } from '../platform/runtime';
import type { Database } from '../storage/types';

const LOCK_AFTER_MS = 60_000;

// Home, Activity and Quick add load with the app; every other screen loads the first time it is opened.
const AccountDetail = lazy(() => import('./screens/AccountDetail').then((m) => ({ default: m.AccountDetail })));
const Accounts = lazy(() => import('./screens/Accounts').then((m) => ({ default: m.Accounts })));
const Budgets = lazy(() => import('./screens/Budgets').then((m) => ({ default: m.Budgets })));
const EmiList = lazy(() => import('./screens/Emi').then((m) => ({ default: m.EmiList })));
const LoanDetail = lazy(() => import('./screens/Emi').then((m) => ({ default: m.LoanDetail })));
const Lent = lazy(() => import('./screens/Lent').then((m) => ({ default: m.Lent })));
const Manage = lazy(() => import('./screens/Manage').then((m) => ({ default: m.Manage })));
const Reports = lazy(() => import('./screens/Reports').then((m) => ({ default: m.Reports })));
const Settings = lazy(() => import('./screens/Settings').then((m) => ({ default: m.Settings })));

function Shell() {
  const { ds } = useApp();
  const nav = useNavigate();
  const lockCfg = ds.preferences.lock;
  const [locked, setLocked] = useState(Boolean(lockCfg?.enabled));
  const pendingRoute = useRef<string | null>(null);
  const hiddenAt = useRef<number | null>(null);
  const lockedRef = useRef(locked);
  lockedRef.current = locked;

  // theme
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const t = ds.preferences.theme;
      const dark = t === 'dark' || (t === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
      root.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    mq?.addEventListener('change', apply);
    return () => mq?.removeEventListener('change', apply);
  }, [ds.preferences.theme]);

  // notification taps: remember the route while locked, navigate once unlocked
  const go = useCallback((route: string) => { if (lockedRef.current) pendingRoute.current = route; else nav(route); }, [nav]);
  useEffect(() => {
    let off: (() => void) | undefined;
    let cancelled = false;
    void listenForNotificationTaps(go).then((o) => { if (cancelled) o(); else off = o; });
    return () => { cancelled = true; off?.(); };
  }, [go]);

  // auto-lock after being in the background for a minute
  useEffect(() => {
    if (!lockCfg?.enabled) { setLocked(false); return; }
    const onHide = () => { hiddenAt.current = Date.now(); };
    const onShow = () => { if (hiddenAt.current && Date.now() - hiddenAt.current > LOCK_AFTER_MS) setLocked(true); hiddenAt.current = null; };
    const vis = () => (document.visibilityState === 'hidden' ? onHide() : onShow());
    document.addEventListener('visibilitychange', vis);
    const sub = isNative() ? CapApp.addListener('appStateChange', (s) => (s.isActive ? onShow() : onHide())) : null;
    return () => { document.removeEventListener('visibilitychange', vis); void sub?.then((h) => h.remove()); };
  }, [lockCfg?.enabled]);

  // (re)build reminders on start, on data/preference changes and when returning to the app (covers timezone changes)
  useEffect(() => { void syncEmiReminders(ds).catch(() => undefined); }, [ds]);
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible') void syncEmiReminders(ds).catch(() => undefined); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [ds]);
  useEffect(() => { if (ds.preferences.quickAddNotification) void setQuickAddNotification(true).catch(() => undefined); }, [ds.preferences.quickAddNotification]);

  if (locked && lockCfg?.enabled) {
    return <LockScreen lock={lockCfg} onUnlock={() => { setLocked(false); if (pendingRoute.current) { nav(pendingRoute.current); pendingRoute.current = null; } }} />;
  }
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="transactions" element={<Transactions />} />
        <Route path="quick-add" element={<QuickAdd />} />
        <Route path="accounts" element={<Accounts />} />
        <Route path="accounts/:id" element={<AccountDetail />} />
        <Route path="emi" element={<EmiList />} />
        <Route path="emi/:id" element={<LoanDetail />} />
        <Route path="lent" element={<Lent />} />
        <Route path="budgets" element={<Budgets />} />
        <Route path="reports" element={<Reports />} />
        <Route path="manage" element={<Manage />} />
        <Route path="settings" element={<Settings />} />
        <Route path="more" element={<More />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App({ db }: { db: Database }) {
  return (
    <HashRouter>
      <AppProvider db={db}>
        <Shell />
      </AppProvider>
    </HashRouter>
  );
}
