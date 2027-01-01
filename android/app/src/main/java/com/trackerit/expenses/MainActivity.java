package com.trackerit.expenses;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;

import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int NOTIFICATION_PERMISSION_REQUEST = 11;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().addJavascriptInterface(new WidgetQueue.Bridge(this), "WidgetQueue");
        getBridge().getWebView().addJavascriptInterface(new Reminders.Bridge(this), "Reminders");
        getBridge().getWebView().addJavascriptInterface(new Sms.Bridge(this), "SmsReader");
        getBridge().getWebView().addJavascriptInterface(new PhoneInfo(), "PhoneInfo");

        // Request notification permission first. SMS access is requested only after this
        // system dialog completes, avoiding two overlapping permission dialogs at launch.
        requestNotificationPermissionIfNeeded();
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(
                    new String[]{Manifest.permission.POST_NOTIFICATIONS},
                    NOTIFICATION_PERMISSION_REQUEST);
        } else {
            requestSmsPermissionsIfNeeded();
        }
    }

    private void requestSmsPermissionsIfNeeded() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_SMS) != PackageManager.PERMISSION_GRANTED
                || ContextCompat.checkSelfPermission(this, Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(
                    new String[]{Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS},
                    Sms.REQUEST_CODE);
        }
    }

    // The phone's model number, for the "by" tag. The web view's user agent no longer gives it.
    public class PhoneInfo {
        @android.webkit.JavascriptInterface
        public String model() {
            return Build.MODEL;
        }
    }

    // Redraw the page when the window gets focus back, for example after the face unlock prompt closes.
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && getBridge() != null) {
            final android.view.View page = getBridge().getWebView();
            page.postDelayed(() -> {
                page.requestLayout();
                page.invalidate();
            }, 100);
        }
    }

    // Handle both startup permission flows without opening simultaneous system dialogs.
    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == NOTIFICATION_PERMISSION_REQUEST) {
            requestSmsPermissionsIfNeeded();
        } else if (requestCode == Sms.REQUEST_CODE) {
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
