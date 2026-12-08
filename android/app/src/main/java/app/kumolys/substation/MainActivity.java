package app.kumolys.substation;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

/**
 * Kumolys Substation pour Android : la page de l'app (Capacitor), sa partie native
 * (KumolysNativePlugin) et le relais des requêtes de la page vers l'instance ouverte
 * (InstanceWebViewClient : vidéo, images, forme d'onde avec le jeton d'appareil).
 */
public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(KumolysNativePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        if (bridge != null) bridge.setWebViewClient(new InstanceWebViewClient(bridge));
    }
}
