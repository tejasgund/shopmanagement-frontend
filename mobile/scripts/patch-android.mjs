// mobile/scripts/patch-android.mjs
// Small, repeatable edits to the generated android/ project (it is
// re-created on every GitHub build, so the edits live here):
//   • camera permission — the tenant meter-photo and the admin "collect
//     reading" inputs open the camera;
//   • version number — versionCode from env VERSION_CODE (GitHub run
//     number, so every APK installs as an update), versionName from
//     env APP_VERSION or package.json;
//   • UPI: native/UpiIntentPlugin.java is copied in and registered in
//     MainActivity, so Razorpay can open GPay / PhonePe / Paytm;
//   • phone notifications: google-services.json (if present in mobile/) is
//     copied into android/app, plus a white bell icon, the brand colour and
//     the "general" channel as Firebase's defaults.
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const mobile = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(mobile, 'package.json'), 'utf8'));
const manifestPath = join(mobile, 'android/app/src/main/AndroidManifest.xml');
const gradlePath = join(mobile, 'android/app/build.gradle');
if (!existsSync(manifestPath) || !existsSync(gradlePath)) {
  console.error('android/ project not found — run "npx cap add android" first.');
  process.exit(1);
}

let manifest = readFileSync(manifestPath, 'utf8');
const addBeforeApp = [
  '<uses-permission android:name="android.permission.CAMERA" />',
  '<uses-feature android:name="android.hardware.camera" android:required="false" />',
].filter((line) => !manifest.includes(line.split(' ')[1] + ' ' + line.split(' ')[2]) && !manifest.includes(line));
if (addBeforeApp.length) {
  manifest = manifest.replace(/(\s*)<application/, `$1${addBeforeApp.join('$1')}$1<application`);
  writeFileSync(manifestPath, manifest);
}

const versionCode = Math.max(1, parseInt(process.env.VERSION_CODE || '1', 10) || 1);
const versionName = String(process.env.APP_VERSION || pkg.version).replace(/"/g, '');
let gradle = readFileSync(gradlePath, 'utf8');
gradle = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
  .replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);
writeFileSync(gradlePath, gradle);

// UPI intent plugin
const appId = JSON.parse(readFileSync(join(mobile, 'capacitor.config.json'), 'utf8')).appId;
const javaDir = join(mobile, 'android/app/src/main/java', ...appId.split('.'));
const mainActivityPath = join(javaDir, 'MainActivity.java');
if (!existsSync(mainActivityPath)) { console.error(`MainActivity not found at ${mainActivityPath}`); process.exit(1); }
mkdirSync(javaDir, { recursive: true });
writeFileSync(join(javaDir, 'UpiIntentPlugin.java'),
  readFileSync(join(mobile, 'native/UpiIntentPlugin.java'), 'utf8').replace('package __PACKAGE__;', `package ${appId};`));
let main = readFileSync(mainActivityPath, 'utf8');
if (!main.includes('registerPlugin(UpiIntentPlugin.class)')) {
  const re = /(protected void onCreate\(Bundle savedInstanceState\)\s*\{)/;
  if (!re.test(main)) { console.error('MainActivity.onCreate not found — cannot register UpiIntentPlugin'); process.exit(1); }
  // Plugins must be registered before super.onCreate().
  main = main.replace(re, '$1\n        registerPlugin(UpiIntentPlugin.class);');
  writeFileSync(mainActivityPath, main);
}

// Phone notifications (Firebase)
const gsSrc = join(mobile, 'google-services.json');
const push = existsSync(gsSrc);
if (push) copyFileSync(gsSrc, join(mobile, 'android/app/google-services.json'));
const res = join(mobile, 'android/app/src/main/res');
mkdirSync(join(res, 'drawable'), { recursive: true });
mkdirSync(join(res, 'values'), { recursive: true });
writeFileSync(join(res, 'drawable/ic_stat_notify.xml'), `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp"
    android:viewportWidth="24" android:viewportHeight="24">
  <path android:fillColor="#FFFFFFFF"
      android:pathData="M12,22c1.1,0 2,-0.9 2,-2h-4c0,1.1 0.89,2 2,2zM18,16v-5c0,-3.07 -1.64,-5.64 -4.5,-6.32V4c0,-0.83 -0.67,-1.5 -1.5,-1.5s-1.5,0.67 -1.5,1.5v0.68C7.63,5.36 6,7.92 6,11v5l-2,2v1h16v-1l-2,-2z"/>
</vector>
`);
writeFileSync(join(res, 'values/notify_colors.xml'), `<?xml version="1.0" encoding="utf-8"?>
<resources><color name="notify_accent">#4F46E5</color></resources>
`);
manifest = readFileSync(manifestPath, 'utf8');
if (!manifest.includes('default_notification_icon')) {
  const meta = [
    '<meta-data android:name="com.google.firebase.messaging.default_notification_icon" android:resource="@drawable/ic_stat_notify" />',
    '<meta-data android:name="com.google.firebase.messaging.default_notification_color" android:resource="@color/notify_accent" />',
    '<meta-data android:name="com.google.firebase.messaging.default_notification_channel_id" android:value="general" />',
  ];
  manifest = manifest.replace(/(<application[^>]*>)/, `$1\n        ${meta.join('\n        ')}`);
  writeFileSync(manifestPath, manifest);
}

console.log(`android patched · versionCode ${versionCode} · versionName ${versionName} · camera permission ${manifest.includes('android.permission.CAMERA') ? 'on' : 'MISSING'} · UPI plugin registered · notifications ${push ? 'ON (google-services.json copied)' : 'off'}`);
