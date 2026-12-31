package cn.jishiji.diary;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private OnBackPressedCallback backCallback;

    @Override
    protected void onCreate(Bundle state) {
        registerPlugin(BackupFilePlugin.class);
        super.onCreate(state);
        backCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView == null) {
                    exitApp();
                    return;
                }
                webView.evaluateJavascript(
                    "(function(){try{return window.__handleNativeBack?!!window.__handleNativeBack():false;}catch(e){return false;}})()",
                    result -> {
                        if (!"true".equals(result)) {
                            exitApp();
                        }
                    }
                );
            }
        };
        getOnBackPressedDispatcher().addCallback(this, backCallback);
    }

    private void exitApp() {
        if (backCallback != null) {
            backCallback.setEnabled(false);
        }
        getOnBackPressedDispatcher().onBackPressed();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (backCallback != null) {
            backCallback.setEnabled(true);
        }
    }
}
