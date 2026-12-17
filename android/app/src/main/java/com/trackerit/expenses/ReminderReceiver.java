package com.trackerit.expenses;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class ReminderReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (action == null) return;
        String kind = intent.getStringExtra(Reminders.EXTRA_KIND);

        if (Reminders.ACTION_FIRE.equals(action) && kind != null) {
            Reminders.show(context, kind, false);
            Reminders.rescheduleAfterFire(context, kind);
        } else if (Reminders.ACTION_SNOOZED_FIRE.equals(action) && kind != null) {
            Reminders.show(context, kind, true);
        } else if (Reminders.ACTION_SNOOZE.equals(action) && kind != null) {
            Reminders.snooze(context, kind, intent.getIntExtra(Reminders.EXTRA_MINUTES, 30));
        } else if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            Reminders.scheduleAll(context);
        }
    }
}