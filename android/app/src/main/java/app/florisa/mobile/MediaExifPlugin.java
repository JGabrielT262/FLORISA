package app.florisa.mobile;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.OpenableColumns;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;

/**
 * Pide acceso a fotos + ACCESS_MEDIA_LOCATION y abre el selector de archivos
 * del sistema (ACTION_OPEN_DOCUMENT) para no perder el GPS EXIF.
 */
@CapacitorPlugin(name = "MediaExif")
public class MediaExifPlugin extends Plugin {
    private static final int REQ_PERMS = 7731;
    private PluginCall permCall;
    private boolean openPickerAfterPerm;

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (hasMediaAccess()) {
            JSObject r = new JSObject();
            r.put("granted", true);
            call.resolve(r);
            return;
        }
        permCall = call;
        openPickerAfterPerm = false;
        askPerms();
    }

    @PluginMethod
    public void pickMedia(PluginCall call) {
        if (!hasMediaAccess()) {
            permCall = call;
            openPickerAfterPerm = true;
            askPerms();
            return;
        }
        openPicker(call);
    }

    private void askPerms() {
        ArrayList<String> need = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) {
            need.add(Manifest.permission.READ_MEDIA_IMAGES);
            need.add(Manifest.permission.ACCESS_MEDIA_LOCATION);
        } else if (Build.VERSION.SDK_INT >= 29) {
            need.add(Manifest.permission.READ_EXTERNAL_STORAGE);
            need.add(Manifest.permission.ACCESS_MEDIA_LOCATION);
        } else {
            need.add(Manifest.permission.READ_EXTERNAL_STORAGE);
        }
        ActivityCompat.requestPermissions(getActivity(), need.toArray(new String[0]), REQ_PERMS);
    }

    @Override
    protected void handleRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.handleRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQ_PERMS || permCall == null) return;
        PluginCall call = permCall;
        permCall = null;
        boolean granted = hasMediaAccess();
        if (openPickerAfterPerm) {
            openPickerAfterPerm = false;
            if (!granted) {
                call.reject("Sin permiso para leer la ubicación de las fotos");
                return;
            }
            openPicker(call);
            return;
        }
        JSObject r = new JSObject();
        r.put("granted", granted);
        call.resolve(r);
    }

    private void openPicker(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[] {"image/*", "video/*"});
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "pickResult");
    }

    @ActivityCallback
    private void pickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != android.app.Activity.RESULT_OK || result.getData() == null) {
            JSObject empty = new JSObject();
            empty.put("cancelled", true);
            call.resolve(empty);
            return;
        }
        Uri uri = result.getData().getData();
        if (uri == null) {
            call.reject("No se pudo abrir el archivo");
            return;
        }
        try {
            getContext()
                .getContentResolver()
                .takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        } catch (Exception ignored) {
            /* no siempre es persistible */
        }
        try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
            if (in == null) {
                call.reject("No se pudo leer el archivo");
                return;
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16 * 1024];
            int n;
            long total = 0;
            final long max = 80L * 1024L * 1024L;
            while ((n = in.read(buf)) != -1) {
                total += n;
                if (total > max) {
                    call.reject("El archivo es demasiado grande");
                    return;
                }
                out.write(buf, 0, n);
            }
            String mime = getContext().getContentResolver().getType(uri);
            if (mime == null) mime = "application/octet-stream";
            JSObject ret = new JSObject();
            ret.put("name", queryName(uri));
            ret.put("mimeType", mime);
            ret.put("data", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            ret.put("cancelled", false);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("No se pudo leer el archivo: " + e.getMessage());
        }
    }

    private boolean hasMediaAccess() {
        // ACCESS_MEDIA_LOCATION se pide junto; si el OEM no lo marca “granted”
        // igual dejamos elegir la foto (el GPS puede faltar, la fecha no).
        if (Build.VERSION.SDK_INT >= 33) {
            return granted(Manifest.permission.READ_MEDIA_IMAGES);
        }
        if (Build.VERSION.SDK_INT >= 23) {
            return granted(Manifest.permission.READ_EXTERNAL_STORAGE);
        }
        return true;
    }

    private boolean granted(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) == PackageManager.PERMISSION_GRANTED;
    }

    private String queryName(Uri uri) {
        String name = "foto.jpg";
        try (Cursor c = getContext().getContentResolver().query(uri, null, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) {
                    String n = c.getString(idx);
                    if (n != null && !n.isEmpty()) name = n;
                }
            }
        } catch (Exception ignored) {
            /* nombre por defecto */
        }
        return name;
    }
}
