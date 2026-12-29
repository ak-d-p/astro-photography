package app.nightarc.field;

import static org.junit.Assert.*;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.Test;

public class OfflineBundleTest {
    @Test public void webBuildIsCurrentAndBundled() throws Exception {
        Path dist = Path.of("../../dist");
        Path bundled = Path.of("src/main/assets/public");
        try (var files = Files.walk(dist)) {
            for (Path path : files.filter(Files::isRegularFile).toList()) {
                assertArrayEquals(path.toString(), Files.readAllBytes(path), Files.readAllBytes(bundled.resolve(dist.relativize(path))));
            }
        }
        assertTrue(new String(Files.readAllBytes(bundled.resolve("index.html"))).contains("Night Arc"));
    }
}
