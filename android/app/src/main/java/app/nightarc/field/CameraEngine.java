package app.nightarc.field;

import android.annotation.SuppressLint;
import android.graphics.ImageFormat;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CameraMetadata;
import android.hardware.camera2.CaptureFailure;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.DngCreator;
import android.hardware.camera2.TotalCaptureResult;
import android.hardware.camera2.params.BlackLevelPattern;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.media.Image;
import android.media.ImageReader;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Pair;
import android.util.Range;
import android.util.Size;
import android.util.SizeF;
import android.view.Surface;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * One open rear camera. It takes one photo at a time and saves RAW and JPEG from the same exposure.
 * Reported settings come from the capture result, never from the request. Missing values are null.
 * All camera state belongs to the camera thread. File writes run in order on a second thread.
 */
final class CameraEngine {
    static final String DROPPED = "FRAME_DROPPED";
    static final String FULL = "STORAGE_FULL";
    static final String INTERRUPTED = "Camera interrupted. Reopen it before capture.";
    private static final long SPARE_BYTES = 300_000_000L;
    private static final long PREVIEW_INTERVAL_MS = 200;
    private static final long PREVIEW_RESTART_MS = 2000;

    interface Listener {
        void onPreview(byte[] jpeg, JSONObject current);
        void onLost(String message);
    }

    interface Done<T> {
        void ok(T value);
        void failed(String message, String code);
    }

    static final class Photo {
        final String name;
        final long rawBytes;
        final JSONObject details;

        Photo(String name, long rawBytes, JSONObject details) {
            this.name = name;
            this.rawBytes = rawBytes;
            this.details = details;
        }
    }

    private static final class Shot {
        final JSONObject requested;
        final JSONObject note;
        final int rotation;
        final Done<Photo> done;
        TotalCaptureResult result;
        Image raw, jpeg;
        long started = -1;

        Shot(JSONObject requested, JSONObject note, int rotation, Done<Photo> done) {
            this.requested = requested;
            this.note = note;
            this.rotation = rotation;
            this.done = done;
        }

        void release() {
            if (raw != null) raw.close();
            if (jpeg != null) jpeg.close();
        }
    }

    private final CameraManager manager;
    private final String id;
    private final CameraCharacteristics traits;
    private final CaptureFiles files;
    private final Listener listener;
    private final HandlerThread thread = new HandlerThread("night-camera");
    private final Handler handler;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final Runnable restart = this::preview;
    private final Runnable expire = () -> lose("The camera did not return a photo. Reopen the camera.");

    private Done<JSONObject> opening;
    private CameraDevice device;
    private CameraCaptureSession session;
    private ImageReader previews, jpegs, raws;
    private Shot shot;
    private boolean closed;
    private long lastPreview, dropped = -1;
    private volatile int displayDegrees;
    private Long exposureNs;
    private Integer iso;
    private Float focus;
    private JSONObject current = new JSONObject();

    CameraEngine(CameraManager manager, String id, CaptureFiles files, int displayDegrees, Listener listener)
        throws CameraAccessException {
        this.manager = manager;
        this.id = id;
        this.files = files;
        this.displayDegrees = displayDegrees;
        this.listener = listener;
        traits = manager.getCameraCharacteristics(id);
        thread.start();
        handler = new Handler(thread.getLooper());
    }

    // ---- Capabilities. These calls do not open a camera. ----

    /** The first rear camera with RAW and manual exposure, or the first with manual exposure, or null. */
    static String choose(CameraManager manager) throws CameraAccessException {
        String manual = null;
        for (String id : manager.getCameraIdList()) {
            CameraCharacteristics c = manager.getCameraCharacteristics(id);
            Integer facing = c.get(CameraCharacteristics.LENS_FACING);
            if (facing == null || facing != CameraMetadata.LENS_FACING_BACK || !manualSensor(c)) continue;
            if (hasRaw(c)) return id;
            if (manual == null) manual = id;
        }
        return manual;
    }

    static JSONObject describe(CameraManager manager, String id) throws CameraAccessException, JSONException {
        CameraCharacteristics c = manager.getCameraCharacteristics(id);
        JSONObject out = new JSONObject();
        out.put("id", id);
        put(out, "facing", c.get(CameraCharacteristics.LENS_FACING));
        put(out, "hardwareLevel", c.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL));
        put(out, "sensorOrientation", c.get(CameraCharacteristics.SENSOR_ORIENTATION));
        out.put("manualSensor", manualSensor(c));
        out.put("raw", hasRaw(c));
        put(out, "exposureNs", range(c.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE)));
        put(out, "iso", range(c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE)));
        put(out, "maxAnalogIso", c.get(CameraCharacteristics.SENSOR_MAX_ANALOG_SENSITIVITY));
        put(out, "maxFrameDurationNs", c.get(CameraCharacteristics.SENSOR_INFO_MAX_FRAME_DURATION));
        // Dioptres: 0 is infinity. A minimum distance of 0 means fixed focus.
        put(out, "nearestFocusDioptres", c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE));
        put(out, "hyperfocalDioptres", c.get(CameraCharacteristics.LENS_INFO_HYPERFOCAL_DISTANCE));
        put(out, "focusCalibration", c.get(CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION));
        out.put("manualFocus", manualFocus(c));
        put(out, "timestampSource", c.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE));
        put(out, "whiteLevel", c.get(CameraCharacteristics.SENSOR_INFO_WHITE_LEVEL));
        put(out, "focalLengthsMm", array(c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)));
        put(out, "apertures", array(c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_APERTURES)));
        put(out, "stabilisationModes", array(c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_OPTICAL_STABILIZATION)));
        put(out, "noiseReductionModes",
            array(c.get(CameraCharacteristics.NOISE_REDUCTION_AVAILABLE_NOISE_REDUCTION_MODES)));
        put(out, "hotPixelModes", array(c.get(CameraCharacteristics.HOT_PIXEL_AVAILABLE_HOT_PIXEL_MODES)));
        SizeF sensor = c.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
        put(out, "sensorMm", sensor == null ? null : array(new float[] { sensor.getWidth(), sensor.getHeight() }));
        Size raw = hasRaw(c) ? largest(c, ImageFormat.RAW_SENSOR) : null;
        put(out, "rawSize", size(raw));
        put(out, "jpegSize", size(largest(c, ImageFormat.JPEG)));
        out.put("rawBytes", rawBytes(raw));
        return out;
    }

    private static boolean can(CameraCharacteristics c, int capability) {
        return contains(c.get(CameraCharacteristics.REQUEST_AVAILABLE_CAPABILITIES), capability);
    }

    private static boolean manualSensor(CameraCharacteristics c) {
        return can(c, CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_MANUAL_SENSOR)
            && c.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE) != null
            && c.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE) != null
            && largest(c, ImageFormat.JPEG) != null
            && largest(c, ImageFormat.YUV_420_888) != null;
    }

    private static boolean hasRaw(CameraCharacteristics c) {
        return can(c, CameraMetadata.REQUEST_AVAILABLE_CAPABILITIES_RAW)
            && largest(c, ImageFormat.RAW_SENSOR) != null;
    }

    private static boolean manualFocus(CameraCharacteristics c) {
        Float nearest = c.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE);
        return nearest != null && nearest > 0
            && contains(c.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES), CameraMetadata.CONTROL_AF_MODE_OFF);
    }

    private static Size[] sizes(CameraCharacteristics c, int format) {
        StreamConfigurationMap map = c.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
        Size[] sizes = map == null ? null : map.getOutputSizes(format);
        return sizes == null ? new Size[0] : sizes;
    }

    private static long area(Size size) {
        return (long) size.getWidth() * size.getHeight();
    }

    private static Size largest(CameraCharacteristics c, int format) {
        Size best = null;
        for (Size size : sizes(c, format)) if (best == null || area(size) > area(best)) best = size;
        return best;
    }

    /** The largest preview up to 1280 px that has the same shape as the photo. */
    private static Size previewSize(CameraCharacteristics c, Size photo) {
        Size best = null, smallest = null;
        double shape = (double) photo.getWidth() / photo.getHeight();
        for (Size size : sizes(c, ImageFormat.YUV_420_888)) {
            if (smallest == null || area(size) < area(smallest)) smallest = size;
            if (size.getWidth() > 1280 || size.getHeight() > 1080) continue;
            if (Math.abs((double) size.getWidth() / size.getHeight() - shape) > 0.02) continue;
            if (best == null || area(size) > area(best)) best = size;
        }
        return best == null ? smallest : best;
    }

    private static long rawBytes(Size raw) {
        return raw == null ? 0 : area(raw) * 2;
    }

    // ---- Session ----

    /** Opens the camera. The callback runs when the first live image has real settings. */
    @SuppressLint("MissingPermission") // The plugin requests the permission first.
    void open(Done<JSONObject> done) {
        handler.post(() -> {
            opening = done;
            handler.postDelayed(expire, 15000);
            try {
                manager.openCamera(id, new CameraDevice.StateCallback() {
                    @Override public void onOpened(CameraDevice camera) {
                        if (closed) {
                            camera.close();
                            return;
                        }
                        device = camera;
                        attempt(CameraEngine.this::createSession);
                    }
                    @Override public void onDisconnected(CameraDevice camera) {
                        camera.close();
                        lose("Another app is using the camera. Close it, then reopen the camera.");
                    }
                    @Override public void onError(CameraDevice camera, int error) {
                        camera.close();
                        lose("Camera error " + error + ". Reopen the camera.");
                    }
                }, handler);
            } catch (CameraAccessException | RuntimeException error) {
                lose(message(error));
            }
        });
    }

    private void createSession() throws CameraAccessException {
        Size photo = largest(traits, ImageFormat.JPEG);
        Size live = previewSize(traits, photo);
        previews = ImageReader.newInstance(live.getWidth(), live.getHeight(), ImageFormat.YUV_420_888, 2);
        previews.setOnImageAvailableListener(this::showPreview, handler);
        jpegs = ImageReader.newInstance(photo.getWidth(), photo.getHeight(), ImageFormat.JPEG, 2);
        jpegs.setOnImageAvailableListener(this::receive, handler);
        List<Surface> targets = new ArrayList<>(Arrays.asList(previews.getSurface(), jpegs.getSurface()));
        if (hasRaw(traits)) {
            Size raw = largest(traits, ImageFormat.RAW_SENSOR);
            raws = ImageReader.newInstance(raw.getWidth(), raw.getHeight(), ImageFormat.RAW_SENSOR, 2);
            raws.setOnImageAvailableListener(this::receive, handler);
            targets.add(raws.getSurface());
        }
        device.createCaptureSession(targets, new CameraCaptureSession.StateCallback() {
            @Override public void onConfigured(CameraCaptureSession configured) {
                if (closed) return;
                session = configured;
                preview();
            }
            @Override public void onConfigureFailed(CameraCaptureSession failed) {
                lose("This camera refused the photo setup.");
            }
        }, handler);
    }

    private void preview() {
        if (closed || session == null || shot != null) return;
        attempt(() -> {
            CaptureRequest.Builder request = device.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
            request.addTarget(previews.getSurface());
            apply(request, true);
            session.setRepeatingRequest(request.build(), new CameraCaptureSession.CaptureCallback() {
                @Override public void onCaptureCompleted(
                    CameraCaptureSession s, CaptureRequest r, TotalCaptureResult result
                ) {
                    if (closed) return;
                    try {
                        current = new JSONObject();
                        put(current, "exposureNs", exposureNs != null ? exposureNs
                            : result.get(CaptureResult.SENSOR_EXPOSURE_TIME));
                        put(current, "iso", iso != null ? iso : result.get(CaptureResult.SENSOR_SENSITIVITY));
                        put(current, "focusDioptres", result.get(CaptureResult.LENS_FOCUS_DISTANCE));
                    } catch (JSONException error) {
                        throw new IllegalStateException(error);
                    }
                    if (opening != null) {
                        handler.removeCallbacks(expire);
                        Done<JSONObject> done = opening;
                        opening = null;
                        done.ok(current);
                    }
                }
            }, handler);
        });
    }

    private void apply(CaptureRequest.Builder request, boolean live) {
        request.set(CaptureRequest.CONTROL_MODE, CameraMetadata.CONTROL_MODE_AUTO);
        request.set(CaptureRequest.FLASH_MODE, CameraMetadata.FLASH_MODE_OFF);
        if (exposureNs == null) {
            request.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_ON);
        } else {
            long exposure = live ? CameraMath.previewExposure(exposureNs) : exposureNs;
            int maxIso = traits.get(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE).getUpper();
            request.set(CaptureRequest.CONTROL_AE_MODE, CameraMetadata.CONTROL_AE_MODE_OFF);
            request.set(CaptureRequest.SENSOR_EXPOSURE_TIME, exposure);
            request.set(CaptureRequest.SENSOR_SENSITIVITY,
                live ? CameraMath.previewIso(exposureNs, iso, maxIso) : iso);
            // The camera raises this to its own minimum when the exposure is short.
            request.set(CaptureRequest.SENSOR_FRAME_DURATION, exposure);
        }
        if (focus != null) {
            request.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_OFF);
            request.set(CaptureRequest.LENS_FOCUS_DISTANCE, focus);
        } else if (contains(traits.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES),
            CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_PICTURE)) {
            request.set(CaptureRequest.CONTROL_AF_MODE, CameraMetadata.CONTROL_AF_MODE_CONTINUOUS_PICTURE);
        }
    }

    /** Null values select automatic control. Exposure time and ISO are manual or automatic together. */
    void configure(Long exposureNs, Integer iso, Float focus, Done<Void> done) {
        handler.post(() -> {
            String problem = closed || session == null ? INTERRUPTED
                : shot != null ? "Wait for the current photo."
                : (exposureNs == null) != (iso == null) ? "Set exposure time and ISO together."
                : exposureNs != null && (!within(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE, exposureNs)
                    || !within(CameraCharacteristics.SENSOR_INFO_SENSITIVITY_RANGE, iso))
                || focus != null && (!manualFocus(traits) || !(focus >= 0)
                    || focus > traits.get(CameraCharacteristics.LENS_INFO_MINIMUM_FOCUS_DISTANCE))
                    ? "Choose a supported camera setting." : null;
            if (problem != null) {
                done.failed(problem, null);
                return;
            }
            this.exposureNs = exposureNs;
            this.iso = iso;
            this.focus = focus;
            handler.removeCallbacks(restart);
            preview();
            if (closed) done.failed(INTERRUPTED, null);
            else done.ok(null);
        });
    }

    private <T extends Comparable<? super T>> boolean within(CameraCharacteristics.Key<Range<T>> key, T value) {
        return traits.get(key).contains(value);
    }

    void setDisplayDegrees(int degrees) {
        displayDegrees = degrees;
    }

    // ---- Photos ----

    /** Takes one photo. The callback runs after all files of the photo are on storage. */
    void capture(JSONObject note, Done<Photo> done) {
        handler.post(() -> {
            if (closed || session == null) {
                done.failed(INTERRUPTED, null);
                return;
            }
            if (shot != null) {
                done.failed("Wait for the current photo.", null);
                return;
            }
            long needed = SPARE_BYTES + (raws == null ? 0 : rawBytes(largest(traits, ImageFormat.RAW_SENSOR)));
            if (files.freeBytes() < needed) {
                done.failed("Storage is full. Export your originals, then free some space.", FULL);
                return;
            }
            handler.removeCallbacks(restart);
            attempt(() -> {
                int rotation = CameraMath.rotation(
                    traits.get(CameraCharacteristics.SENSOR_ORIENTATION), displayDegrees);
                JSONObject requested = new JSONObject();
                put(requested, "exposureNs", exposureNs);
                put(requested, "iso", iso);
                put(requested, "focusDioptres", focus);
                shot = new Shot(requested, note, rotation, done);
                // Manual photos do not need the live view. Its queued frames would delay the photo.
                if (exposureNs != null) session.stopRepeating();
                CaptureRequest.Builder request = device.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
                request.addTarget(jpegs.getSurface());
                if (raws != null) request.addTarget(raws.getSurface());
                apply(request, false);
                request.set(CaptureRequest.JPEG_ORIENTATION, rotation);
                // Without RAW, the JPEG is the original.
                request.set(CaptureRequest.JPEG_QUALITY, (byte) (raws == null ? 100 : 92));
                if (Build.VERSION.SDK_INT >= 26) request.set(CaptureRequest.CONTROL_ENABLE_ZSL, false);
                if (contains(traits.get(CameraCharacteristics.STATISTICS_INFO_AVAILABLE_LENS_SHADING_MAP_MODES),
                    CameraMetadata.STATISTICS_LENS_SHADING_MAP_MODE_ON)) {
                    request.set(CaptureRequest.STATISTICS_LENS_SHADING_MAP_MODE,
                        CameraMetadata.STATISTICS_LENS_SHADING_MAP_MODE_ON);
                }
                // Automatic exposure can use the whole range, so allow for its longest time.
                // Some phones report impossible maximums.
                long exposure = exposureNs != null ? exposureNs : Math.min(60_000_000_000L,
                    traits.get(CameraCharacteristics.SENSOR_INFO_EXPOSURE_TIME_RANGE).getUpper());
                handler.postDelayed(expire, 20000 + 3 * exposure / 1_000_000);
                session.capture(request.build(), photoCallback(shot), handler);
            });
        });
    }

    private CameraCaptureSession.CaptureCallback photoCallback(Shot mine) {
        return new CameraCaptureSession.CaptureCallback() {
            @Override public void onCaptureStarted(CameraCaptureSession s, CaptureRequest r, long time, long frame) {
                mine.started = time;
            }
            @Override public void onCaptureCompleted(
                CameraCaptureSession s, CaptureRequest r, TotalCaptureResult result
            ) {
                if (shot != mine) return;
                mine.result = result;
                finish();
            }
            @Override public void onCaptureFailed(CameraCaptureSession s, CaptureRequest r, CaptureFailure failure) {
                drop(mine);
            }
            @Override public void onCaptureBufferLost(
                CameraCaptureSession s, CaptureRequest r, Surface target, long frame
            ) {
                drop(mine);
            }
        };
    }

    private void drop(Shot mine) {
        if (shot != mine) return;
        dropped = mine.started;
        end(mine);
        mine.release();
        mine.done.failed("The camera dropped a photo.", DROPPED);
    }

    private void receive(ImageReader reader) {
        Image image = reader.acquireNextImage();
        if (image == null) return;
        if (closed || shot == null || image.getTimestamp() == dropped) {
            image.close();
            return;
        }
        if (reader == raws) {
            if (shot.raw != null) shot.raw.close();
            shot.raw = image;
        } else {
            if (shot.jpeg != null) shot.jpeg.close();
            shot.jpeg = image;
        }
        finish();
    }

    private void finish() {
        Shot mine = shot;
        if (mine.result == null) return;
        Long time = mine.result.get(CaptureResult.SENSOR_TIMESTAMP);
        // DNG metadata must describe the same exposure as the RAW image.
        if (mine.raw != null && time != null && mine.raw.getTimestamp() != time) {
            mine.raw.close();
            mine.raw = null;
        }
        if (mine.jpeg == null || raws != null && mine.raw == null) return;
        handler.removeCallbacks(expire);
        io.execute(() -> save(mine));
    }

    private void save(Shot mine) {
        String name = CaptureFiles.newName(System.currentTimeMillis());
        Photo photo = null;
        Exception problem = null;
        try {
            JSONObject details = details(mine);
            files.save(name, mine.raw == null ? null : out -> {
                try (DngCreator dng = new DngCreator(traits, mine.result)) {
                    dng.setOrientation(CameraMath.exifOrientation(mine.rotation));
                    dng.writeImage(out, mine.raw);
                }
            }, out -> {
                ByteBuffer data = mine.jpeg.getPlanes()[0].getBuffer();
                byte[] bytes = new byte[data.remaining()];
                data.get(bytes);
                out.write(bytes);
            }, details.toString());
            photo = new Photo(name, mine.raw == null ? 0 : files.raw(name).length(), details);
        } catch (IOException | JSONException | RuntimeException error) {
            problem = error;
        } finally {
            mine.release();
        }
        Photo saved = photo;
        Exception failure = problem;
        // After close, the camera thread is gone. The photo is still valid, so report it directly.
        Runnable report = () -> {
            end(mine);
            if (saved != null) mine.done.ok(saved);
            else mine.done.failed("Cannot save the photo. " + message(failure), null);
        };
        if (!handler.post(report)) report.run();
    }

    private void end(Shot mine) {
        if (shot != mine) return;
        shot = null;
        handler.removeCallbacks(expire);
        if (!closed && exposureNs != null) handler.postDelayed(restart, PREVIEW_RESTART_MS);
    }

    private JSONObject details(Shot mine) throws JSONException {
        CaptureResult r = mine.result;
        JSONObject actual = new JSONObject();
        put(actual, "exposureNs", r.get(CaptureResult.SENSOR_EXPOSURE_TIME));
        put(actual, "iso", r.get(CaptureResult.SENSOR_SENSITIVITY));
        put(actual, "frameDurationNs", r.get(CaptureResult.SENSOR_FRAME_DURATION));
        put(actual, "focusDioptres", r.get(CaptureResult.LENS_FOCUS_DISTANCE));
        put(actual, "lensState", r.get(CaptureResult.LENS_STATE));
        put(actual, "aperture", r.get(CaptureResult.LENS_APERTURE));
        put(actual, "focalLengthMm", r.get(CaptureResult.LENS_FOCAL_LENGTH));
        put(actual, "stabilisationMode", r.get(CaptureResult.LENS_OPTICAL_STABILIZATION_MODE));
        put(actual, "exposureMode", r.get(CaptureResult.CONTROL_AE_MODE));
        put(actual, "focusMode", r.get(CaptureResult.CONTROL_AF_MODE));
        put(actual, "focusState", r.get(CaptureResult.CONTROL_AF_STATE));
        put(actual, "noiseReductionMode", r.get(CaptureResult.NOISE_REDUCTION_MODE));
        put(actual, "hotPixelMode", r.get(CaptureResult.HOT_PIXEL_MODE));
        put(actual, "rollingShutterSkewNs", r.get(CaptureResult.SENSOR_ROLLING_SHUTTER_SKEW));
        put(actual, "whiteLevel", traits.get(CameraCharacteristics.SENSOR_INFO_WHITE_LEVEL));
        put(actual, "blackLevel", blackLevel(r));
        // Nanoseconds since boot do not always fit a JavaScript number.
        Long time = r.get(CaptureResult.SENSOR_TIMESTAMP);
        put(actual, "sensorTimestampNs", time == null ? null : time.toString());
        put(actual, "timestampSource", traits.get(CameraCharacteristics.SENSOR_INFO_TIMESTAMP_SOURCE));
        put(actual, "focusCalibration", traits.get(CameraCharacteristics.LENS_INFO_FOCUS_DISTANCE_CALIBRATION));
        if (Build.VERSION.SDK_INT >= 24) {
            put(actual, "jpegGainPercent", r.get(CaptureResult.CONTROL_POST_RAW_SENSITIVITY_BOOST));
        }
        if (Build.VERSION.SDK_INT >= 29) {
            put(actual, "physicalCamera", r.get(CaptureResult.LOGICAL_MULTI_CAMERA_ACTIVE_PHYSICAL_ID));
        }
        Pair<Double, Double>[] noise = r.get(CaptureResult.SENSOR_NOISE_PROFILE);
        if (noise != null) {
            JSONArray pairs = new JSONArray();
            for (Pair<Double, Double> p : noise) pairs.put(new JSONArray(Arrays.asList(p.first, p.second)));
            actual.put("noiseProfile", pairs);
        } else actual.put("noiseProfile", JSONObject.NULL);
        JSONObject out = new JSONObject();
        out.put("camera", id);
        out.put("requested", mine.requested);
        out.put("actual", actual);
        out.put("note", mine.note);
        return out;
    }

    private JSONArray blackLevel(CaptureResult r) throws JSONException {
        if (Build.VERSION.SDK_INT >= 24) {
            float[] dynamic = r.get(CaptureResult.SENSOR_DYNAMIC_BLACK_LEVEL);
            if (dynamic != null) return array(dynamic);
        }
        BlackLevelPattern pattern = traits.get(CameraCharacteristics.SENSOR_BLACK_LEVEL_PATTERN);
        if (pattern == null) return null;
        int[] levels = new int[BlackLevelPattern.COUNT];
        pattern.copyTo(levels, 0);
        return array(levels);
    }

    // ---- Live view ----

    private void showPreview(ImageReader reader) {
        try (Image image = reader.acquireLatestImage()) {
            long now = SystemClock.elapsedRealtime();
            if (image == null || closed || opening != null || now - lastPreview < PREVIEW_INTERVAL_MS) return;
            lastPreview = now;
            int w = image.getWidth(), h = image.getHeight();
            byte[] nv21 = new byte[w * h * 3 / 2];
            Image.Plane[] p = image.getPlanes();
            CameraMath.copyPlane(p[0].getBuffer(), p[0].getRowStride(), p[0].getPixelStride(), w, h, nv21, 0, 1);
            for (int i = 1; i < 3; i++) {
                CameraMath.copyPlane(p[i].getBuffer(), p[i].getRowStride(), p[i].getPixelStride(),
                    w / 2, h / 2, nv21, w * h + 2 - i, 2);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            new YuvImage(nv21, ImageFormat.NV21, w, h, null).compressToJpeg(new Rect(0, 0, w, h), 85, out);
            int rotation = CameraMath.rotation(
                traits.get(CameraCharacteristics.SENSOR_ORIENTATION), displayDegrees);
            listener.onPreview(
                CameraMath.withOrientation(out.toByteArray(), CameraMath.exifOrientation(rotation)), current);
        }
    }

    // ---- Shutdown ----

    void close() {
        handler.post(this::shutdown);
    }

    private void lose(String message) {
        if (closed) return;
        boolean started = opening == null;
        if (!started) opening.failed(message, null);
        opening = null;
        shutdown();
        if (started) listener.onLost(message);
    }

    private void shutdown() {
        if (closed) return;
        closed = true;
        handler.removeCallbacksAndMessages(null);
        if (opening != null) opening.failed(INTERRUPTED, null);
        opening = null;
        // A photo that already has all its data is saved and reported by the file thread.
        Shot mine = shot;
        boolean saving = mine != null && mine.result != null && mine.jpeg != null && (raws == null || mine.raw != null);
        if (mine != null && !saving) {
            shot = null;
            mine.release();
            mine.done.failed(INTERRUPTED, null);
        }
        if (device != null) device.close();
        ImageReader[] readers = { previews, jpegs, raws };
        // The file thread may still read an image. Close the readers after it.
        io.execute(() -> {
            for (ImageReader reader : readers) if (reader != null) reader.close();
        });
        io.shutdown();
        thread.quitSafely();
    }

    private interface Step {
        void run() throws CameraAccessException, JSONException;
    }

    private void attempt(Step step) {
        try {
            step.run();
        } catch (CameraAccessException | JSONException | RuntimeException error) {
            lose(message(error));
        }
    }

    private static String message(Exception error) {
        return error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage();
    }

    // ---- JSON ----

    /** Android drops keys with null values. Keep them, so that a missing value stays visible. */
    private static void put(JSONObject out, String key, Object value) throws JSONException {
        if (value instanceof Float) value = ((Float) value).doubleValue();
        boolean unknown = value == null
            || value instanceof Double && (((Double) value).isNaN() || ((Double) value).isInfinite());
        out.put(key, unknown ? JSONObject.NULL : value);
    }

    private static JSONArray range(Range<? extends Number> range) {
        return range == null ? null : new JSONArray(Arrays.asList(range.getLower(), range.getUpper()));
    }

    private static JSONArray size(Size size) {
        return size == null ? null : new JSONArray(Arrays.asList(size.getWidth(), size.getHeight()));
    }

    private static JSONArray array(int[] values) {
        if (values == null) return null;
        JSONArray out = new JSONArray();
        for (int value : values) out.put(value);
        return out;
    }

    private static JSONArray array(float[] values) throws JSONException {
        if (values == null) return null;
        JSONArray out = new JSONArray();
        for (float value : values) out.put((double) value);
        return out;
    }

    private static boolean contains(int[] values, int wanted) {
        if (values != null) for (int value : values) if (value == wanted) return true;
        return false;
    }
}
