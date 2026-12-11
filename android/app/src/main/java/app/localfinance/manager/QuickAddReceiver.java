package app.localfinance.manager;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Re-posts the quick-add notification when it is swiped away, after a reboot and after an app update. */
public class QuickAddReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (QuickAddNotifier.ACTION_DISMISSED.equals(action)
                || Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            QuickAddNotifier.post(context);
        }
    }
}
