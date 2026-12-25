package id.vizul.kaidah;

import android.annotation.SuppressLint;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends AppCompatActivity {

    private static final String PREFS_NAME = "KaidahPrefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_FALLBACK_URL = "fallback_url";
    private static final String DEFAULT_SERVER_URL = "https://akidah.vizul.my.id";

    private WebView webView;
    private ProgressBar progressBar;
    private View errorOverlay;
    private TextView errorMessage;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private boolean backPressedOnce = false;
    private boolean configCheckedThisRun = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webView);
        progressBar = findViewById(R.id.progressBar);
        errorOverlay = findViewById(R.id.errorOverlay);
        errorMessage = findViewById(R.id.errorMessage);
        Button btnRetry = findViewById(R.id.btnRetry);
        Button btnChangeServer = findViewById(R.id.btnChangeServer);

        btnRetry.setOnClickListener(v -> {
            errorOverlay.setVisibility(View.GONE);
            loadServerUrl(getSavedServerUrl());
            syncRemoteAppConfig();
        });
        btnChangeServer.setOnClickListener(v -> showServerSettingsDialog());

        setupWebView();
        setupBackNavigation();

        if (savedInstanceState == null) {
            loadServerUrl(getSavedServerUrl());
            syncRemoteAppConfig();
        }
    }

    @Override
    protected void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private SharedPreferences getPrefs() {
        return getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
    }

    private String getSavedServerUrl() {
        String url = getPrefs().getString(KEY_SERVER_URL, DEFAULT_SERVER_URL);
        return normalizeUrl(url, DEFAULT_SERVER_URL);
    }

    private String getSavedFallbackUrl() {
        String url = getPrefs().getString(KEY_FALLBACK_URL, "");
        return url == null ? "" : url.trim().replaceAll("/+$", "");
    }

    private String normalizeUrl(String raw, String defaultVal) {
        if (raw == null) return defaultVal;
        String clean = raw.trim().replaceAll("/+$", "");
        if (clean.isEmpty()) return defaultVal;
        if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
            clean = "https://" + clean;
        }
        return clean;
    }

    private boolean isValidHttpUrl(String raw) {
        if (raw == null) return false;
        String s = raw.trim();
        if (!s.startsWith("http://") && !s.startsWith("https://")) return false;
        try {
            Uri uri = Uri.parse(s);
            return uri.getHost() != null && !uri.getHost().isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void setupWebView() {
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSupportZoom(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);

        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.addJavascriptInterface(new KaidahBridge(), "KaidahApp");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                if (newProgress < 100) {
                    progressBar.setVisibility(View.VISIBLE);
                    progressBar.setProgress(newProgress);
                } else {
                    progressBar.setVisibility(View.GONE);
                }
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri == null) return false;
                String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase();
                if (!scheme.equals("http") && !scheme.equals("https")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {}
                    return true;
                }
                String currentHost = Uri.parse(getSavedServerUrl()).getHost();
                String targetHost = uri.getHost();
                if (currentHost != null && targetHost != null && !targetHost.equalsIgnoreCase(currentHost)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, uri));
                    } catch (Exception ignored) {}
                    return true;
                }
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                CookieManager.getInstance().flush();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showError("Tidak dapat terhubung ke:\n" + getSavedServerUrl() + "\n\nPeriksa koneksi internet atau ubah alamat server.");
                }
            }
        });
    }

    private void setupBackNavigation() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                if (backPressedOnce) {
                    finish();
                    return;
                }
                backPressedOnce = true;
                Toast.makeText(MainActivity.this, "Tekan kembali sekali lagi untuk keluar", Toast.LENGTH_SHORT).show();
                mainHandler.postDelayed(() -> backPressedOnce = false, 2000);
            }
        });
    }

    private void loadServerUrl(String url) {
        errorOverlay.setVisibility(View.GONE);
        if (webView != null) {
            webView.loadUrl(url);
        }
    }

    private void showError(String msg) {
        errorMessage.setText(msg);
        errorOverlay.setVisibility(View.VISIBLE);
    }

    private void syncRemoteAppConfig() {
        if (configCheckedThisRun) return;
        configCheckedThisRun = true;

        final String primaryUrl = getSavedServerUrl();
        final String fallbackUrl = getSavedFallbackUrl();

        executor.execute(() -> {
            JSONObject cfg = fetchConfigJson(primaryUrl + "/api/app-config");
            if (cfg == null && !fallbackUrl.isEmpty()) {
                cfg = fetchConfigJson(fallbackUrl + "/api/app-config");
            }
            if (cfg == null) return;

            String remoteServer = cfg.optString("server_url", "").trim().replaceAll("/+$", "");
            String remoteFallback = cfg.optString("fallback_url", "").trim().replaceAll("/+$", "");

            SharedPreferences.Editor ed = getPrefs().edit();
            if (!remoteFallback.isEmpty() && isValidHttpUrl(remoteFallback)) {
                ed.putString(KEY_FALLBACK_URL, remoteFallback);
            }

            boolean urlChanged = isValidHttpUrl(remoteServer) && !remoteServer.equalsIgnoreCase(primaryUrl);
            if (urlChanged) {
                ed.putString(KEY_SERVER_URL, remoteServer);
                ed.apply();
                mainHandler.post(() -> {
                    Toast.makeText(MainActivity.this, "Alamat server diperbarui", Toast.LENGTH_SHORT).show();
                    loadServerUrl(remoteServer);
                });
            } else {
                ed.apply();
            }
        });
    }

    private JSONObject fetchConfigJson(String endpoint) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(4500);
            conn.setReadTimeout(4500);
            conn.setRequestProperty("Accept", "application/json");
            if (conn.getResponseCode() != 200) return null;

            BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            br.close();

            JSONObject obj = new JSONObject(sb.toString());
            return obj.optBoolean("ok", false) ? obj : null;
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void showServerSettingsDialog() {
        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (20 * getResources().getDisplayMetrics().density);
        container.setPadding(pad, pad / 2, pad, 0);

        EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        input.setHint("https://akidah.vizul.my.id");
        input.setText(getSavedServerUrl());
        container.addView(input);

        new AlertDialog.Builder(this)
            .setTitle("Alamat Server Kaidah")
            .setMessage("Ubah URL server jika domain berpindah:")
            .setView(container)
            .setPositiveButton("Simpan", (d, w) -> {
                String nextUrl = normalizeUrl(input.getText().toString(), DEFAULT_SERVER_URL);
                if (!isValidHttpUrl(nextUrl)) {
                    Toast.makeText(this, "URL tidak valid", Toast.LENGTH_SHORT).show();
                    return;
                }
                getPrefs().edit().putString(KEY_SERVER_URL, nextUrl).apply();
                configCheckedThisRun = false;
                loadServerUrl(nextUrl);
                syncRemoteAppConfig();
            })
            .setNeutralButton("Reset Default", (d, w) -> {
                getPrefs().edit().putString(KEY_SERVER_URL, DEFAULT_SERVER_URL).apply();
                configCheckedThisRun = false;
                loadServerUrl(DEFAULT_SERVER_URL);
                syncRemoteAppConfig();
            })
            .setNegativeButton("Batal", null)
            .show();
    }

    public class KaidahBridge {
        @JavascriptInterface
        public void openServerSettings() {
            mainHandler.post(() -> showServerSettingsDialog());
        }

        @JavascriptInterface
        public String getAppVersion() {
            return "1.0.2";
        }
    }
}
