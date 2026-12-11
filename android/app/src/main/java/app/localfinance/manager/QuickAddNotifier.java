package app.localfinance.manager;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

/**
 * The always-visible "add expense" notification.
 *
 * It is an ordinary ongoing notification (no foreground service, no polling). Android 14+ lets users swipe such
 * notifications away, so it carries a delete intent: when dismissed, {@link QuickAddReceiver} posts it again straight
 * away. The same receiver restores it after a reboot or app update. It only stays gone once the user turns it off in
 * the app's settings (or blocks the channel in system settings).
 */
public final class QuickAddNotifier {
    static final String CHANNEL_ID = "quick-add";
    static final int NOTIFICATION_ID = 1;
    static final String ACTION_DISMISSED = "app.localfinance.manager.QUICK_ADD_DISMISSED";
    private static final String PREFS = "quick_add";
    private static final String KEY_ENABLED = "enabled";

    private QuickAddNotifier() {}

    public static boolean isEnabled(Context ctx) {
        return prefs(ctx).getBoolean(KEY_ENABLED, false);
    }

    public static void setEnabled(Context ctx, boolean enabled) {
        prefs(ctx).edit().putBoolean(KEY_ENABLED, enabled).apply();
        if (enabled) post(ctx);
        else NotificationManagerCompat.from(ctx).cancel(NOTIFICATION_ID);
    }

    /** Posts (or refreshes) the notification if the feature is on and notifications are permitted. */
    public static void post(Context ctx) {
        if (!isEnabled(ctx)) return;
        NotificationManagerCompat nm = NotificationManagerCompat.from(ctx);
        if (!nm.areNotificationsEnabled()) return;
        ensureChannel(ctx);

        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("paisapilot://quick-add"), ctx, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent openPi = PendingIntent.getActivity(ctx, 1, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Intent dismissed = new Intent(ctx, QuickAddReceiver.class).setAction(ACTION_DISMISSED);
        PendingIntent deletePi = PendingIntent.getBroadcast(ctx, 2, dismissed, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_notify)
                .setContentTitle(ctx.getString(R.string.app_name))
                .setContentText("Tap to add an expense")
                .setColor(0xFF0F766E)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
                .setContentIntent(openPi)
                .setDeleteIntent(deletePi)
                .addAction(0, "Add expense", openPi);
        try {
            nm.notify(NOTIFICATION_ID, b.build());
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS revoked between the check and the call
        }
    }

    private static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager m = ctx.getSystemService(NotificationManager.class);
        if (m.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel c = new NotificationChannel(CHANNEL_ID, "Quick add", NotificationManager.IMPORTANCE_LOW);
        c.setDescription("Persistent shortcut for adding an expense");
        c.setShowBadge(false);
        m.createNotificationChannel(c);
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
