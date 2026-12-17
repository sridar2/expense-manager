package com.trackerit.expenses;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.webkit.JavascriptInterface;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.regex.Pattern;

// Bank SMS. SmsReceiver queues alerts as they arrive; the page takes them into its review list.
// Reminders show a count at the morning and evening slots, only when the user turned that on.
// Nothing here sends data anywhere.
public final class Sms {
    public static final int REQUEST_CODE = 12;
    static final String PREFS = "bank_sms_queue";
    static final String KEY = "items";
    static final String PENDING_KEY = "pendingCount";
    static final int MAX_QUEUE = 200;
    private static final int MAX_MESSAGES = 300;
    // Coarse pre-filter so only money-related messages are kept. The page makes the final decision.
    static final Pattern MONEY = Pattern.compile(
            "(?i)(spent|deposited|credited|debited|deducted|withdrawn|transferred|sent|Payment Successful|CREDIT with amount|UPDATE:|\\bINR\\b|\\bRs\\.?\\s*\\d|A/c|A/C|\\bUPI\\b)");

    // ---- Queue shared by SmsReceiver (background) and the bridge (page). Synchronized: both can touch it. ----

    static synchronized void enqueue(Context ctx, JSONObject item) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        JSONArray arr = parse(p.getString(KEY, "[]"));
        arr.put(item);
        // Keep the newest messages if the queue grows past the cap.
        JSONArray kept = new JSONArray();
        int start = Math.max(0, arr.length() - MAX_QUEUE);
        for (int i = start; i < arr.length(); i++) kept.put(arr.opt(i));
        p.edit().putString(KEY, kept.toString()).apply();
    }

    // Alerts that arrived but the page has not taken yet.
    static synchronized int queued(Context ctx) {
        return parse(ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "[]")).length();
    }

    // Reading is off unless the user turned it on in Bank SMS. The receiver checks this before queueing.
    static boolean enabled(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean("enabled", false);
    }

    // Alerts the page is holding for review (it reports this count).
    static int pendingCount(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getInt(PENDING_KEY, 0);
    }

    // Returns the queued alerts and empties the queue.
    static synchronized String take(Context ctx) {
        SharedPreferences p = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String out = p.getString(KEY, "[]");
        p.edit().remove(KEY).apply();
        return out;
    }

    private static JSONArray parse(String s) {
        try { return new JSONArray(s); } catch (Exception e) { return new JSONArray(); }
    }

    public static class Bridge {
        private final Context ctx;

        public Bridge(Context ctx) { this.ctx = ctx; }

        // Both SMS permissions: READ_SMS to read the inbox, RECEIVE_SMS to catch new alerts.
        @JavascriptInterface
        public boolean hasPermission() {
            return ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED
                    && ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED;
        }

        // Asks the system once; the result comes back to the page as the "smsPermission" event.
        @JavascriptInterface
        public void requestPermission() {
            if (ctx instanceof Activity) {
                ((Activity) ctx).requestPermissions(
                        new String[]{Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS}, REQUEST_CODE);
            }
        }

        // Returns a JSON array of {id, address, body, date} received after sinceMillis, oldest first.
        @JavascriptInterface
        public String readSince(long sinceMillis) {
            JSONArray out = new JSONArray();
            if (!hasPermission()) return out.toString();
            Uri inbox = Uri.parse("content://sms/inbox");
            String[] cols = {"_id", "address", "body", "date"};
            // Scan every message after sinceMillis and keep the first MAX_MESSAGES money alerts.
            // (A fixed row limit used to count ordinary messages too, so alerts could be cut off.)
            try (Cursor c = ctx.getContentResolver().query(
                    inbox, cols, "date > ?", new String[]{String.valueOf(sinceMillis)}, "date ASC")) {
                if (c == null) return out.toString();
                int iId = c.getColumnIndexOrThrow("_id");
                int iAddr = c.getColumnIndexOrThrow("address");
                int iBody = c.getColumnIndexOrThrow("body");
                int iDate = c.getColumnIndexOrThrow("date");
                while (c.moveToNext() && out.length() < MAX_MESSAGES) {
                    String body = c.getString(iBody);
                    if (body == null || !MONEY.matcher(body).find()) continue;
                    JSONObject o = new JSONObject();
                    o.put("id", c.getLong(iId));
                    o.put("address", c.getString(iAddr));
                    o.put("body", body);
                    o.put("date", c.getLong(iDate));
                    out.put(o);
                }
            } catch (Exception e) {
                // Leave the list empty; the page keeps the alerts it already has.
            }
            return out.toString();
        }

        // Alerts that arrived while the app was closed. Returns them and empties the queue.
        @JavascriptInterface
        public String drainQueue() {
            return take(ctx);
        }

        // Turns background reading on or off. Off means new alerts are not queued at all.
        @JavascriptInterface
        public void setEnabled(boolean on) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean("enabled", on).apply();
        }

        // The page reports how many alerts it is holding, so the reminder count matches its list.
        @JavascriptInterface
        public void setPendingCount(int count) {
            ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                    .putInt(PENDING_KEY, Math.max(0, count)).apply();
        }
    }
}
