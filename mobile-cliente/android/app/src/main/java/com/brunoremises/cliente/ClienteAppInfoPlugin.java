package com.brunoremises.cliente;

import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ClienteAppInfo")
public class ClienteAppInfoPlugin extends Plugin {
    @PluginMethod
    public void infoApp(PluginCall call) {
        JSObject ret = new JSObject();
        try {
            PackageManager pm = getContext().getPackageManager();
            String pkg = getContext().getPackageName();
            PackageInfo pInfo = pm.getPackageInfo(pkg, 0);
            ret.put("version", pInfo.versionName != null ? pInfo.versionName : "1.0.0");
            long build = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? pInfo.getLongVersionCode()
                    : pInfo.versionCode;
            ret.put("build", build);
        } catch (Exception e) {
            ret.put("version", "1.0.0");
            ret.put("build", 1);
        }
        call.resolve(ret);
    }
}
