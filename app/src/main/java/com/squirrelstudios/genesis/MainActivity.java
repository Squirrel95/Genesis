package com.squirrelstudios.genesis;

import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.graphics.Insets;
import android.view.WindowInsets;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.net.Uri;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.JavascriptInterface;
import android.content.pm.PackageInfo;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/** Bundled-only offline Genesis UI, with Android file-picker support. */
public class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> pendingFiles;
    private static final int FILE_PICKER = 112;
    private static final int SAVE_FILE = 113;
    // Text waiting for the user to pick where to save it (one save at a time).
    private String pendingSaveId;
    private String pendingSaveText;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(9,10,12));
        getWindow().setNavigationBarColor(Color.rgb(9,10,12));
        // API 35 Android 15+ draws edge-to-edge by default. Explicit layout and
        // the root insets listener keep all interactive content below the status bar.
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(8,10,12));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                String url = uri.toString();
                if ("file".equals(uri.getScheme()) && url.startsWith("file:///android_asset/")) return false;
                if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (Exception ignored) {}
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (pendingFiles != null) pendingFiles.onReceiveValue(null);
                pendingFiles = cb;
                try {
                    Intent intent = params.createIntent();
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(intent, FILE_PICKER);
                    return true;
                } catch (Exception ex) {
                    pendingFiles.onReceiveValue(null);
                    pendingFiles = null;
                    return false;
                }
            }
        });
        // Only bundled file:///android_asset pages are ever loaded (see shouldOverrideUrlLoading),
        // so this bridge is reachable only from Genesis's own offline UI.
        web.addJavascriptInterface(new NativeBridge(), "GenesisNative");
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(8,10,12));
        root.addView(web,new FrameLayout.LayoutParams(
          ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets keyboard = insets.getInsets(WindowInsets.Type.ime());
                int bottom = Math.max(bars.bottom,keyboard.bottom);
                view.setPadding(bars.left,bars.top,bars.right,bottom);
                return insets;
            });
        }
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) root.requestApplyInsets();
        web.loadUrl("file:///android_asset/index.html");
    }

    /** Lets the offline UI save backups through Android's own save dialog. */
    private final class NativeBridge {
        @JavascriptInterface public String appVersion() {
            try {
                PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                return info.versionName;
            } catch (Exception ex) { return ""; }
        }

        @JavascriptInterface public boolean saveTextFile(final String id, final String name, final String mime, final String text) {
            if (id == null || text == null) return false;
            final String safeName = (name == null || name.trim().isEmpty() ? "Genesis-backup.json" : name)
                .replaceAll("[\\\\/:*?\"<>|]", "_");
            runOnUiThread(() -> {
                if (pendingSaveId != null) notifySaved(pendingSaveId, false, "Another save was still open");
                pendingSaveId = id;
                pendingSaveText = text;
                try {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType(mime == null || mime.isEmpty() ? "application/json" : mime);
                    intent.putExtra(Intent.EXTRA_TITLE, safeName);
                    startActivityForResult(intent, SAVE_FILE);
                } catch (Exception ex) {
                    finishSave(false, "No file app can save here");
                }
            });
            return true;
        }
    }

    private void finishSave(boolean ok, String message) {
        String id = pendingSaveId;
        pendingSaveId = null;
        pendingSaveText = null;
        if (id != null) notifySaved(id, ok, message);
    }

    private void notifySaved(String id, boolean ok, String message) {
        if (web == null) return;
        String js = "window.genesisNativeSaved&&window.genesisNativeSaved(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(message == null ? "" : message) + ")";
        web.post(() -> { if (web != null) web.evaluateJavascript(js, null); });
    }

    @Override protected void onActivityResult(int req, int result, Intent data) {
        super.onActivityResult(req, result, data);
        if (req == SAVE_FILE) {
            final Uri target = (result == RESULT_OK && data != null) ? data.getData() : null;
            final String text = pendingSaveText;
            if (target == null || text == null) { finishSave(false, "Save cancelled"); return; }
            // Write off the UI thread; large backups with artwork can be many megabytes.
            new Thread(() -> {
                boolean ok = false;
                String message = "";
                try (OutputStream out = getContentResolver().openOutputStream(target, "w")) {
                    if (out == null) throw new java.io.IOException("Could not open the chosen file");
                    out.write(text.getBytes(StandardCharsets.UTF_8));
                    out.flush();
                    ok = true;
                } catch (Exception ex) {
                    message = ex.getMessage() == null ? ex.getClass().getSimpleName() : ex.getMessage();
                }
                final boolean done = ok;
                final String msg = message;
                runOnUiThread(() -> finishSave(done, msg));
            }).start();
            return;
        }
        if (req == FILE_PICKER && pendingFiles != null) {
            pendingFiles.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
            pendingFiles = null;
        }
    }

    @Override public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("window.genesisBack ? window.genesisBack() : false", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override protected void onDestroy() {
        if (pendingFiles != null) { pendingFiles.onReceiveValue(null); pendingFiles=null; }
        if (web != null) { web.destroy(); web=null; }
        super.onDestroy();
    }
}
