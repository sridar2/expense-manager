package com.trackerit.expenses;

import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.widget.Toast;
import org.json.JSONArray;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

public class WidgetPickActivity extends Activity {
    static final String EXTRA_MODE = "mode";
    private static final int REQ = 7;
    private boolean fromCamera;
    private Uri cameraUri;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        fromCamera = "camera".equals(getIntent().getStringExtra(EXTRA_MODE));

        Intent intent;
        if (fromCamera) {
            // The camera saves into the phone's picture store; we read it back and remove it.
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, "visit_" + System.currentTimeMillis() + ".jpg");
            values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
            cameraUri = getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (cameraUri == null) {
                Toast.makeText(this, "Could not open the camera", Toast.LENGTH_SHORT).show();
                finish();
                return;
            }
            intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } else {
            intent = new Intent(Intent.ACTION_GET_CONTENT);
            intent.setType("image/*");
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        try {
            startActivityForResult(intent, REQ);
        } catch (Exception e) {
            Toast.makeText(this, "No camera or gallery app found", Toast.LENGTH_SHORT).show();
            finish();
        }
    }

    @Override
    protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req != REQ) {
            finish();
            return;
        }
        String message = "No photo added";
        try {
            if (fromCamera) {
                if (cameraUri != null && result == RESULT_OK) {
                    try (InputStream in = getContentResolver().openInputStream(cameraUri)) {
                        addPicture(BitmapFactory.decodeStream(in, null, options()));
                        message = "";
                    }
                } else if (result == RESULT_OK && data != null && data.getExtras() != null
                        && data.getExtras().get("data") instanceof Bitmap) {
                    // Some cameras return only a small preview. It is still saved.
                    addPicture((Bitmap) data.getExtras().get("data"));
                    message = "";
                }
                if (cameraUri != null) getContentResolver().delete(cameraUri, null, null);
            } else if (result == RESULT_OK && data != null) {
                List<Uri> uris = new ArrayList<>();
                ClipData clip = data.getClipData();
                if (clip != null) {
                    for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
                } else if (data.getData() != null) {
                    uris.add(data.getData());
                }
                for (Uri u : uris) {
                    if (expnsesquickwidget.stagedList(this).length()
                            >= expnsesquickwidget.MAX_STAGED) {
                        message = "Up to " + expnsesquickwidget.MAX_STAGED + " photos at a time. Send the visit first.";
                        break;
                    }
                    try (InputStream in = getContentResolver().openInputStream(u)) {
                        addPicture(BitmapFactory.decodeStream(in, null, options()));
                        message = "";
                    }
                }
            }

            if (message.isEmpty()) {
                int waiting = expnsesquickwidget.stagedList(this).length();
                message = waiting + (waiting == 1 ? " photo" : " photos")
                        + " waiting. Tap send to save the visit.";
            }
            expnsesquickwidget.refresh(this);
        } catch (Exception e) {
            message = "Not added: " + e.getMessage();
        }
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
        finish();
    }

    // Saves one photo into the waiting list.
    private void addPicture(Bitmap bmp) throws IOException {
        if (bmp == null) throw new IOException("not a picture");
        String name = "s" + UUID.randomUUID().toString().replace("-", "").substring(0, 16) + ".jpg";
        File out = new File(WidgetQueue.pictureDir(this), name);
        savePicture(bmp, out);
        JSONArray staged = expnsesquickwidget.stagedList(this);
        staged.put(name);
        expnsesquickwidget.setStaged(this, staged);
    }

    private static BitmapFactory.Options options() {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inSampleSize = 2;
        return o;
    }

    // Saves the photo at most 1400 px on the long side, as a JPEG.
    private static void savePicture(Bitmap bmp, File dest) throws IOException {
        float r = Math.min(1f, 1400f / Math.max(bmp.getWidth(), bmp.getHeight()));
        Bitmap small = Bitmap.createScaledBitmap(bmp,
                Math.round(bmp.getWidth() * r), Math.round(bmp.getHeight() * r), true);
        try (FileOutputStream os = new FileOutputStream(dest)) {
            small.compress(Bitmap.CompressFormat.JPEG, 80, os);
        }
    }
}