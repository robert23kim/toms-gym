package com.tomsgym.app;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // Capacitor's file chooser launches ACTION_VIDEO_CAPTURE through its private launcher, which
    // lands here; WebView only reports that capture is on, not capture="user", so every
    // in-app video capture asks for the front camera.
    @Override
    public void startActivityForResult(Intent intent, int requestCode, Bundle options) {
        FrontCameraHints.apply(intent);
        super.startActivityForResult(intent, requestCode, options);
    }
}
