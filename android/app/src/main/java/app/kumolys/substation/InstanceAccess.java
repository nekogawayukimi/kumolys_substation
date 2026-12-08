package app.kumolys.substation;

/**
 * Instance de la page ouverte et son jeton d'appareil, gardés en mémoire seulement (le jeton est
 * enregistré chiffré par l'Android Keystore, voir KumolysNativePlugin.encrypt).
 */
final class InstanceAccess {

    private static String origin;
    private static String token;

    private InstanceAccess() {}

    static synchronized void set(String o, String t) {
        origin = o;
        token = t;
    }

    static synchronized String origin() {
        return origin;
    }

    static synchronized String token() {
        return token;
    }
}
