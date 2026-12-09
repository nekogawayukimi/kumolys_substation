package li.kumolys.grammar;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Executors;
import org.languagetool.JLanguageTool;
import org.languagetool.Language;
import org.languagetool.Languages;
import org.languagetool.rules.Rule;
import org.languagetool.rules.RuleMatch;

/**
 * Correcteur de Kumolys Substation : serveur HTTP local (127.0.0.1 seulement) autour de
 * LanguageTool. Lancé par Kumolys (serveur) ou par l'app de bureau comme processus enfant.
 *
 * <p>Arguments : port (0 = choisi par le système). Variable KUMOLYS_GRAMMAR_TOKEN : jeton exigé
 * dans l'en-tête X-Kumolys-Token (les autres comptes de la machine ne peuvent pas s'en servir).
 * Écrit « READY port » sur la sortie standard une fois à l'écoute.
 *
 * <p>POST /check {"language":"fr-FR","texts":["…"],"picky":false,"disabledRules":[],
 * "disabledCategories":[]} → {"results":[[{offset,length,message,shortMessage,ruleId,
 * ruleDescription,categoryId,categoryName,issueType,replacements:[…]}]]}. GET /health → ok.
 */
public final class Main {
  private static final ObjectMapper JSON = new ObjectMapper();
  private static final int MAX_TEXTS = 5000;
  private static final int MAX_CHARS = 400_000;
  private static final int MAX_REPLACEMENTS = 6;

  /** Un JLanguageTool par fil et par langue (la classe n'est pas sûre entre fils). */
  private static final ThreadLocal<Map<String, JLanguageTool>> TOOLS =
      ThreadLocal.withInitial(HashMap::new);

  private Main() {}

  public static void main(String[] args) throws Exception {
    int port = args.length > 0 ? Integer.parseInt(args[0]) : 0;
    String token = System.getenv("KUMOLYS_GRAMMAR_TOKEN");
    if (token == null || token.isEmpty()) {
      System.err.println("KUMOLYS_GRAMMAR_TOKEN manquant");
      System.exit(2);
    }
    byte[] expected = token.getBytes(StandardCharsets.UTF_8);
    HttpServer server =
        HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), port), 32);
    int threads = Math.max(1, Math.min(4, Runtime.getRuntime().availableProcessors()));
    server.setExecutor(Executors.newFixedThreadPool(threads));
    server.createContext(
        "/",
        ex -> {
          try {
            String given = ex.getRequestHeaders().getFirst("X-Kumolys-Token");
            if (given == null
                || !MessageDigest.isEqual(expected, given.getBytes(StandardCharsets.UTF_8))) {
              send(ex, 401, "{\"error\":\"token\"}");
              return;
            }
            String path = ex.getRequestURI().getPath();
            if ("GET".equals(ex.getRequestMethod()) && "/health".equals(path)) {
              send(ex, 200, "{\"ok\":true}");
            } else if ("POST".equals(ex.getRequestMethod()) && "/check".equals(path)) {
              send(ex, 200, JSON.writeValueAsString(check(readBody(ex.getRequestBody()))));
            } else {
              send(ex, 404, "{\"error\":\"not found\"}");
            }
          } catch (IllegalArgumentException e) {
            send(ex, 400, JSON.writeValueAsString(Map.of("error", String.valueOf(e.getMessage()))));
          } catch (Exception e) {
            e.printStackTrace();
            send(ex, 500, "{\"error\":\"internal\"}");
          } finally {
            ex.close();
          }
        });
    server.start();
    System.out.println("READY " + server.getAddress().getPort());
    System.out.flush();
  }

  private static JsonNode readBody(InputStream in) throws IOException {
    byte[] data = in.readNBytes(MAX_CHARS * 4 + 65_536);
    if (in.read() != -1) throw new IllegalArgumentException("body too large");
    return JSON.readTree(data);
  }

  private static ObjectNode check(JsonNode req) throws IOException {
    String code = req.path("language").asText("");
    Language lang;
    try {
      lang = Languages.getLanguageForShortCode(code);
    } catch (IllegalArgumentException e) {
      throw new IllegalArgumentException("unsupported language: " + code);
    }
    JsonNode texts = req.path("texts");
    if (!texts.isArray() || texts.size() > MAX_TEXTS) {
      throw new IllegalArgumentException("texts must be an array of at most " + MAX_TEXTS);
    }
    boolean picky = req.path("picky").asBoolean(false);
    Set<String> disabledRules = strings(req.path("disabledRules"));
    Set<String> disabledCategories = strings(req.path("disabledCategories"));
    JLanguageTool.Level level = picky ? JLanguageTool.Level.PICKY : JLanguageTool.Level.DEFAULT;
    JLanguageTool lt =
        TOOLS.get().computeIfAbsent(lang.getShortCodeWithCountryAndVariant(), k -> new JLanguageTool(lang));

    ObjectNode out = JSON.createObjectNode();
    ArrayNode results = out.putArray("results");
    int total = 0;
    for (JsonNode t : texts) {
      String text = t.asText("");
      total += text.length();
      if (total > MAX_CHARS) throw new IllegalArgumentException("too much text");
      ArrayNode matches = results.addArray();
      if (text.isBlank()) continue;
      for (RuleMatch m : lt.check(text, level)) {
        Rule rule = m.getRule();
        String categoryId = rule.getCategory().getId().toString();
        if (disabledRules.contains(rule.getId()) || disabledCategories.contains(categoryId)) {
          continue;
        }
        ObjectNode o = matches.addObject();
        o.put("offset", m.getFromPos());
        o.put("length", m.getToPos() - m.getFromPos());
        o.put("message", clean(m.getMessage()));
        o.put("shortMessage", clean(m.getShortMessage()));
        o.put("ruleId", rule.getId());
        o.put("ruleDescription", rule.getDescription());
        o.put("categoryId", categoryId);
        o.put("categoryName", rule.getCategory().getName());
        o.put("issueType", rule.getLocQualityIssueType().toString());
        if (rule.getUrl() != null) o.put("url", rule.getUrl().toString());
        ArrayNode reps = o.putArray("replacements");
        List<String> values = m.getSuggestedReplacements();
        for (int i = 0; i < values.size() && i < MAX_REPLACEMENTS; i++) reps.add(values.get(i));
      }
    }
    return out;
  }

  private static Set<String> strings(JsonNode n) {
    Set<String> out = new HashSet<>();
    if (n.isArray()) n.forEach(v -> out.add(v.asText()));
    return out;
  }

  /** Les messages de LanguageTool balisent les suggestions avec <suggestion>…</suggestion>. */
  private static String clean(String s) {
    if (s == null) return "";
    return s.replace("<suggestion>", "« ").replace("</suggestion>", " »");
  }

  private static void send(HttpExchange ex, int status, String body) throws IOException {
    byte[] data = body.getBytes(StandardCharsets.UTF_8);
    ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
    ex.sendResponseHeaders(status, data.length);
    try (OutputStream os = ex.getResponseBody()) {
      os.write(data);
    }
  }

}
