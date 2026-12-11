import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.localfinance.manager',
  appName: 'Paisa Pilot',
  webDir: 'dist',
  android: { allowMixedContent: false },
  plugins: {
    LocalNotifications: { smallIcon: 'ic_stat_notify', iconColor: '#0f766e' },
  },
};

export default config;
