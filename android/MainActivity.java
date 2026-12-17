package com.trackerit.expenses;

import android.os.Build;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().addJavascriptInterface(new WidgetQueue.Bridge(this), "WidgetQueue");
        getBridge().getWebView().addJavascriptInterface(new Reminders.Bridge(this), "Reminders");
        getBridge().getWebView().addJavascriptInterface(new Sms.Bridge(this), "SmsReader");
        if (Build.VERSION.SDK_INT >= 33) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 11);
        }
    }

    // Tell the page the SMS permission answer, so it can show the reader or a "not allowed" note.
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == Sms.REQUEST_CODE) {
            getBridge().getWebView().evaluateJavascript(
                    "window.dispatchEvent(new Event('smsPermission'))", null);
        }
    }

    // Back button: close the open panel in the page first. Leave the app only when nothing is open.
    @Override
    public void onBackPressed() {
        getBridge().getWebView().evaluateJavascript(
                "window.handleBack ? window.handleBack() : false",
                value -> {
                    if (!"true".equals(value)) {
                        MainActivity.super.onBackPressed();
                    }
                });
    }
}
