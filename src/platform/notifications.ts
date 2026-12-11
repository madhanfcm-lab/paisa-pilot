import { registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { Dataset } from '../domain/types';
import { planEmiReminders } from '../domain/reminders';
import type { Reminder } from '../domain/reminders';
import { todayLocal } from '../domain/dates';
import { isNative } from './runtime';

export const CHANNEL_EMI = 'emi-reminders';
export const CHANNEL_QUICK = 'quick-add';
export const QUICK_ADD_ID = 1;
export const QUICK_ADD_ROUTE = '/quick-add';

export type PermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported';

export async function getPermission(): Promise<PermissionState> {
  if (isNative()) {
    const r = await LocalNotifications.checkPermissions();
    return r.display === 'granted' ? 'granted' : r.display === 'denied' ? 'denied' : 'prompt';
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.permission === 'default' ? 'prompt' : (Notification.permission as PermissionState);
}

/** Must be called from a user gesture in browsers. On Android 13+ this shows the POST_NOTIFICATIONS prompt. */
export async function requestPermission(): Promise<PermissionState> {
  if (isNative()) {
    const r = await LocalNotifications.requestPermissions();
    return r.display === 'granted' ? 'granted' : 'denied';
  }
  if (typeof Notification === 'undefined') return 'unsupported';
  return (await Notification.requestPermission()) as PermissionState;
}

async function ensureChannels(): Promise<void> {
  await LocalNotifications.createChannel({ id: CHANNEL_EMI, name: 'EMI reminders', description: 'Reminders before EMI installments are due', importance: 4, visibility: 0 });
  await LocalNotifications.createChannel({ id: CHANNEL_QUICK, name: 'Quick add', description: 'Persistent shortcut for adding an expense', importance: 2, visibility: 0, vibration: false });
}

/* ---------------- EMI reminders ---------------- */

let webTimers: number[] = [];

function clearWebTimers() {
  for (const t of webTimers) clearTimeout(t);
  webTimers = [];
}

/**
 * Make the OS (or, in a browser, this tab) match the current plan. Idempotent: replaces everything previously
 * scheduled by this function, so edits to due dates, payments, reminder time or timezone are all handled by
 * simply calling it again. Call on start, on resume and after any data change.
 */
export async function syncEmiReminders(ds: Dataset, now: Date = new Date()): Promise<{ scheduled: number }> {
  const plan: Reminder[] = ds.preferences.emiReminders ? planEmiReminders(ds, now, todayLocal(now)) : [];
  if (isNative()) {
    if ((await getPermission()) !== 'granted') return { scheduled: 0 };
    await ensureChannels();
    const pending = await LocalNotifications.getPending();
    const ours = pending.notifications.filter((n) => n.id >= 1000);
    if (ours.length) await LocalNotifications.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
    if (plan.length) {
      await LocalNotifications.schedule({
        notifications: plan.map((r) => ({
          id: r.id,
          title: r.title,
          body: r.body,
          channelId: CHANNEL_EMI,
          schedule: { at: r.at, allowWhileIdle: true },
          isExactNotification: false, // inexact alarms: no extra permission or settings prompt; may drift a few minutes in Doze
          extra: { route: r.loanId === 'cards' ? '/emi' : `/emi/${r.loanId}` },
        })),
      });
    }
    return { scheduled: plan.length };
  }
  clearWebTimers();
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return { scheduled: 0 };
  // Timers only run while this tab is open and are capped well below the 32-bit setTimeout limit.
  const MAX_DELAY = 2 ** 31 - 1;
  for (const r of plan) {
    const delay = r.at.getTime() - now.getTime();
    if (delay > MAX_DELAY) continue;
    webTimers.push(
      window.setTimeout(() => {
        const n = new Notification(r.title, { body: r.body, tag: `emi-${r.id}` });
        n.onclick = () => {
          window.focus();
          window.location.hash = r.loanId === 'cards' ? '#/emi' : `#/emi/${r.loanId}`;
        };
      }, Math.max(0, delay)),
    );
  }
  return { scheduled: webTimers.length };
}

/* ---------------- Quick-add notification ---------------- */

interface QuickAddPlugin {
  setEnabled(options: { enabled: boolean }): Promise<void>;
}
const QuickAdd = registerPlugin<QuickAddPlugin>('QuickAdd');

/**
 * Android: a persistent notification owned by a small native module (no foreground service, no polling).
 * It stays until the user turns it off here: if it is swiped away it is posted again immediately, and it is restored
 * after a reboot or app update. Browser: no persistent notification exists, so this does nothing.
 */
export async function setQuickAddNotification(enabled: boolean): Promise<void> {
  if (!isNative()) return;
  // remove the repeating alarm that older builds used for this notification
  await LocalNotifications.cancel({ notifications: [{ id: QUICK_ADD_ID }] }).catch(() => undefined);
  await QuickAdd.setEnabled({ enabled });
}

const DEEP_LINK = /^paisapilot:\/\/quick-add\/?$/;

/** Route notification taps to a screen, including when the app was started by the tap. Only known routes are accepted. */
export async function listenForNotificationTaps(go: (route: string) => void): Promise<() => void> {
  if (!isNative()) return () => undefined;
  const handle = await LocalNotifications.addListener('localNotificationActionPerformed', (ev) => {
    const route = (ev.notification.extra as { route?: unknown } | undefined)?.route;
    if (typeof route === 'string' && route.startsWith('/')) go(route);
  });
  const link = await CapApp.addListener('appUrlOpen', (ev) => {
    if (DEEP_LINK.test(ev.url)) go(QUICK_ADD_ROUTE);
  });
  const launch = await CapApp.getLaunchUrl();
  if (launch?.url && DEEP_LINK.test(launch.url)) go(QUICK_ADD_ROUTE);
  return () => {
    void handle.remove();
    void link.remove();
  };
}
