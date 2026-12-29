package app.nightarc.field;

import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

/**
 * RAW originals in app-private storage. Each photo has a .dng (when the camera has RAW), a .json
 * with the capture settings, and a .jpg until the web app confirms that it saved the JPEG.
 * The .jpg gets its final name last. If it exists, the other files of that photo are complete.
 */
final class CaptureFiles {
    static final String FOLDER = "night-arc-originals";
    private static final String PART = ".part";

    interface Writer {
        void write(OutputStream out) throws IOException;
    }

    private final File dir;

    CaptureFiles(File dir) {
        this.dir = dir;
        for (File file : list()) if (file.getName().endsWith(PART)) file.delete();
    }

    static String newName(long time) {
        return time + "-" + UUID.randomUUID().toString().substring(0, 8);
    }

    File raw(String name) {
        return file(name, ".dng");
    }

    File jpeg(String name) {
        return file(name, ".jpg");
    }

    File details(String name) {
        return file(name, ".json");
    }

    long freeBytes() {
        dir.mkdirs();
        return dir.getUsableSpace();
    }

    /** Saves all files of one photo, or none of them. */
    void save(String name, Writer raw, Writer jpeg, String details) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Cannot create the photo folder.");
        try {
            write(details(name), out -> out.write(details.getBytes(StandardCharsets.UTF_8)));
            if (raw != null) write(raw(name), raw);
            write(jpeg(name), jpeg);
            finish(details(name));
            if (raw != null) finish(raw(name));
            finish(jpeg(name));
        } catch (IOException | RuntimeException error) {
            remove(name);
            throw error;
        }
    }

    /** Photos that native code saved but the web app has not confirmed, oldest first. */
    List<String> pending() {
        List<String> names = new ArrayList<>();
        for (File file : list()) {
            String name = file.getName();
            if (name.endsWith(".jpg")) names.add(name.substring(0, name.length() - 4));
        }
        Collections.sort(names);
        return names;
    }

    /** The web app has the JPEG in its own storage. Keep the RAW file and its settings. */
    void commit(String name) throws IOException {
        File file = jpeg(name);
        if (file.exists() && !file.delete()) throw new IOException("Cannot remove the temporary JPEG.");
    }

    void remove(String name) {
        // The JPEG goes first, so an interrupted removal cannot restore a photo without its RAW file.
        for (File file : new File[] { jpeg(name), raw(name), details(name) }) {
            file.delete();
            part(file).delete();
        }
    }

    void clear() throws IOException {
        for (String name : pending()) jpeg(name).delete();
        for (File file : list()) {
            if (!file.delete() && file.exists()) throw new IOException("Cannot delete all RAW photos. Try again.");
        }
    }

    private File file(String name, String extension) {
        if (name == null || !name.matches("[A-Za-z0-9-]{1,64}")) {
            throw new IllegalArgumentException("Unknown photo name.");
        }
        return new File(dir, name + extension);
    }

    private static File part(File file) {
        return new File(file.getPath() + PART);
    }

    private static void write(File file, Writer writer) throws IOException {
        try (FileOutputStream out = new FileOutputStream(part(file))) {
            OutputStream buffered = new BufferedOutputStream(out, 1 << 18);
            writer.write(buffered);
            buffered.flush();
            out.getFD().sync();
        }
    }

    private static void finish(File file) throws IOException {
        if (!part(file).renameTo(file)) throw new IOException("Cannot save the photo.");
    }

    private File[] list() {
        File[] files = dir.listFiles();
        return files == null ? new File[0] : files;
    }
}
