package __PACKAGE__;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.widget.Toast;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Opens UPI apps (GPay, PhonePe, Paytm, BHIM, …) from Razorpay checkout.
 *
 * Inside the app, Razorpay (with webview_intent: true) asks the page to
 * open links such as  upi://pay?…  or  intent://pay?…#Intent;scheme=upi;
 * package=…;end . A WebView cannot open those by itself, so this plugin
 * hands every non-web link to Android. "intent://" links are parsed the
 * Chrome way; if the named app is missing, the browser_fallback_url (or a
 * generic upi:// link) is tried instead.
 *
 * Copied into the generated android/ project by scripts/patch-android.mjs.
 */
@CapacitorPlugin(name = "UpiIntent")
public class UpiIntentPlugin extends Plugin {

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        if (url == null || url.getScheme() == null) return null;
        String scheme = url.getScheme().toLowerCase();
        switch (scheme) {
            case "http":
            case "https":
            case "data":
            case "blob":
            case "file":
            case "about":
            case "javascript":
            case "content":
                return null; // Capacitor's normal handling
            default:
                break;
        }
        openOutside(url.toString(), scheme);
        return true;
    }

    private void openOutside(String raw, String scheme) {
        try {
            Intent intent;
            if ("intent".equals(scheme)) {
                intent = Intent.parseUri(raw, Intent.URI_INTENT_SCHEME);
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.setComponent(null);
                intent.setSelector(null);
                try {
                    getActivity().startActivity(intent);
                    return;
                } catch (ActivityNotFoundException missing) {
                    String fallback = intent.getStringExtra("browser_fallback_url");
                    if (fallback != null && !fallback.isEmpty()) {
                        getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(fallback)));
                        return;
                    }
                    // The named UPI app isn't installed: let any UPI app take it.
                    Uri data = intent.getData();
                    if (data != null && "upi".equalsIgnoreCase(data.getScheme())) {
                        getActivity().startActivity(new Intent(Intent.ACTION_VIEW, data));
                        return;
                    }
                    throw missing;
                }
            }
            intent = new Intent(Intent.ACTION_VIEW, Uri.parse(raw));
            intent.addCategory(Intent.CATEGORY_BROWSABLE);
            getActivity().startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Logger.warn("UpiIntent", "No app for " + scheme + " link");
            String msg = ("upi".equals(scheme) || "intent".equals(scheme))
                ? "No UPI app found on this phone. Install GPay, PhonePe or Paytm, or choose another payment method."
                : "No app on this phone can open this link.";
            getActivity().runOnUiThread(() -> Toast.makeText(getContext(), msg, Toast.LENGTH_LONG).show());
        } catch (Exception e) {
            Logger.error("UpiIntent", "Could not open " + scheme + " link", e);
        }
    }
}
