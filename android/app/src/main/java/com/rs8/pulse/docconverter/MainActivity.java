package com.rs8.pulse.docconverter;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.JsResult;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import androidx.webkit.WebViewAssetLoader;
import org.json.JSONObject;

import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

public class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final int PICK_FILE = 120;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private boolean ready;
    private Uri pendingUri;
    private final Map<String, Uri> incoming = new ConcurrentHashMap<>();
    private final Map<String, Download> downloads = new HashMap<>();

    private static final class Download {
        final Uri uri;
        final OutputStream stream;
        Download(Uri uri, OutputStream stream) { this.uri = uri; this.stream = stream; }
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        // Needed only for user-selected, permission-granted content URIs in the system picker.
        settings.setAllowContentAccess(true);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportZoom(false);
        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", this::localAsset)
                .addPathHandler("/incoming/", path -> {
                    Uri source = incoming.get(path);
                    if (source == null) return notFound();
                    try {
                        InputStream stream = getContentResolver().openInputStream(source);
                        if (stream == null) return notFound();
                        return new WebResourceResponse("application/pdf", null, stream);
                    } catch (Exception e) { return notFound(); }
                }).build();
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getHost())) {
                    WebResourceResponse response = loader.shouldInterceptRequest(uri);
                    return response == null ? notFound() : response;
                }
                // The document editor is fully local; never load third-party HTTP(S) resources.
                if ("http".equals(uri.getScheme()) || "https".equals(uri.getScheme())) return notFound();
                return null;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if ("https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getHost())) {
                    return uri.getPath() == null || !uri.getPath().startsWith("/assets/");
                }
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(uri.getScheme())) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (Exception e) { Toast.makeText(MainActivity.this, "No browser available.", Toast.LENGTH_SHORT).show(); }
                }
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) { ready = false; }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    Intent pick = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    pick.addCategory(Intent.CATEGORY_OPENABLE);
                    pick.setType("*/*");
                    String joined = String.join(",", params.getAcceptTypes());
                    String[] types = joined.contains("pdf")
                            ? new String[]{"application/pdf", "image/*"}
                            : new String[]{"image/png", "image/jpeg"};
                    pick.putExtra(Intent.EXTRA_MIME_TYPES, types);
                    pick.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivityForResult(pick, PICK_FILE);
                    return true;
                } catch (Exception e) {
                    fileCallback.onReceiveValue(null);
                    fileCallback = null;
                    return true;
                }
            }
            @Override public boolean onJsConfirm(WebView view, String url, String message, JsResult result) {
                new AlertDialog.Builder(MainActivity.this).setMessage(message)
                        .setPositiveButton("Continue", (dialog, which) -> result.confirm())
                        .setNegativeButton("Cancel", (dialog, which) -> result.cancel())
                        .setOnCancelListener(dialog -> result.cancel()).show();
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "PulseNative");
        acceptIntent(getIntent());
        web.loadUrl(ORIGIN + "/assets/index.html");
    }

    private WebResourceResponse localAsset(String path) {
        if (path == null || path.contains("..") || path.contains("\\")) return notFound();
        String mime = "application/octet-stream";
        if (path.endsWith(".html")) mime = "text/html";
        else if (path.endsWith(".js") || path.endsWith(".mjs")) mime = "text/javascript";
        else if (path.endsWith(".css")) mime = "text/css";
        else if (path.endsWith(".svg")) mime = "image/svg+xml";
        else if (path.endsWith(".png")) mime = "image/png";
        else if (path.endsWith(".json")) mime = "application/json";
        else if (path.endsWith(".wasm")) mime = "application/wasm";
        try {
            return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null, getAssets().open(path));
        } catch (Exception e) { return notFound(); }
    }

    private static WebResourceResponse notFound() {
        return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                java.util.Collections.emptyMap(), new java.io.ByteArrayInputStream(new byte[0]));
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        acceptIntent(intent);
        deliverPending();
    }

    private void acceptIntent(Intent intent) {
        if (intent == null) return;
        Uri uri = null;
        if (Intent.ACTION_VIEW.equals(intent.getAction())) uri = intent.getData();
        if (Intent.ACTION_SEND.equals(intent.getAction())) uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri != null && "content".equals(uri.getScheme())) {
            pendingUri = uri;
        } else if (uri != null) {
            Toast.makeText(this, "Open a PDF from your phone's file manager.", Toast.LENGTH_SHORT).show();
        }
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                String value = cursor.getString(0);
                if (value != null && !value.isEmpty()) return value;
            }
        } catch (Exception ignored) {}
        return "Document.pdf";
    }

    private void deliverPending() {
        if (!ready || pendingUri == null || web == null) return;
        Uri source = pendingUri;
        pendingUri = null;
        String key = UUID.randomUUID().toString();
        incoming.put(key, source);
        String name = displayName(source);
        String url = ORIGIN + "/incoming/" + key;
        web.evaluateJavascript("window.openPulsePdf(" + JSONObject.quote(url) + "," + JSONObject.quote(name) + ")", null);
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == PICK_FILE && fileCallback != null) {
            Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
            if (uri != null && !"content".equals(uri.getScheme())) uri = null;
            fileCallback.onReceiveValue(uri == null ? null : new Uri[]{uri});
            fileCallback = null;
        }
    }

    private final class Bridge {
        @JavascriptInterface public void ready() {
            runOnUiThread(() -> { ready = true; deliverPending(); });
        }
        @JavascriptInterface public void releaseIncoming(String url) {
            if (url != null && url.startsWith(ORIGIN + "/incoming/")) incoming.remove(url.substring((ORIGIN + "/incoming/").length()));
        }
        @JavascriptInterface public String beginSave(String name, String mime) {
            if (name == null || name.trim().isEmpty()) return "";
            name = name.replaceAll("[\\\\/:*?\"<>|]", "_");
            if (!("application/pdf".equals(mime) || "image/jpeg".equals(mime) || "image/png".equals(mime))) return "";
            Uri destination = null;
            synchronized (downloads) {
                try {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, name);
                    values.put(MediaStore.Downloads.MIME_TYPE, mime);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, "Download/Pulse Doc Converter");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);
                    destination = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (destination == null) return "";
                    OutputStream stream = getContentResolver().openOutputStream(destination, "w");
                    if (stream == null) throw new IllegalStateException("No output stream");
                    String token = UUID.randomUUID().toString();
                    downloads.put(token, new Download(destination, stream));
                    return token;
                } catch (Exception e) {
                    if (destination != null) try { getContentResolver().delete(destination, null, null); } catch (Exception ignored) {}
                    return "";
                }
            }
        }
        @JavascriptInterface public boolean writeSaveChunk(String token, String chunk) {
            synchronized (downloads) {
                Download file = downloads.get(token);
                if (file == null || chunk == null || chunk.length() > 200000) return false;
                try { file.stream.write(Base64.decode(chunk, Base64.DEFAULT)); return true; }
                catch (Exception e) { return false; }
            }
        }
        @JavascriptInterface public boolean finishSave(String token) {
            synchronized (downloads) {
                Download file = downloads.get(token);
                if (file == null) return false;
                try {
                    file.stream.close();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    if (getContentResolver().update(file.uri, values, null, null) != 1) throw new IllegalStateException("Save failed");
                    downloads.remove(token);
                    return true;
                } catch (Exception e) { cancelSave(token); return false; }
            }
        }
        @JavascriptInterface public void cancelSave(String token) {
            synchronized (downloads) {
                Download file = downloads.remove(token);
                if (file == null) return;
                try { file.stream.close(); } catch (Exception ignored) {}
                try { getContentResolver().delete(file.uri, null, null); } catch (Exception ignored) {}
            }
        }
    }

    @Override public void onBackPressed() {
        if (!ready) { super.onBackPressed(); return; }
        web.evaluateJavascript("typeof window.pulseBack === 'function' && window.pulseBack()", answer -> {
            if (!"true".equals(answer)) super.onBackPressed();
        });
    }

    @Override protected void onDestroy() {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        synchronized (downloads) {
            for (String token : downloads.keySet().toArray(new String[0])) new Bridge().cancelSave(token);
        }
        incoming.clear();
        if (web != null) { web.removeJavascriptInterface("PulseNative"); web.destroy(); }
        super.onDestroy();
    }
}
