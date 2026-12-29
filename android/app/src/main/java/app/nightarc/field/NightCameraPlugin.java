package app.nightarc.field;

import android.Manifest;
import android.content.Context;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraManager;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import org.json.JSONException;
import org.json.JSONObject;

/** Bridge between src/native-camera.js and CameraEngine. RAW files never cross the bridge. */
@CapacitorPlugin(
    name = "NightCamera",
    permissions = @Permission(alias = "camera", strings = { Manifest.permission.CAMERA })
)
public class NightCameraPlugin extends Plugin {
    private CameraManager manager;
    private CaptureFiles files;
    private CameraEngine engine;

    @Override
    public void load() {
        manager = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
        files = new CaptureFiles(new File(getContext().getFilesDir(), CaptureFiles.FOLDER));
    }

    @PluginMethod
    public void capabilities(PluginCall call) {
        try {
            JSArray cameras = new JSArray();
            for (String id : manager.getCameraIdList()) cameras.put(CameraEngine.describe(manager, id));
            String chosen = CameraEngine.choose(manager);
            JSObject out = new JSObject();
            out.put("cameras", cameras);
            out.put("chosen", chosen == null ? JSONObject.NULL : chosen);
            out.put("freeBytes", files.freeBytes());
            out.put("phone", Build.MANUFACTURER + " " + Build.MODEL);
            out.put("android", Build.VERSION.RELEASE);
            call.resolve(out);
        } catch (CameraAccessException | JSONException | RuntimeException error) {
            call.reject("Cannot read the camera limits. " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) open(call);
        else requestPermissionForAlias("camera", call, "permission");
    }

    @PermissionCallback
    private void permission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) open(call);
        else call.reject("Camera access denied. Allow the camera in the phone's app settings.");
    }

    private synchronized void open(PluginCall call) {
        close();
        try {
            String id = CameraEngine.choose(manager);
            if (id == null) {
                call.reject("No rear camera with manual control.");
                return;
            }
            JSONObject info = CameraEngine.describe(manager, id);
            CameraEngine mine = new CameraEngine(manager, id, files, displayDegrees(), new CameraEngine.Listener() {
                @Override public void onPreview(byte[] jpeg, JSONObject current) {
                    JSObject event = new JSObject();
                    event.put("jpeg", Base64.encodeToString(jpeg, Base64.NO_WRAP));
                    event.put("current", current);
                    notifyListeners("preview", event);
                }
                @Override public void onLost(String message) {
                    lost(message);
                }
            });
            engine = mine;
            mine.open(new CameraEngine.Done<JSONObject>() {
                @Override public void ok(JSONObject current) {
                    JSObject out = new JSObject();
                    out.put("camera", info);
                    out.put("current", current);
                    call.resolve(out);
                }
                @Override public void failed(String message, String code) {
                    call.reject(message, code);
                }
            });
        } catch (CameraAccessException | JSONException | RuntimeException error) {
            call.reject("Cannot open the camera. " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public synchronized void stop(PluginCall call) {
        close();
        call.resolve();
    }

    @PluginMethod
    public void configure(PluginCall call) {
        CameraEngine open = current(call);
        if (open == null) return;
        JSObject data = call.getData();
        open.configure(
            data.isNull("exposureNs") ? null : data.optLong("exposureNs"),
            data.isNull("iso") ? null : data.optInt("iso"),
            data.isNull("focusDioptres") ? null : (float) data.optDouble("focusDioptres"),
            new CameraEngine.Done<Void>() {
                @Override public void ok(Void none) {
                    call.resolve();
                }
                @Override public void failed(String message, String code) {
                    call.reject(message, code);
                }
            }
        );
    }

    @PluginMethod
    public void capture(PluginCall call) {
        CameraEngine open = current(call);
        if (open == null) return;
        open.setDisplayDegrees(displayDegrees());
        open.capture(call.getObject("note", new JSObject()), new CameraEngine.Done<CameraEngine.Photo>() {
            @Override public void ok(CameraEngine.Photo photo) {
                call.resolve(photo(photo.name, photo.rawBytes, photo.details));
            }
            @Override public void failed(String message, String code) {
                call.reject(message, code);
            }
        });
    }

    /** Photos that a crash or reload left without an entry in the web app's storage. */
    @PluginMethod
    public void pending(PluginCall call) {
        JSArray photos = new JSArray();
        for (String name : files.pending()) {
            JSONObject details;
            try {
                details = new JSONObject(read(files.details(name)));
            } catch (IOException | JSONException error) {
                details = new JSONObject();
            }
            photos.put(photo(name, files.raw(name).length(), details));
        }
        JSObject out = new JSObject();
        out.put("photos", photos);
        call.resolve(out);
    }

    @PluginMethod
    public void commit(PluginCall call) {
        change(call, () -> files.commit(call.getString("name")));
    }

    @PluginMethod
    public void remove(PluginCall call) {
        change(call, () -> files.remove(call.getString("name")));
    }

    @PluginMethod
    public void clear(PluginCall call) {
        change(call, files::clear);
    }

    /** File address of a RAW original, for the share sheet. */
    @PluginMethod
    public void locate(PluginCall call) {
        change(call, () -> {
            File raw = files.raw(call.getString("name"));
            if (!raw.isFile()) throw new IOException("The RAW file is missing.");
        }, () -> {
            JSObject out = new JSObject();
            out.put("uri", Uri.fromFile(files.raw(call.getString("name"))).toString());
            return out;
        });
    }

    private interface Change {
        void run() throws IOException;
    }

    private interface Answer {
        JSObject get();
    }

    private void change(PluginCall call, Change change) {
        change(call, change, JSObject::new);
    }

    private void change(PluginCall call, Change change, Answer answer) {
        try {
            change.run();
        } catch (IOException | RuntimeException error) {
            call.reject(error.getMessage(), error);
            return;
        }
        call.resolve(answer.get());
    }

    private JSObject photo(String name, long rawBytes, JSONObject details) {
        JSObject out = new JSObject();
        out.put("name", name);
        out.put("jpeg", Uri.fromFile(files.jpeg(name)).toString());
        out.put("jpegBytes", files.jpeg(name).length());
        out.put("rawBytes", rawBytes);
        out.put("details", details);
        return out;
    }

    private static String read(File file) throws IOException {
        byte[] bytes = new byte[(int) file.length()];
        try (java.io.DataInputStream in = new java.io.DataInputStream(new java.io.FileInputStream(file))) {
            in.readFully(bytes);
        }
        return new String(bytes, StandardCharsets.UTF_8);
    }

    private synchronized CameraEngine current(PluginCall call) {
        if (engine == null) call.reject(CameraEngine.INTERRUPTED);
        return engine;
    }

    private synchronized void close() {
        if (engine != null) engine.close();
        engine = null;
    }

    private void lost(String message) {
        JSObject event = new JSObject();
        event.put("message", message);
        notifyListeners("lost", event);
    }

    // Android gives the camera to other apps when this app is not visible.
    @Override
    protected void handleOnPause() {
        boolean open;
        synchronized (this) {
            open = engine != null;
            close();
        }
        if (open) lost(CameraEngine.INTERRUPTED);
    }

    @Override
    protected void handleOnDestroy() {
        close();
    }

    @SuppressWarnings("deprecation") // The replacement needs Android 11.
    private int displayDegrees() {
        return getActivity().getWindowManager().getDefaultDisplay().getRotation() * 90;
    }
}
