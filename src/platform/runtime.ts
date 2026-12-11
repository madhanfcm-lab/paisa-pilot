import { Capacitor } from '@capacitor/core';

/** True inside the Android (Capacitor) app; false in a normal browser. */
export const isNative = (): boolean => Capacitor.isNativePlatform();
export const platformLabel = (): string => (isNative() ? 'Android app' : 'Browser');
