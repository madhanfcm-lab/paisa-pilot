package app.localfinance.manager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** JS bridge: turn the persistent quick-add notification on or off. */
@CapacitorPlugin(name = "QuickAdd")
public class QuickAddPlugin extends Plugin {
    @PluginMethod
    public void setEnabled(PluginCall call) {
        Boolean enabled = call.getBoolean("enabled");
        if (enabled == null) {
            call.reject("enabled is required");
            return;
        }
        QuickAddNotifier.setEnabled(getContext(), enabled);
        call.resolve();
    }

    @PluginMethod
    public void isEnabled(PluginCall call) {
        JSObject r = new JSObject();
        r.put("enabled", QuickAddNotifier.isEnabled(getContext()));
        call.resolve(r);
    }
}
