package com.abuqumri.marks;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import androidx.core.content.FileProvider;
import com.getcapacitor.BridgeActivity;
import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        final WebView wv = getBridge().getWebView();
        wv.addJavascriptInterface(new NativeBridge(), "AbqNative");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                wv.evaluateJavascript(
                    "(function(){try{return window.__abqBack?window.__abqBack():'exit'}catch(e){return 'exit'}})()",
                    new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String v) {
                            if (v != null && v.contains("exit")) {
                                finish();
                            }
                        }
                    });
            }
        });
    }

    private static String safeName(String n) {
        if (n == null || n.trim().isEmpty()) n = "file";
        return n.replaceAll("[\\\\/:*?\"<>|]", "_");
    }

    private class NativeBridge {

        @JavascriptInterface
        public String save(String b64, String name, String mime) {
            try {
                byte[] data = Base64.decode(b64, Base64.DEFAULT);
                String fn = safeName(name);
                if (Build.VERSION.SDK_INT >= 29) {
                    ContentValues cv = new ContentValues();
                    cv.put(MediaStore.MediaColumns.DISPLAY_NAME, fn);
                    cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                    cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/AbuQumri");
                    Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                    if (u == null) return "err:insert";
                    OutputStream os = getContentResolver().openOutputStream(u);
                    if (os == null) return "err:stream";
                    os.write(data);
                    os.close();
                    return "ok:Download/AbuQumri";
                } else {
                    File dir = new File(getExternalFilesDir(null), "AbuQumri");
                    dir.mkdirs();
                    File f = new File(dir, fn);
                    FileOutputStream os = new FileOutputStream(f);
                    os.write(data);
                    os.close();
                    return "ok:" + f.getAbsolutePath();
                }
            } catch (Throwable t) {
                return "err:" + t;
            }
        }

        @JavascriptInterface
        public String share(String b64, String name, String mime) {
            try {
                byte[] data = Base64.decode(b64, Base64.DEFAULT);
                File dir = new File(getCacheDir(), "shared");
                dir.mkdirs();
                File f = new File(dir, safeName(name));
                FileOutputStream os = new FileOutputStream(f);
                os.write(data);
                os.close();
                Uri u = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", f);
                final Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, u);
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                final Intent chooser = Intent.createChooser(send, "Share");
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        startActivity(chooser);
                    }
                });
                return "ok";
            } catch (Throwable t) {
                return "err:" + t;
            }
        }
    }
}
