package app.nightarc.field;

import static org.junit.Assert.*;

import android.Manifest;
import android.content.Context;
import android.graphics.BitmapFactory;
import android.hardware.camera2.CameraManager;
import android.util.Log;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.RandomAccessFile;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.After;
import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Runs the real Camera2 code. On an emulator this proves the session flow and file formats only.
 * It says nothing about noise, focus or exposure limits of a phone.
 */
@RunWith(AndroidJUnit4.class)
public class NightCameraTest {
    private static final String TAG = "NightCameraTest";
    private Context context;
    private CameraManager manager;
    private File dir;
    private CaptureFiles files;

    @Before public void prepare() {
        context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        InstrumentationRegistry.getInstrumentation().getUiAutomation()
            .grantRuntimePermission(context.getPackageName(), Manifest.permission.CAMERA);
        manager = (CameraManager) context.getSystemService(Context.CAMERA_SERVICE);
        dir = new File(context.getCacheDir(), "camera-test");
        files = new CaptureFiles(dir);
    }

    @After public void clean() throws Exception {
        files.clear();
    }

    /** Waits for one asynchronous answer. A failure arrives as an exception. */
    private static final class Wait<T> implements CameraEngine.Done<T> {
        private final BlockingQueue<Object> answers = new ArrayBlockingQueue<>(4);

        @Override public void ok(T value) {
            answers.add(new Object[] { value });
        }
        @Override public void failed(String message, String code) {
            answers.add(message);
        }
        @SuppressWarnings("unchecked") T get() throws Exception {
            Object answer = answers.poll(60, TimeUnit.SECONDS);
            assertNotNull("No answer from the camera", answer);
            if (answer instanceof String) throw new AssertionError(answer);
            return (T) ((Object[]) answer)[0];
        }
        String failure() throws Exception {
            Object answer = answers.poll(60, TimeUnit.SECONDS);
            assertTrue("Expected a failure", answer instanceof String);
            return (String) answer;
        }
    }

    @Test public void savesRawAndJpegWithTheMeasuredSettings() throws Exception {
        String id = CameraEngine.choose(manager);
        assertNotNull("No rear camera with manual control", id);
        JSONObject info = CameraEngine.describe(manager, id);
        Log.i(TAG, "camera " + info);
        BlockingQueue<byte[]> previews = new ArrayBlockingQueue<>(100);
        BlockingQueue<String> lost = new ArrayBlockingQueue<>(10);
        CameraEngine engine = new CameraEngine(manager, id, files, 0, new CameraEngine.Listener() {
            @Override public void onPreview(byte[] jpeg, JSONObject current) {
                previews.offer(jpeg);
            }
            @Override public void onLost(String message) {
                lost.offer(message);
            }
        });
        try {
            Wait<JSONObject> opened = new Wait<>();
            engine.open(opened);
            Log.i(TAG, "current " + opened.get());
            byte[] preview = previews.poll(30, TimeUnit.SECONDS);
            assertNotNull("No live view", preview);
            assertNotNull(BitmapFactory.decodeByteArray(preview, 0, preview.length));

            JSONArray iso = info.getJSONArray("iso");
            Wait<Void> bad = new Wait<>();
            engine.configure(info.getJSONArray("exposureNs").getLong(1) + 1, iso.getInt(0), null, bad);
            assertTrue(bad.failure().contains("supported"));

            for (long exposure : new long[] { 20_000_000L, 100_000_000L }) {
                Wait<Void> set = new Wait<>();
                engine.configure(exposure, iso.getInt(0), null, set);
                set.get();
                Wait<CameraEngine.Photo> taken = new Wait<>(), second = new Wait<>();
                engine.capture(new JSONObject().put("kind", "dark"), taken);
                engine.capture(new JSONObject(), second);
                assertTrue(second.failure().contains("current photo"));
                CameraEngine.Photo photo = taken.get();
                Log.i(TAG, "photo " + photo.details);
                JSONObject actual = photo.details.getJSONObject("actual");
                assertEquals(exposure, actual.getLong("exposureNs"), exposure * 0.1);
                assertEquals(iso.getInt(0), actual.getInt("iso"));
                assertEquals("dark", photo.details.getJSONObject("note").getString("kind"));
                assertNotNull(BitmapFactory.decodeFile(files.jpeg(photo.name).getPath()));
                assertTrue(files.details(photo.name).length() > 0);
                assertTrue("Expected a RAW camera", info.getBoolean("raw"));
                checkDng(files.raw(photo.name), info.getLong("rawBytes"));
                assertEquals(files.raw(photo.name).length(), photo.rawBytes);
            }
            assertEquals(2, files.photos().size());

            Wait<Void> auto = new Wait<>();
            engine.configure(null, null, null, auto);
            auto.get();
            Wait<CameraEngine.Photo> automatic = new Wait<>();
            engine.capture(new JSONObject(), automatic);
            Log.i(TAG, "automatic " + automatic.get().details);
        } finally {
            engine.close();
        }
        Wait<CameraEngine.Photo> late = new Wait<>();
        engine.capture(new JSONObject(), late);
        // The thread stops after close, so either an error or no answer is correct. No photo is not.
        Object answer = late.answers.poll(2, TimeUnit.SECONDS);
        assertTrue(answer == null || answer instanceof String);
        assertEquals("[]", lost.toString());
    }

    /** Checks the TIFF header, the DNGVersion tag and that the pixels are in the file. */
    private static void checkDng(File file, long pixelBytes) throws Exception {
        assertTrue("DNG is too small: " + file.length(), file.length() >= pixelBytes);
        try (RandomAccessFile in = new RandomAccessFile(file, "r")) {
            assertEquals('I', in.read());
            assertEquals('I', in.read());
            assertEquals(42, Short.reverseBytes(in.readShort()));
            in.seek(Integer.reverseBytes(in.readInt()));
            int entries = Short.reverseBytes(in.readShort());
            boolean version = false;
            for (int i = 0; i < entries; i++) {
                version |= (Short.reverseBytes(in.readShort()) & 0xFFFF) == 50706;
                in.skipBytes(10);
            }
            assertTrue("DNGVersion tag is missing", version);
        }
    }

    @Test public void bridgeReturnsAPhotoThatTheWebAppCanRead() throws Exception {
        try (ActivityScenario<MainActivity> app = ActivityScenario.launch(MainActivity.class)) {
            String script = "(async () => {"
                + "const c = window.Capacitor, p = c.Plugins.NightCamera;"
                + "const limits = await p.capabilities();"
                + "await p.start();"
                + "await p.configure({ exposureNs: 20000000, iso: limits.cameras[0].iso[0] });"
                + "const photo = await p.capture({ note: { kind: 'light' } });"
                + "const r = await fetch(c.convertFileSrc(photo.jpeg));"
                + "const size = (await r.arrayBuffer()).byteLength;"
                + "const before = (await p.photos()).photos.length;"
                + "const { uri } = await p.locate({ name: photo.name });"
                + "const f = c.Plugins.Filesystem, to = 'Night Arc/test/lights/light-0001.dng';"
                + "await f.writeFile({ directory: 'DOCUMENTS', path: 'Night Arc/test/lights/light-0001.jpg',"
                + " data: 'AAAA', recursive: true });"
                + "await f.copy({ from: 'night-arc-originals/' + photo.name + '.dng', directory: 'DATA',"
                + " to, toDirectory: 'DOCUMENTS' });"
                + "const copied = (await f.stat({ directory: 'DOCUMENTS', path: to })).size;"
                + "await f.rmdir({ directory: 'DOCUMENTS', path: 'Night Arc/test', recursive: true });"
                + "await p.remove({ name: photo.name });"
                + "const after = (await p.photos()).photos.length;"
                + "await p.clear(); await p.stop();"
                + "return { ok: size === photo.jpegBytes && size > 0, before, after, uri, copied,"
                + " raw: photo.rawBytes, exposure: photo.details.actual.exposureNs };"
                + "})().then(v => window.testResult = JSON.stringify(v),"
                + " e => window.testResult = JSON.stringify({ error: String(e && e.message || e) }))";
            await(app, "!!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.NightCamera)"
                + " && document.readyState === 'complete' ? 'ready' : ''");
            evaluate(app, script + ";0");
            JSONObject result = new JSONObject(await(app, "window.testResult || ''"));
            Log.i(TAG, "bridge " + result);
            assertFalse(result.toString(), result.has("error"));
            assertTrue(result.toString(), result.getBoolean("ok"));
            assertEquals(1, result.getInt("before"));
            assertEquals(0, result.getInt("after"));
            assertTrue(result.getString("uri").endsWith(".dng"));
            assertTrue(result.getLong("raw") > 0);
            assertEquals(result.getLong("raw"), result.getLong("copied"));
            assertEquals(20_000_000, result.getLong("exposure"), 2_000_000);
        }
    }

    private static String await(ActivityScenario<MainActivity> app, String expression) throws Exception {
        for (int i = 0; i < 180; i++) {
            Object value = new org.json.JSONTokener(evaluate(app, expression)).nextValue();
            if (value instanceof String && !((String) value).isEmpty()) return (String) value;
            Thread.sleep(500);
        }
        throw new AssertionError("No answer from the web app: " + expression);
    }

    private static String evaluate(ActivityScenario<MainActivity> app, String expression) throws Exception {
        BlockingQueue<String> answer = new ArrayBlockingQueue<>(1);
        app.onActivity(a -> a.getBridge().getWebView().evaluateJavascript(expression, v -> answer.add(v)));
        String value = answer.poll(30, TimeUnit.SECONDS);
        assertNotNull("The web view does not answer", value);
        return value;
    }
}
