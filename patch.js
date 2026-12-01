// Ajusta el proyecto Android que genera Capacitor: permisos de GPS e ícono de la app.
const fs = require('fs');
const path = require('path');

const main = path.join(__dirname, '..', 'android', 'app', 'src', 'main');
const manifestPath = path.join(main, 'AndroidManifest.xml');
let m = fs.readFileSync(manifestPath, 'utf8');
const permisos = [
  'android.permission.INTERNET',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_LOCATION',
  'android.permission.POST_NOTIFICATIONS',
  'android.permission.WAKE_LOCK',
  'android.permission.BLUETOOTH_CONNECT'
];
const faltan = permisos.filter(p => !m.includes(`"${p}"`))
  .map(p => `    <uses-permission android:name="${p}" />`).join('\n');
if (faltan) m = m.replace('<application', faltan + '\n    <uses-permission android:name="android.permission.BLUETOOTH" android:maxSdkVersion="30" />\n    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n    <uses-feature android:name="android.hardware.bluetooth" android:required="false" />\n\n    <application');
// Receptor que avisa cuando el celular se conecta a la radio Bluetooth de un auto.
if (!m.includes('.BtReceiver')) m = m.replace('</application>', `    <receiver android:name=".BtReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.bluetooth.device.action.ACL_CONNECTED" />
            </intent-filter>
        </receiver>
    </application>`);
fs.writeFileSync(manifestPath, m);
console.log('Permisos agregados al AndroidManifest.xml');

// Ícono: usa el mismo ícono de la página (icon-512.png en la raíz del repositorio).
const icono = path.join(__dirname, '..', '..', 'icon-512.png');
const res = path.join(main, 'res');
if (fs.existsSync(icono)) {
  for (const dir of fs.readdirSync(res)) {
    if (!dir.startsWith('mipmap')) continue;
    const full = path.join(res, dir);
    if (dir.startsWith('mipmap-anydpi')) { fs.rmSync(full, { recursive: true, force: true }); continue; }
    for (const f of fs.readdirSync(full)) {
      if (f.endsWith('.png')) fs.copyFileSync(icono, path.join(full, f));
      else if (f.endsWith('.webp')) { fs.rmSync(path.join(full, f)); fs.copyFileSync(icono, path.join(full, f.replace(/\.webp$/, '.png'))); }
    }
  }
  console.log('Ícono reemplazado');
} else {
  console.log('No se encontró icon-512.png: se deja el ícono por defecto');
}

// ---------- Código nativo: reconocer la radio Bluetooth de cada auto ----------
const cfgApp = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'capacitor.config.json'), 'utf8'));
const PKG = cfgApp.appId;
const javaDir = path.join(main, 'java', ...PKG.split('.'));
fs.mkdirSync(javaDir, { recursive: true });
for (const f of fs.readdirSync(javaDir)) if (/^MainActivity\.(kt|java)$/.test(f)) fs.rmSync(path.join(javaDir, f));

fs.writeFileSync(path.join(javaDir, 'MainActivity.java'), `package ${PKG};

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(BtCarPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`);

fs.writeFileSync(path.join(javaDir, 'BtCarPlugin.java'), `package ${PKG};

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.Iterator;
import java.util.Set;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "BtCar",
    permissions = {
        @Permission(alias = "bt", strings = { Manifest.permission.BLUETOOTH_CONNECT }),
        @Permission(alias = "notif", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class BtCarPlugin extends Plugin {
    static BtCarPlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("btcar", Context.MODE_PRIVATE);
    }

    static JSONObject readMap(Context c) {
        try {
            return new JSONObject(prefs(c).getString("map", "{}"));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    void carConnected(String car) {
        JSObject o = new JSObject();
        o.put("car", car);
        notifyListeners("carConnected", o, false);
    }

    @PluginMethod
    public void getPending(PluginCall call) {
        SharedPreferences p = prefs(getContext());
        String car = p.getString("pendingCar", null);
        long ts = p.getLong("pendingTs", 0);
        p.edit().remove("pendingCar").remove("pendingTs").apply();
        JSObject r = new JSObject();
        if (car != null && System.currentTimeMillis() - ts < 30L * 60L * 1000L) {
            r.put("car", car);
            r.put("ts", ts);
        }
        call.resolve(r);
    }

    @PluginMethod
    public void listPaired(PluginCall call) {
        boolean faltaBt = Build.VERSION.SDK_INT >= 31 && getPermissionState("bt") != PermissionState.GRANTED;
        boolean faltaNotif = Build.VERSION.SDK_INT >= 33 && getPermissionState("notif") != PermissionState.GRANTED;
        if (faltaBt || faltaNotif) {
            requestPermissionForAliases(new String[] { "bt", "notif" }, call, "permisosListos");
            return;
        }
        listar(call);
    }

    @PermissionCallback
    private void permisosListos(PluginCall call) {
        if (Build.VERSION.SDK_INT >= 31 && getPermissionState("bt") != PermissionState.GRANTED) {
            call.reject("Permiso de Bluetooth denegado", "NO_PERMISSION");
            return;
        }
        listar(call);
    }

    private void listar(PluginCall call) {
        try {
            BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
            BluetoothAdapter ad = bm == null ? null : bm.getAdapter();
            JSArray arr = new JSArray();
            if (ad != null) {
                Set<BluetoothDevice> ds = ad.getBondedDevices();
                if (ds != null) {
                    for (BluetoothDevice d : ds) {
                        JSObject o = new JSObject();
                        o.put("name", d.getName());
                        o.put("address", d.getAddress());
                        arr.put(o);
                    }
                }
            }
            JSObject r = new JSObject();
            r.put("devices", arr);
            r.put("map", mapa());
            call.resolve(r);
        } catch (SecurityException e) {
            call.reject("Permiso de Bluetooth denegado", "NO_PERMISSION");
        }
    }

    private JSObject mapa() {
        JSONObject m = readMap(getContext());
        JSObject o = new JSObject();
        Iterator<String> it = m.keys();
        while (it.hasNext()) {
            String k = it.next();
            o.put(k, m.optString(k, ""));
        }
        return o;
    }

    @PluginMethod
    public void setCar(PluginCall call) {
        String address = call.getString("address");
        String car = call.getString("car", "");
        if (address == null || address.isEmpty()) {
            call.reject("Falta la dirección del dispositivo");
            return;
        }
        try {
            JSONObject m = readMap(getContext());
            if (car == null || car.isEmpty()) m.remove(address);
            else m.put(address, car);
            prefs(getContext()).edit().putString("map", m.toString()).apply();
            JSObject r = new JSObject();
            r.put("map", mapa());
            call.resolve(r);
        } catch (Exception e) {
            call.reject("No se pudo guardar");
        }
    }
}
`);

fs.writeFileSync(path.join(javaDir, 'BtReceiver.java'), `package ${PKG};

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.bluetooth.BluetoothDevice;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

public class BtReceiver extends BroadcastReceiver {
    static final String CANAL = "bienvenida";

    @Override
    public void onReceive(Context c, Intent i) {
        if (!BluetoothDevice.ACTION_ACL_CONNECTED.equals(i.getAction())) return;
        BluetoothDevice d = i.getParcelableExtra(BluetoothDevice.EXTRA_DEVICE);
        if (d == null) return;
        String address;
        try {
            address = d.getAddress();
        } catch (SecurityException e) {
            return;
        }
        String car = BtCarPlugin.readMap(c).optString(address, "");
        if (car.isEmpty()) return;

        BtCarPlugin.prefs(c).edit().putString("pendingCar", car).putLong("pendingTs", System.currentTimeMillis()).apply();
        if (BtCarPlugin.instance != null) {
            try {
                BtCarPlugin.instance.carConnected(car);
            } catch (Exception e) {
                // la app no está abierta: queda la notificación
            }
        }
        avisar(c, car);
    }

    private void avisar(Context c, String car) {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null && nm.getNotificationChannel(CANAL) == null) {
                    nm.createNotificationChannel(new NotificationChannel(CANAL, "Bienvenida al auto", NotificationManager.IMPORTANCE_HIGH));
                }
            }
            Intent abrir = new Intent(c, MainActivity.class);
            abrir.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent pi = PendingIntent.getActivity(c, 0, abrir, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            String nombre = "Toyota".equals(car) ? "la RAV4" : "el " + car;
            NotificationCompat.Builder b = new NotificationCompat.Builder(c, CANAL)
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setContentTitle("¡Bienvenida! Estás en " + nombre)
                .setContentText("Toca para iniciar el viaje.")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
                .setAutoCancel(true)
                .setContentIntent(pi);
            NotificationManagerCompat.from(c).notify(4201, b.build());
        } catch (SecurityException e) {
            // sin permiso de notificaciones
        }
    }
}
`);
console.log('Código Bluetooth agregado en ' + javaDir);
