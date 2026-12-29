package app.nightarc.field;

import static org.junit.Assert.*;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.List;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class CaptureFilesTest {
    @Rule public TemporaryFolder folder = new TemporaryFolder();
    private File dir;
    private CaptureFiles files;

    @Before public void open() {
        dir = new File(folder.getRoot(), CaptureFiles.FOLDER);
        files = new CaptureFiles(dir);
    }

    private void save(String name) throws IOException {
        files.save(name, out -> out.write(new byte[] { 1, 2, 3 }), out -> out.write(9), "{\"iso\":800}");
    }

    @Test public void savesEveryFileAndKeepsRawAfterCommit() throws IOException {
        save("2-b");
        save("1-a");
        assertEquals(List.of("1-a", "2-b"), files.pending());
        assertArrayEquals(new byte[] { 1, 2, 3 }, Files.readAllBytes(files.raw("1-a").toPath()));
        files.commit("1-a");
        files.commit("1-a");
        assertEquals(List.of("2-b"), files.pending());
        assertTrue(files.raw("1-a").isFile());
        assertEquals("{\"iso\":800}", new String(Files.readAllBytes(files.details("1-a").toPath())));
        files.clear();
        assertEquals(0, dir.list().length);
    }

    @Test public void failedWriteLeavesNothingBehind() throws IOException {
        save("1-a");
        assertThrows(IOException.class, () -> files.save("2-b", out -> out.write(1), out -> {
            throw new IOException("full");
        }, "{}"));
        assertEquals(List.of("1-a"), files.pending());
        assertEquals(3, dir.list().length);
    }

    @Test public void interruptedWriteIsNeverRestored() throws IOException {
        save("1-a");
        try (FileOutputStream out = new FileOutputStream(new File(dir, "2-b.dng.part"))) {
            out.write(1);
        }
        CaptureFiles reopened = new CaptureFiles(dir);
        assertEquals(List.of("1-a"), reopened.pending());
        assertFalse(reopened.raw("2-b").exists());
        assertEquals(3, dir.list().length);
    }

    @Test public void namesCannotLeaveTheFolder() {
        for (String name : new String[] { "../x", "a/b", "", null, "a.dng" }) {
            assertThrows(IllegalArgumentException.class, () -> files.remove(name));
        }
        assertTrue(CaptureFiles.newName(5).matches("5-[0-9a-f]{8}"));
    }
}
