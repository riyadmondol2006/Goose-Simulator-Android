package com.riyadmondol2006.goosesimulator;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.activity.result.ActivityResult;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

// Updates from the project's GitHub releases. Every release has a version.json (see .github/workflows/release.yml) that says
// how new it is, and the size and SHA-256 of its APK. The addresses are fixed in here, so the game's page cannot make the app
// download anything else, and Android only installs an update that was signed with the same key as this app.
@CapacitorPlugin(name = "Updater")
public class UpdaterPlugin extends Plugin {

    private static final int TIMEOUT = 15000;
    private static final long MAX_APK = 200L * 1024 * 1024;

    private boolean downloading = false;

    @PluginMethod
    public void check(PluginCall call) {
        new Thread(() -> {
            try {
                JSObject latest = latest();
                JSObject result = new JSObject();
                result.put("available", latest.getLong("versionCode") > installedCode());
                result.put("versionName", latest.getString("versionName"));
                result.put("size", latest.getLong("size"));
                result.put("notes", latest.getString("notes", ""));
                call.resolve(result);
            } catch (Exception error) {
                call.reject("check", error);
            }
        }).start();
    }

    // Downloads the newest APK (with "progress" events, 0..1) and checks that it is complete, really this app, and newer.
    @PluginMethod
    public void download(PluginCall call) {
        synchronized (this) {
            if (downloading) {
                call.reject("busy");
                return;
            }
            downloading = true;
        }
        new Thread(() -> {
            try {
                fetchApk(latest());
                call.resolve();
            } catch (Exception error) {
                apk().delete();
                call.reject("download", error);
            } finally {
                synchronized (this) {
                    downloading = false;
                }
            }
        }).start();
    }

    // Opens Android's installer. The first time, Android wants the player to allow this app to install updates.
    @PluginMethod
    public void install(PluginCall call) {
        if (!apk().exists()) {
            call.reject("missing");
        } else if (mayInstall()) {
            openInstaller(call);
        } else {
            Uri app = Uri.parse("package:" + getContext().getPackageName());
            startActivityForResult(call, new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, app), "allowed");
        }
    }

    @ActivityCallback
    private void allowed(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (mayInstall()) openInstaller(call);
        else call.reject("permission");
    }

    private boolean mayInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void openInstaller(PluginCall call) {
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk());
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(uri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("install", error);
        }
    }

    // ---------- Internals ----------

    private File apk() {
        return new File(new File(getContext().getCacheDir(), "updates"), "update.apk");
    }

    private long installedCode() throws PackageManager.NameNotFoundException {
        PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
        return PackageInfoCompat.getLongVersionCode(info);
    }

    private JSObject latest() throws Exception {
        HttpURLConnection connection = open(BuildConfig.UPDATE_URL + "version.json");
        try (InputStream in = connection.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            copy(in, out, 64 * 1024, null, 0);
            return new JSObject(out.toString(StandardCharsets.UTF_8.name()));
        } finally {
            connection.disconnect();
        }
    }

    private HttpURLConnection open(String address) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(address).openConnection();
        connection.setConnectTimeout(TIMEOUT);
        connection.setReadTimeout(TIMEOUT);
        connection.setUseCaches(false);
        connection.setRequestProperty("User-Agent", "goose-simulator-android");
        if (connection.getResponseCode() != 200) throw new IOException("HTTP " + connection.getResponseCode());
        return connection;
    }

    private void fetchApk(JSObject latest) throws Exception {
        File file = apk();
        file.getParentFile().mkdirs();
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        HttpURLConnection connection = open(BuildConfig.UPDATE_URL + "Goose-Simulator.apk");
        try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(file)) {
            copy(in, out, MAX_APK, digest, latest.getLong("size"));
        } finally {
            connection.disconnect();
        }
        StringBuilder hash = new StringBuilder();
        for (byte b : digest.digest()) hash.append(String.format(Locale.ROOT, "%02x", b));
        if (!hash.toString().equalsIgnoreCase(latest.getString("sha256"))) throw new IOException("The file is damaged");

        PackageInfo info = getContext().getPackageManager().getPackageArchiveInfo(file.getPath(), 0);
        if (info == null || !getContext().getPackageName().equals(info.packageName)) throw new IOException("Not this app");
        if (PackageInfoCompat.getLongVersionCode(info) <= installedCode()) throw new IOException("Not newer");
    }

    private void copy(InputStream in, OutputStream out, long limit, MessageDigest digest, long expected) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        long total = 0;
        int shown = -1;
        for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
            total += n;
            if (total > limit) throw new IOException("Too big");
            out.write(buffer, 0, n);
            if (digest == null) continue;
            digest.update(buffer, 0, n);
            int percent = expected > 0 ? (int) Math.min(100, (total * 100) / expected) : 0;
            if (percent == shown) continue;
            shown = percent;
            JSObject progress = new JSObject();
            progress.put("done", percent / 100.0);
            notifyListeners("progress", progress);
        }
    }
}
