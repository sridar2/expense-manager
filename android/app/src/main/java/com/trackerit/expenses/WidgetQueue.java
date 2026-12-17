package com.trackerit.expenses;

import android.content.Context;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

public final class WidgetQueue {
    private static final String FILE = "widget_queue.jsonl";
    private static final Object LOCK = new Object();

    public static File pictureDir(Context ctx) {
        File d = new File(ctx.getFilesDir(), "widget_pictures");
        d.mkdirs();
        return d;
    }

    public static void add(Context ctx, JSONObject visit) throws IOException {
        synchronized (LOCK) {
            try (Writer w = new OutputStreamWriter(
                    new FileOutputStream(new File(ctx.getFilesDir(), FILE), true),
                    StandardCharsets.UTF_8)) {
                w.write(visit.toString());
                w.write("\n");
            }
        }
    }

    // How many widget visits are still waiting on the phone.
    public static int count(Context ctx) {
        try {
            synchronized (LOCK) {
                return lines(ctx).size();
            }
        } catch (IOException e) {
            return 0;
        }
    }

    private static List<String> lines(Context ctx) throws IOException {
        List<String> out = new ArrayList<>();
        File f = new File(ctx.getFilesDir(), FILE);
        if (!f.exists()) return out;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(
                new FileInputStream(f), StandardCharsets.UTF_8))) {
            String line;
            while ((line = r.readLine()) != null) {
                if (!line.trim().isEmpty()) out.add(line);
            }
        }
        return out;
    }

    public static class Bridge {
        private final Context ctx;
        public Bridge(Context ctx) { this.ctx = ctx; }

        @JavascriptInterface
        public String take() {
            try {
                synchronized (LOCK) {
                    return new JSONArray("[" + String.join(",", lines(ctx)) + "]").toString();
                }
            } catch (Exception e) {
                return "[]";
            }
        }

        // Removes the first n visits. Call only after the page has saved them.
        @JavascriptInterface
        public void ack(int n) {
            try {
                synchronized (LOCK) {
                    List<String> all = lines(ctx);
                    File f = new File(ctx.getFilesDir(), FILE);
                    try (Writer w = new OutputStreamWriter(
                            new FileOutputStream(f, false), StandardCharsets.UTF_8)) {
                        for (int i = n; i < all.size(); i++) {
                            w.write(all.get(i));
                            w.write("\n");
                        }
                    }
                }
            } catch (Exception e) {
                // Nothing is removed if this fails.
            }
        }

        private File pictureFile(String name) throws IOException {
            if (name == null || !name.matches("c[a-z0-9]+\\.jpg")) throw new IOException("bad name");
            return new File(pictureDir(ctx), name);
        }

        // Returns the picture as a data URL, or "" if it cannot be read.
        @JavascriptInterface
        public String readPicture(String name) {
            try (FileInputStream in = new FileInputStream(pictureFile(name));
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
                return "data:image/jpeg;base64,"
                        + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void deletePicture(String name) {
            try {
                pictureFile(name).delete();
            } catch (Exception e) {
                // Nothing to delete.
            }
        }
    }
}