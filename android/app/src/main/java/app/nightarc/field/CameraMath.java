package app.nightarc.field;

import java.nio.ByteBuffer;

/** Camera arithmetic without Android classes, so that JVM tests can cover it. */
final class CameraMath {
    /** The live view stays usable at this shutter time. Longer photos use a brighter, shorter preview. */
    static final long PREVIEW_MAX_NS = 500_000_000L;

    private CameraMath() {}

    static long previewExposure(long exposureNs) {
        return Math.min(exposureNs, PREVIEW_MAX_NS);
    }

    /** Raises ISO to compensate for the shorter preview, up to the camera's limit. */
    static int previewIso(long exposureNs, int iso, int maxIso) {
        double gain = (double) exposureNs / previewExposure(exposureNs);
        return (int) Math.max(iso, Math.min(maxIso, Math.round(iso * gain)));
    }

    /** Clockwise degrees that turn a rear sensor image upright. */
    static int rotation(int sensorOrientation, int displayDegrees) {
        return ((sensorOrientation - displayDegrees) % 360 + 360) % 360;
    }

    static int exifOrientation(int degrees) {
        switch (degrees) {
            case 90: return 6;
            case 180: return 3;
            case 270: return 8;
            default: return 1;
        }
    }

    /** Adds an EXIF orientation tag directly after the JPEG start marker. */
    static byte[] withOrientation(byte[] jpeg, int orientation) {
        byte[] tag = {
            (byte) 0xFF, (byte) 0xE1, 0, 34, 'E', 'x', 'i', 'f', 0, 0,
            'I', 'I', 42, 0, 8, 0, 0, 0,
            1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, (byte) orientation, 0, 0, 0,
            0, 0, 0, 0
        };
        byte[] out = new byte[jpeg.length + tag.length];
        System.arraycopy(jpeg, 0, out, 0, 2);
        System.arraycopy(tag, 0, out, 2, tag.length);
        System.arraycopy(jpeg, 2, out, 2 + tag.length, jpeg.length - 2);
        return out;
    }

    /** Copies one image plane into out, starting at offset and writing every step bytes. */
    static void copyPlane(
        ByteBuffer plane, int rowStride, int pixelStride, int width, int height, byte[] out, int offset, int step
    ) {
        byte[] row = new byte[(width - 1) * pixelStride + 1];
        int start = plane.position();
        for (int y = 0; y < height; y++) {
            plane.position(start + y * rowStride);
            plane.get(row);
            for (int x = 0; x < width; x++, offset += step) out[offset] = row[x * pixelStride];
        }
        plane.position(start);
    }
}
