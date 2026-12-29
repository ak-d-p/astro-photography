package app.nightarc.field;

import static org.junit.Assert.*;
import java.nio.ByteBuffer;
import org.junit.Test;

public class CameraMathTest {
    @Test public void previewIsShorterAndBrighterWithinTheIsoLimit() {
        assertEquals(500_000_000L, CameraMath.previewExposure(4_000_000_000L));
        assertEquals(1_000_000L, CameraMath.previewExposure(1_000_000L));
        assertEquals(3200, CameraMath.previewIso(4_000_000_000L, 400, 6400));
        assertEquals(1600, CameraMath.previewIso(4_000_000_000L, 400, 1600));
        assertEquals(400, CameraMath.previewIso(1_000_000L, 400, 1600));
    }

    @Test public void rotationMatchesDisplay() {
        assertEquals(90, CameraMath.rotation(90, 0));
        assertEquals(0, CameraMath.rotation(90, 90));
        assertEquals(180, CameraMath.rotation(90, 270));
        assertEquals(6, CameraMath.exifOrientation(90));
        assertEquals(1, CameraMath.exifOrientation(0));
    }

    @Test public void orientationTagKeepsTheJpegData() {
        byte[] out = CameraMath.withOrientation(new byte[] { (byte) 0xFF, (byte) 0xD8, 7, 8 }, 6);
        assertEquals((byte) 0xE1, out[3]);
        // The segment length covers everything from the length field to the JPEG data.
        assertEquals(out.length - 2 - 2 - 2, (out[4] << 8) + out[5]);
        assertEquals(6, out[2 + 28]);
        assertEquals(7, out[out.length - 2]);
        assertEquals(8, out[out.length - 1]);
    }

    @Test public void planeCopySkipsPadding() {
        ByteBuffer plane = ByteBuffer.wrap(new byte[] { 1, 0, 2, 0, 99, 3, 0, 4 });
        byte[] out = new byte[8];
        CameraMath.copyPlane(plane, 5, 2, 2, 2, out, 1, 2);
        assertArrayEquals(new byte[] { 0, 1, 0, 2, 0, 3, 0, 4 }, out);
    }
}
