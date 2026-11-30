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
  'android.permission.WAKE_LOCK'
];
const faltan = permisos.filter(p => !m.includes(`"${p}"`))
  .map(p => `    <uses-permission android:name="${p}" />`).join('\n');
if (faltan) m = m.replace('<application', faltan + '\n    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n\n    <application');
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
