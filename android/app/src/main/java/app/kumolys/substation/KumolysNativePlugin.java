package app.kumolys.substation;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Partie native de Kumolys Substation pour Android (voir src/mobile/native.ts) :
 * fichiers choisis par la personne (sélecteur d'Android, accès gardé entre deux lancements),
 * jetons chiffrés par l'Android Keystore, connexion OIDC avec retour sur 127.0.0.1 (RFC 8252)
 * et appels à l'instance sans CORS.
 */
@CapacitorPlugin(name = "KumolysNative")
public class KumolysNativePlugin extends Plugin {

    private static final String KEY_ALIAS = "kumolys-substation-tokens";
    private static final int MAX_DOCUMENT = 64 * 1024 * 1024;

    private ServerSocket loopback;
    private String loopbackHtml = "";

    // ---------- Appareil ----------

    @PluginMethod
    public void deviceInfo(PluginCall call) {
        JSObject r = new JSObject();
        String model = Build.MODEL.startsWith(Build.MANUFACTURER) ? Build.MODEL : Build.MANUFACTURER + " " + Build.MODEL;
        r.put("name", model);
        r.put("os", "Android " + Build.VERSION.RELEASE);
        call.resolve(r);
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
            call.reject("Adresse refusée.");
            return;
        }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        i.addCategory(Intent.CATEGORY_BROWSABLE);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getActivity().startActivity(i);
        call.resolve();
    }

    // ---------- Fichiers ----------

    @PluginMethod
    public void pickDocument(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("*/*");
        startActivityForResult(call, i, "picked");
    }

    @ActivityCallback
    private void picked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri uri = result.getData().getData();
        keepAccess(uri);
        try {
            JSObject r = new JSObject();
            r.put("document", readDoc(uri));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Lecture impossible : " + e.getMessage());
        }
    }

    @PluginMethod
    public void readDocument(PluginCall call) {
        try {
            call.resolve(readDoc(Uri.parse(call.getString("uri", ""))));
        } catch (Exception e) {
            call.reject("Lecture impossible : " + e.getMessage());
        }
    }

    @PluginMethod
    public void writeDocument(PluginCall call) {
        try {
            Uri uri = Uri.parse(call.getString("uri", ""));
            byte[] data = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IllegalStateException("fichier fermé");
                out.write(data);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Enregistrement impossible : " + e.getMessage());
        }
    }

    @PluginMethod
    public void createDocument(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType(call.getString("mime", "application/octet-stream"));
        i.putExtra(Intent.EXTRA_TITLE, call.getString("name", "Sans titre.ass"));
        startActivityForResult(call, i, "created");
    }

    @ActivityCallback
    private void created(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.resolve(new JSObject());
            return;
        }
        Uri uri = result.getData().getData();
        keepAccess(uri);
        try {
            byte[] data = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
            try (OutputStream out = getContext().getContentResolver().openOutputStream(uri, "wt")) {
                if (out == null) throw new IllegalStateException("fichier fermé");
                out.write(data);
            }
            JSObject doc = new JSObject();
            doc.put("uri", uri.toString());
            doc.put("name", displayName(uri));
            JSObject r = new JSObject();
            r.put("document", doc);
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Enregistrement impossible : " + e.getMessage());
        }
    }

    private void keepAccess(Uri uri) {
        try {
            getContext()
                .getContentResolver()
                .takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
        } catch (SecurityException e) {
            // Fournisseur sans accès durable (lecture seule) : l'accès vaut pour ce lancement.
        }
    }

    private String displayName(Uri uri) {
        try (Cursor c = getContext().getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {}
        String last = uri.getLastPathSegment();
        return last != null ? last : "Sans titre";
    }

    private JSObject readDoc(Uri uri) throws Exception {
        ContentResolver cr = getContext().getContentResolver();
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        try (InputStream in = cr.openInputStream(uri)) {
            if (in == null) throw new IllegalStateException("fichier introuvable");
            byte[] chunk = new byte[65536];
            int n;
            while ((n = in.read(chunk)) > 0) {
                buf.write(chunk, 0, n);
                if (buf.size() > MAX_DOCUMENT) throw new IllegalStateException("fichier trop gros");
            }
        }
        JSObject r = new JSObject();
        r.put("uri", uri.toString());
        r.put("name", displayName(uri));
        r.put("data", Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP));
        return r;
    }

    // ---------- Trousseau (Android Keystore) ----------

    private SecretKey key() throws Exception {
        KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
        ks.load(null);
        if (ks.containsAlias(KEY_ALIAS)) return ((KeyStore.SecretKeyEntry) ks.getEntry(KEY_ALIAS, null)).getSecretKey();
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        gen.init(
            new KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        );
        return gen.generateKey();
    }

    @PluginMethod
    public void encrypt(PluginCall call) {
        try {
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = c.getIV();
            byte[] sealed = c.doFinal(call.getString("text", "").getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[1 + iv.length + sealed.length];
            out[0] = (byte) iv.length;
            System.arraycopy(iv, 0, out, 1, iv.length);
            System.arraycopy(sealed, 0, out, 1 + iv.length, sealed.length);
            JSObject r = new JSObject();
            r.put("data", Base64.encodeToString(out, Base64.NO_WRAP));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Trousseau indisponible : impossible de garder la connexion en sûreté.");
        }
    }

    @PluginMethod
    public void decrypt(PluginCall call) {
        try {
            byte[] in = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
            int ivLen = in[0];
            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, in, 1, ivLen));
            byte[] plain = c.doFinal(in, 1 + ivLen, in.length - 1 - ivLen);
            JSObject r = new JSObject();
            r.put("text", new String(plain, StandardCharsets.UTF_8));
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Jeton illisible : reconnectez l’instance.");
        }
    }

    // ---------- Connexion OIDC (retour sur 127.0.0.1) ----------

    @PluginMethod
    public void startLoopback(PluginCall call) {
        stopServer();
        try {
            loopback = new ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"));
            loopbackHtml = call.getString("html", "");
            JSObject r = new JSObject();
            r.put("port", loopback.getLocalPort());
            call.resolve(r);
        } catch (Exception e) {
            call.reject("Connexion impossible : " + e.getMessage());
        }
    }

    @PluginMethod(returnType = PluginMethod.RETURN_PROMISE)
    public void waitLoopback(PluginCall call) {
        final ServerSocket server = loopback;
        if (server == null) {
            call.reject("Connexion annulée.");
            return;
        }
        call.setKeepAlive(true);
        new Thread(() -> {
            try {
                while (!server.isClosed()) {
                    try (Socket s = server.accept()) {
                        s.setSoTimeout(10000);
                        String line = readLine(s.getInputStream());
                        // « GET /callback?code=…&state=… HTTP/1.1 »
                        String[] parts = line.split(" ");
                        String target = parts.length > 1 ? parts[1] : "";
                        boolean callback = target.startsWith("/callback?");
                        byte[] body = (callback ? loopbackHtml : "").getBytes(StandardCharsets.UTF_8);
                        String head =
                            (callback ? "HTTP/1.1 200 OK" : "HTTP/1.1 404 Not Found") +
                            "\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\n" +
                            "Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n" +
                            "Content-Length: " +
                            body.length +
                            "\r\nConnection: close\r\n\r\n";
                        OutputStream out = s.getOutputStream();
                        out.write(head.getBytes(StandardCharsets.UTF_8));
                        out.write(body);
                        out.flush();
                        if (!callback) continue;
                        JSObject r = new JSObject();
                        r.put("query", target.substring("/callback?".length()));
                        call.setKeepAlive(false);
                        call.resolve(r);
                        bringToFront();
                        return;
                    } catch (java.net.SocketTimeoutException ignored) {}
                }
            } catch (Exception e) {
                // Serveur fermé (annulation) : la promesse est rejetée ci-dessous.
            }
            call.setKeepAlive(false);
            call.reject("Connexion annulée.");
        })
            .start();
    }

    private static String readLine(InputStream in) throws Exception {
        StringBuilder sb = new StringBuilder();
        int b;
        while ((b = in.read()) != -1 && b != '\n' && sb.length() < 8192) if (b != '\r') sb.append((char) b);
        return sb.toString();
    }

    private void bringToFront() {
        Activity a = getActivity();
        if (a == null) return;
        Intent i = new Intent(a, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        try {
            a.startActivity(i);
        } catch (Exception ignored) {
            // Android peut refuser depuis l'arrière-plan : le bouton de la page ramène à l'app.
        }
    }

    @PluginMethod
    public void stopLoopback(PluginCall call) {
        stopServer();
        call.resolve();
    }

    private void stopServer() {
        try {
            if (loopback != null) loopback.close();
        } catch (Exception ignored) {}
        loopback = null;
    }

    // ---------- Appels à l'instance ----------

    @PluginMethod
    public void request(PluginCall call) {
        final String url = call.getString("url", "");
        if (!(url.startsWith("https://") || url.startsWith("http://localhost") || url.startsWith("http://127.0.0.1"))) {
            call.reject("Adresse refusée.");
            return;
        }
        getBridge()
            .execute(() -> {
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setRequestMethod(call.getString("method", "GET"));
                    c.setConnectTimeout(20000);
                    c.setReadTimeout(60000);
                    c.setInstanceFollowRedirects(false);
                    JSObject headers = call.getObject("headers", new JSObject());
                    for (Iterator<String> it = headers.keys(); it.hasNext(); ) {
                        String k = it.next();
                        if (k.equalsIgnoreCase("cookie") || k.equalsIgnoreCase("origin") || k.equalsIgnoreCase("host")) continue;
                        c.setRequestProperty(k, headers.getString(k));
                    }
                    String body = call.getString("body");
                    if (body != null) {
                        byte[] data = Base64.decode(body, Base64.NO_WRAP);
                        c.setDoOutput(true);
                        c.setFixedLengthStreamingMode(data.length);
                        try (OutputStream out = c.getOutputStream()) {
                            out.write(data);
                        }
                    }
                    int status = c.getResponseCode();
                    JSObject outHeaders = new JSObject();
                    for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                        if (e.getKey() == null || e.getValue().isEmpty()) continue;
                        if (e.getKey().equalsIgnoreCase("set-cookie")) continue;
                        outHeaders.put(e.getKey().toLowerCase(), e.getValue().get(0));
                    }
                    ByteArrayOutputStream buf = new ByteArrayOutputStream();
                    InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                    if (in != null) {
                        try (InputStream s = in) {
                            byte[] chunk = new byte[65536];
                            int n;
                            while ((n = s.read(chunk)) > 0) buf.write(chunk, 0, n);
                        }
                    }
                    JSObject r = new JSObject();
                    r.put("status", status);
                    r.put("headers", outHeaders);
                    r.put("body", Base64.encodeToString(buf.toByteArray(), Base64.NO_WRAP));
                    call.resolve(r);
                } catch (javax.net.ssl.SSLException e) {
                    call.reject("certificate: " + e.getMessage());
                } catch (Exception e) {
                    call.reject("Instance injoignable : " + e.getMessage());
                } finally {
                    if (c != null) c.disconnect();
                }
            });
    }

    @PluginMethod
    public void setInstance(PluginCall call) {
        String origin = call.getString("origin");
        String token = call.getString("token");
        if (origin != null && !origin.startsWith("https://") && !origin.startsWith("http://localhost") && !origin.startsWith("http://127.0.0.1")) {
            call.reject("Adresse refusée.");
            return;
        }
        InstanceAccess.set(origin, token);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        stopServer();
    }
}
