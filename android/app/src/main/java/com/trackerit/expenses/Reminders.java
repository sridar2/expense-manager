package com.trackerit.expenses;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.webkit.JavascriptInterface;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import org.json.JSONObject;
import java.util.Calendar;
import java.util.Locale;

public final class Reminders {
    static final String PREFS = "reminders";
    static final String CHANNEL = "daily_reminders";
    static final String ACTION_FIRE = "com.trackerit.expenses.REMIND";
    static final String ACTION_SNOOZE = "com.trackerit.expenses.SNOOZE";
    static final String ACTION_SNOOZED_FIRE = "com.trackerit.expenses.SNOOZED_FIRE";
    static final String EXTRA_KIND = "kind";        // "morning" or "night"
    static final String EXTRA_MINUTES = "minutes";  // snooze length
    static final int REQ_MORNING = 101, REQ_NIGHT = 102;
    static final int NOTE_MORNING = 1, NOTE_NIGHT = 2, NOTE_REPORT = 3;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static AlarmManager alarms(Context c) {
        return (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
    }

    static String today() {
        Calendar c = Calendar.getInstance();
        return String.format(Locale.US, "%04d-%02d-%02d",
                c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    static PendingIntent fireIntent(Context c, String kind, int req) {
        Intent i = new Intent(c, ReminderReceiver.class).setAction(ACTION_FIRE).putExtra(EXTRA_KIND, kind);
        return PendingIntent.getBroadcast(c, req, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Sets the next daily alarm for one reminder, or cancels it when it is off.
    static void scheduleOne(Context c, String kind, boolean on, int minutes, int req, boolean fromFire) {
        if (!on) {
            alarms(c).cancel(fireIntent(c, kind, req));
            return;
        }
        Calendar t = Calendar.getInstance();
        t.set(Calendar.HOUR_OF_DAY, minutes / 60);
        t.set(Calendar.MINUTE, minutes % 60);
        t.set(Calendar.SECOND, 0);
        t.set(Calendar.MILLISECOND, 0);
        if (fromFire || t.getTimeInMillis() <= System.currentTimeMillis()) {
            t.add(Calendar.DAY_OF_MONTH, 1);
        }
        alarms(c).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t.getTimeInMillis(),
                fireIntent(c, kind, req));
    }

    static void scheduleAll(Context c) {
        SharedPreferences p = prefs(c);
        scheduleOne(c, "morning", p.getBoolean("morningOn", false),
                p.getInt("morningMin", 480), REQ_MORNING, false);
        scheduleOne(c, "night", p.getBoolean("nightOn", false),
                p.getInt("nightMin", 1260), REQ_NIGHT, false);
    }

    // Called after a reminder fires, so it is booked for the next day.
    static void rescheduleAfterFire(Context c, String kind) {
        SharedPreferences p = prefs(c);
        boolean morning = kind.equals("morning");
        scheduleOne(c, kind,
                p.getBoolean(morning ? "morningOn" : "nightOn", false),
                p.getInt(morning ? "morningMin" : "nightMin", morning ? 480 : 1260),
                morning ? REQ_MORNING : REQ_NIGHT, true);
    }

    // The plan is saved by the page. It only counts when it is for today.
    static JSONObject plan(Context c) {
        try {
            JSONObject p = new JSONObject(prefs(c).getString("plan", "{}"));
            return today().equals(p.optString("date")) ? p : null;
        } catch (Exception e) {
            return null;
        }
    }

    // Count-only text, built from the items the user ticked for this notification.
    // Returns null when nothing ticked has anything to say.
    static String textFor(Context c, String kind) {
        JSONObject p = plan(c);
        SharedPreferences s = prefs(c);
        boolean morning = kind.equals("morning");
        boolean wantVisits = s.getBoolean(morning ? "morningVisits" : "nightVisits", true);
        boolean wantBills = s.getBoolean(morning ? "morningBills" : "nightBills", true);
        int bills = (p != null && wantBills) ? p.optInt("unpaidToday", 0) : 0;
        int visits = wantVisits ? (p == null ? 0 : p.optInt("pendingVisits", 0)) + WidgetQueue.count(c) : 0;
        // Bank alerts: only when this slot has them turned on. Counts alerts still waiting in the queue and in the app.
        boolean wantAlerts = s.getBoolean(morning ? "morningAlerts" : "nightAlerts", false);
        int alerts = wantAlerts ? Sms.queued(c) + Sms.pendingCount(c) : 0;
        StringBuilder sb = new StringBuilder();
        if (visits > 0) {
            sb.append(visits).append(visits == 1 ? " store visit to enter" : " store visits to enter");
        }
        if (bills > 0) {
            if (sb.length() > 0) sb.append(", ");
            sb.append(bills).append(bills == 1 ? " bill" : " bills")
                    .append(morning ? " due today" : " still unpaid");
        }
        if (alerts > 0) {
            if (sb.length() > 0) sb.append(", ");
            sb.append(alerts).append(alerts == 1 ? " bank alert" : " bank alerts").append(" to review");
        }
        return sb.length() == 0 ? null : sb.toString();
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        nm.createNotificationChannel(new NotificationChannel(
                CHANNEL, "Daily reminders", NotificationManager.IMPORTANCE_DEFAULT));
    }

    static PendingIntent snoozeIntent(Context c, String kind, int minutes, int req) {
        Intent i = new Intent(c, ReminderReceiver.class).setAction(ACTION_SNOOZE)
                .putExtra(EXTRA_KIND, kind).putExtra(EXTRA_MINUTES, minutes);
        return PendingIntent.getBroadcast(c, req, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void show(Context c, String kind, boolean snoozed) {
        String text = textFor(c, kind);
        if (text == null) return;
        if (!NotificationManagerCompat.from(c).areNotificationsEnabled()) return;
        ensureChannel(c);

        int id = kind.equals("morning") ? NOTE_MORNING : NOTE_NIGHT;
        Intent open = new Intent(c, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(c, id, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CHANNEL)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle("Expenses")
                .setContentText(text)
                .setContentIntent(tap)
                .setAutoCancel(true);

        if (!snoozed) {
            b.addAction(0, "30 min", snoozeIntent(c, kind, 30, id * 10 + 1));
            b.addAction(0, "1 hr", snoozeIntent(c, kind, 60, id * 10 + 2));
            b.addAction(0, "2 hr", snoozeIntent(c, kind, 120, id * 10 + 3));
        }
        try {
            NotificationManagerCompat.from(c).notify(id, b.build());
        } catch (SecurityException e) {
            // Notifications are not allowed yet.
        }
    }

    // Hides the notification and shows it again later the same day.
    static void snooze(Context c, String kind, int minutes) {
        NotificationManagerCompat.from(c).cancel(kind.equals("morning") ? NOTE_MORNING : NOTE_NIGHT);

        long at = System.currentTimeMillis() + minutes * 60_000L;
        Calendar tomorrow = Calendar.getInstance();
        tomorrow.add(Calendar.DAY_OF_MONTH, 1);
        tomorrow.set(Calendar.HOUR_OF_DAY, 0);
        tomorrow.set(Calendar.MINUTE, 0);
        tomorrow.set(Calendar.SECOND, 0);
        tomorrow.set(Calendar.MILLISECOND, 0);
        if (at >= tomorrow.getTimeInMillis()) return; // would cross midnight: drop it for today

        Intent i = new Intent(c, ReminderReceiver.class)
                .setAction(ACTION_SNOOZED_FIRE).putExtra(EXTRA_KIND, kind);
        PendingIntent pi = PendingIntent.getBroadcast(c,
                kind.equals("morning") ? 501 : 502, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        alarms(c).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
    }

    // Called by the page: {"morningOn":true,"morningMin":480,"nightOn":true,"nightMin":1260}
    // Times are minutes after midnight.
    // Called by the page: {"date":"2026-12-05","unpaidToday":2,"pendingVisits":1}
    public static class Bridge {
        private final Context ctx;
        public Bridge(Context ctx) { this.ctx = ctx; }

        @JavascriptInterface
        public void setSettings(String json) {
            try {
                JSONObject j = new JSONObject(json);
                prefs(ctx).edit()
                        .putBoolean("morningOn", j.optBoolean("morningOn", false))
                        .putInt("morningMin", j.optInt("morningMin", 480))
                        .putBoolean("nightOn", j.optBoolean("nightOn", false))
                        .putInt("nightMin", j.optInt("nightMin", 1260))
                        .putBoolean("morningVisits", j.optBoolean("morningVisits", true))
                        .putBoolean("morningBills", j.optBoolean("morningBills", true))
                        .putBoolean("nightVisits", j.optBoolean("nightVisits", true))
                        .putBoolean("nightBills", j.optBoolean("nightBills", true))
                        .putBoolean("morningAlerts", j.optBoolean("morningAlerts", false))
                        .putBoolean("nightAlerts", j.optBoolean("nightAlerts", false))
                        .apply();
                scheduleAll(ctx);
            } catch (Exception e) {
                // Keep the old settings.
            }
        }

        @JavascriptInterface
        public void setPlan(String json) {
            prefs(ctx).edit().putString("plan", json).apply();
        }

        // Called by the page when a monthly report is ready and the app is in the background.
        // Tapping it opens the app, which then shows the Report ready card.
        @JavascriptInterface
        public void showReportReady(String name) {
            if (!NotificationManagerCompat.from(ctx).areNotificationsEnabled()) return;
            ensureChannel(ctx);
            Intent open = new Intent(ctx, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent tap = PendingIntent.getActivity(ctx, NOTE_REPORT, open,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
                    .setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle("Expenses")
                    .setContentText("Report ready: " + name)
                    .setContentIntent(tap)
                    .setAutoCancel(true);
            try {
                NotificationManagerCompat.from(ctx).notify(NOTE_REPORT, b.build());
            } catch (SecurityException e) {
                // Notifications are not allowed yet.
            }
        }
    }
}