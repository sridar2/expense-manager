package com.trackerit.expenses;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Telephony;
import android.telephony.SmsMessage;

import org.json.JSONObject;

import java.util.LinkedHashMap;
import java.util.Map;

// Runs when an SMS arrives, even if the app is closed. Keeps money-related alerts in a queue.
// No notification here: the morning and evening reminders show the count, if the user turned that on.
public class SmsReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;
        if (!Sms.enabled(ctx)) return; // the user has not turned bank SMS reading on
        SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
        if (parts == null) return;

        // Long alerts arrive in parts; join the parts of one message back together.
        Map<String, JSONObject> messages = new LinkedHashMap<>();
        for (SmsMessage part : parts) {
            String sender = part.getOriginatingAddress();
            long when = part.getTimestampMillis();
            String key = sender + "|" + when;
            try {
                JSONObject m = messages.get(key);
                if (m == null) {
                    m = new JSONObject();
                    m.put("id", when);
                    m.put("address", sender == null ? "" : sender);
                    m.put("body", "");
                    m.put("date", when);
                    messages.put(key, m);
                }
                m.put("body", m.getString("body") + (part.getMessageBody() == null ? "" : part.getMessageBody()));
            } catch (Exception ignored) { /* skip a malformed part */ }
        }

        for (JSONObject m : messages.values()) {
            String body = m.optString("body", "");
            if (!Sms.MONEY.matcher(body).find()) continue;
            Sms.enqueue(ctx, m);
        }
    }
}
