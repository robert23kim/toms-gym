package com.tomsgym.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class FrontCameraHintsTest {

    @Test
    public void appliesToVideoCaptureOnly() {
        assertTrue(FrontCameraHints.appliesTo("android.media.action.VIDEO_CAPTURE"));
        assertFalse(FrontCameraHints.appliesTo("android.media.action.IMAGE_CAPTURE"));
        assertFalse(FrontCameraHints.appliesTo("android.intent.action.GET_CONTENT"));
        assertFalse(FrontCameraHints.appliesTo(null));
    }

    @Test
    public void usesTheFrontCameraExtraNames() {
        assertEquals("android.intent.extras.CAMERA_FACING", FrontCameraHints.EXTRA_CAMERA_FACING);
        assertEquals("android.intent.extras.LENS_FACING_FRONT", FrontCameraHints.EXTRA_LENS_FACING_FRONT);
        assertEquals("android.intent.extra.USE_FRONT_CAMERA", FrontCameraHints.EXTRA_USE_FRONT_CAMERA);
        assertEquals(1, FrontCameraHints.CAMERA_FACING_FRONT);
    }
}
