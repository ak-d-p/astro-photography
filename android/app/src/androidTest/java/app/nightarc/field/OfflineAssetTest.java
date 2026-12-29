package app.nightarc.field;

import static org.junit.Assert.*;
import android.content.Context;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class OfflineAssetTest {
    @Test public void verifyAsset() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("app.nightarc.field", context.getPackageName());
        try (var file = context.getAssets().open("public/index.html")) {
            assertTrue(file.read() != -1);
        }
    }
}
