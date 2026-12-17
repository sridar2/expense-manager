package com.trackerit.expenses;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.location.Location;
import android.location.LocationManager;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.widget.RemoteViews;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileOutputStream;
import java.util.UUID;

public class expnsesquickwidget extends AppWidgetProvider {

    static final String ACTION_SEND = "com.trackerit.expenses.SEND";
    static final String ACTION_LOCATION = "com.trackerit.expenses.LOCATION";
    static final String ACTION_CAMERA = "com.trackerit.expenses.CAMERA";
    static final String ACTION_GALLERY = "com.trackerit.expenses.GALLERY";
    static final String PREFS = "widget_prefs";
    static final String KEY_LOC_ON = "location_on";
    static final String KEY_STAGED = "staged";
    static final long MAX_AGE_MS = 10L * 60 * 1000;
    static final int MAX_STAGED = 10;

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) manager.updateAppWidget(id, build(context));
    }

    static RemoteViews build(Context context) {
        SharedPreferences p = prefs(context);
        boolean loc = p.getBoolean(KEY_LOC_ON, false);
        int staged = stagedList(context).length();

        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_quick);
        int grey = 0xFF54656F, green = 0xFF00A884, blue = 0xFF1E88E5;
        views.setInt(R.id.btnGallery, "setColorFilter", grey);
        views.setInt(R.id.btnCamera, "setColorFilter", grey);
        views.setInt(R.id.btnLocation, "setColorFilter", loc ? blue : grey);
        views.setInt(R.id.btnSend, "setColorFilter", green);

        views.setTextViewText(R.id.badge, String.valueOf(staged));
        views.setViewVisibility(R.id.badge, staged > 0 ? View.VISIBLE : View.GONE);

        views.setOnClickPendingIntent(R.id.btnGallery, action(context, ACTION_GALLERY, 3));
        views.setOnClickPendingIntent(R.id.btnCamera, action(context, ACTION_CAMERA, 4));
        views.setOnClickPendingIntent(R.id.btnLocation, action(context, ACTION_LOCATION, 1));
        views.setOnClickPendingIntent(R.id.btnSend, action(context, ACTION_SEND, 2));
        return views;
    }

    static PendingIntent action(Context context, String action, int requestCode) {
        Intent i = new Intent(context, expnsesquickwidget.class);
        i.setAction(action);
        return PendingIntent.getBroadcast(context, requestCode, i,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void refresh(Context c) {
        AppWidgetManager.getInstance(c)
                .updateAppWidget(new ComponentName(c, expnsesquickwidget.class), build(c));
    }

    // Pictures waiting to be saved with the next visit.
    static JSONArray stagedList(Context c) {
        try {
            return new JSONArray(prefs(c).getString(KEY_STAGED, "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static void setStaged(Context c, JSONArray list) {
        prefs(c).edit().putString(KEY_STAGED, list.toString()).apply();
    }

    static boolean locationAllowed(Context c) {
        return c.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION)
                == PackageManager.PERMISSION_GRANTED
                || c.checkSelfPermission(android.Manifest.permission.ACCESS_COARSE_LOCATION)
                == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (ACTION_LOCATION.equals(action)) {
            toggleLocation(context);
        } else if (ACTION_SEND.equals(action)) {
            sendVisit(context);
        } else if (ACTION_CAMERA.equals(action) || ACTION_GALLERY.equals(action)) {
            Intent i = new Intent(context, WidgetPickActivity.class);
            i.putExtra(WidgetPickActivity.EXTRA_MODE,
                    ACTION_CAMERA.equals(action) ? "camera" : "gallery");
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(i);
        }
    }

    private void toggleLocation(Context context) {
        SharedPreferences p = prefs(context);
        boolean turnOn = !p.getBoolean(KEY_LOC_ON, false);
        if (turnOn && !locationAllowed(context)) {
            Toast.makeText(context, "Turn on location in the app first", Toast.LENGTH_LONG).show();
            return;
        }
        p.edit().putBoolean(KEY_LOC_ON, turnOn).apply();
        refresh(context);
    }

    // Saves one visit: the waiting photos (joined into one picture) and/or a plain mark, plus location if on.
    private void sendVisit(Context context) {
        final Context app = context.getApplicationContext();
        final BroadcastReceiver.PendingResult pending = goAsync();
        final Handler main = new Handler(Looper.getMainLooper());

        new Thread(() -> {
            String message = "Visit saved";
            try {
                SharedPreferences p = prefs(app);
                boolean withLocation = p.getBoolean(KEY_LOC_ON, false);
                JSONArray staged = stagedList(app);
                String visitId = "c" + UUID.randomUUID().toString().replace("-", "").substring(0, 16);

                JSONObject visit = new JSONObject();
                visit.put("id", visitId);
                visit.put("at", System.currentTimeMillis());
                visit.put("note", "");

                if (staged.length() > 0) {
                    File out = new File(WidgetQueue.pictureDir(app), visitId + ".jpg");
                    stitch(app, staged, out);
                    for (int i = 0; i < staged.length(); i++) {
                        new File(WidgetQueue.pictureDir(app), staged.getString(i)).delete();
                    }
                    setStaged(app, new JSONArray());
                    visit.put("kind", "photo");
                    visit.put("picture", out.getName());
                    message = staged.length() == 1
                            ? "Photo visit saved"
                            : staged.length() + " photos saved as one visit";
                } else {
                    visit.put("kind", "mark");
                }

                if (withLocation) {
                    Location loc = lastLocation(app);
                    if (loc != null) {
                        if (visit.optString("kind").equals("mark")) visit.put("kind", "location");
                        visit.put("lat", loc.getLatitude());
                        visit.put("lng", loc.getLongitude());
                        visit.put("acc", Math.round(loc.getAccuracy()));
                    } else {
                        message += ". Location not available.";
                    }
                }

                WidgetQueue.add(app, visit);
                p.edit().putBoolean(KEY_LOC_ON, false).apply();
            } catch (Exception e) {
                message = "Not saved: " + e.getMessage();
            }
            final String text = message;
            main.post(() -> Toast.makeText(app, text, Toast.LENGTH_SHORT).show());
            refresh(app);
            pending.finish();
        }).start();
    }

    // Joins the waiting photos into one tall picture, one under another, each 1200 px wide.
    static void stitch(Context c, JSONArray names, File out) throws Exception {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = 2;
        java.util.List<Bitmap> parts = new java.util.ArrayList<>();
        int height = 0;
        for (int i = 0; i < names.length(); i++) {
            Bitmap b = BitmapFactory.decodeFile(
                    new File(WidgetQueue.pictureDir(c), names.getString(i)).getAbsolutePath(), o);
            if (b == null) continue;
            float r = 1200f / b.getWidth();
            Bitmap s = Bitmap.createScaledBitmap(b, 1200, Math.round(b.getHeight() * r), true);
            b.recycle();
            parts.add(s);
            height += s.getHeight();
        }
        if (parts.isEmpty()) throw new Exception("the photos could not be read");

        Bitmap all = Bitmap.createBitmap(1200, height, Bitmap.Config.RGB_565);
        Canvas canvas = new Canvas(all);
        canvas.drawColor(Color.WHITE);
        int y = 0;
        for (Bitmap s : parts) {
            canvas.drawBitmap(s, 0, y, null);
            y += s.getHeight();
            s.recycle();
        }
        try (FileOutputStream fo = new FileOutputStream(out)) {
            all.compress(Bitmap.CompressFormat.JPEG, 80, fo);
        }
        all.recycle();
    }

    // The last known position, if it is recent. The widget does not wait for a new fix.
    static Location lastLocation(Context c) {
        if (!locationAllowed(c)) return null;
        LocationManager lm = (LocationManager) c.getSystemService(Context.LOCATION_SERVICE);
        Location best = null;
        try {
            for (String provider : new String[]{LocationManager.GPS_PROVIDER,
                    LocationManager.NETWORK_PROVIDER}) {
                Location l = lm.getLastKnownLocation(provider);
                if (l != null && (best == null || l.getTime() > best.getTime())) best = l;
            }
        } catch (SecurityException e) {
            return null;
        }
        if (best == null || System.currentTimeMillis() - best.getTime() > MAX_AGE_MS) return null;
        return best;
    }
}