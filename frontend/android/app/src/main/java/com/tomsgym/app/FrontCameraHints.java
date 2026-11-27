package com.tomsgym.app;

import android.content.Intent;
import android.provider.MediaStore;

/**
 * Front-camera extras for the video-capture intent the WebView file chooser fires.
 * These are hints: each camera app decides whether to honour them.
 */
final class FrontCameraHints {

    static final String EXTRA_CAMERA_FACING = "android.intent.extras.CAMERA_FACING";
    static final String EXTRA_LENS_FACING_FRONT = "android.intent.extras.LENS_FACING_FRONT";
    static final String EXTRA_USE_FRONT_CAMERA = "android.intent.extra.USE_FRONT_CAMERA";
    static final int CAMERA_FACING_FRONT = 1;

    private FrontCameraHints() {}

    static boolean appliesTo(String action) {
        return MediaStore.ACTION_VIDEO_CAPTURE.equals(action);
    }

    static void apply(Intent intent) {
        if (intent == null || !appliesTo(intent.getAction())) return;
        intent.putExtra(EXTRA_CAMERA_FACING, CAMERA_FACING_FRONT);
        intent.putExtra(EXTRA_LENS_FACING_FRONT, 1);
        intent.putExtra(EXTRA_USE_FRONT_CAMERA, true);
    }
}
