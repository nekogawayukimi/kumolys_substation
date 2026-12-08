package app.kumolys.substation;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeWebViewClient;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Requêtes de la page vers /api et /dav (lecture vidéo, images, forme d'onde) : relayées vers
 * l'instance ouverte avec le jeton d'appareil, comme le protocole kumolys-app:// de l'app de
 * bureau. Seules les lectures (GET, HEAD) passent ici ; les envois passent par
 * KumolysNativePlugin.request, qui reçoit le corps de la requête.
 */
class InstanceWebViewClient extends BridgeWebViewClient {

    private static final String[] FORWARD = { "Range", "Accept", "If-None-Match", "If-Modified-Since", "Accept-Language" };

    InstanceWebViewClient(Bridge bridge) {
        super(bridge);
    }

    @Override
    public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        String path = url.getPath();
        String method = request.getMethod();
        String origin = InstanceAccess.origin();
        String token = InstanceAccess.token();
        if (
            origin != null &&
            token != null &&
            "localhost".equals(url.getHost()) &&
            path != null &&
            (path.startsWith("/api/") || path.startsWith("/dav/")) &&
            ("GET".equals(method) || "HEAD".equals(method))
        ) {
            try {
                return forward(origin, token, url, method, request.getRequestHeaders());
            } catch (Exception e) {
                return new WebResourceResponse("text/plain", "utf-8", 502, "Bad Gateway", new HashMap<>(), null);
            }
        }
        return super.shouldInterceptRequest(view, request);
    }

    private WebResourceResponse forward(String origin, String token, Uri url, String method, Map<String, String> in)
        throws Exception {
        String target = origin + url.getEncodedPath() + (url.getEncodedQuery() != null ? "?" + url.getEncodedQuery() : "");
        HttpURLConnection c = (HttpURLConnection) new URL(target).openConnection();
        c.setRequestMethod(method);
        c.setInstanceFollowRedirects(true);
        c.setConnectTimeout(20000);
        c.setReadTimeout(60000);
        c.setRequestProperty("Authorization", "Bearer " + token);
        for (String h : FORWARD) {
            for (Map.Entry<String, String> e : in.entrySet()) {
                if (e.getKey().equalsIgnoreCase(h)) c.setRequestProperty(h, e.getValue());
            }
        }
        int status = c.getResponseCode();
        Map<String, String> headers = new HashMap<>();
        String mime = "application/octet-stream";
        String encoding = null;
        for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
            if (e.getKey() == null || e.getValue().isEmpty()) continue;
            String k = e.getKey();
            if (k.equalsIgnoreCase("Set-Cookie") || k.equalsIgnoreCase("Content-Encoding")) continue;
            headers.put(k, e.getValue().get(0));
            if (k.equalsIgnoreCase("Content-Type")) {
                String v = e.getValue().get(0);
                String[] parts = v.split(";");
                mime = parts[0].trim();
                for (String p : parts) {
                    String t = p.trim();
                    if (t.toLowerCase().startsWith("charset=")) encoding = t.substring(8);
                }
            }
        }
        InputStream body = status >= 400 ? c.getErrorStream() : c.getInputStream();
        String reason = c.getResponseMessage();
        if (reason == null || reason.isEmpty()) reason = "OK";
        return new WebResourceResponse(mime, encoding, status, reason, headers, body);
    }
}
