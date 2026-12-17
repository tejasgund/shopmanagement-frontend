// mobile/scripts/patch-android.mjs
// Small, repeatable edits to the generated android/ project (it is
// re-created on every GitHub build, so the edits live here):
//   • camera permission — the tenant meter-photo and the admin "collect
//     reading" inputs open the camera;
//   • version number — versionCode from env VERSION_CODE (GitHub run
//     number, so every APK installs as an update), versionName from
//     env APP_VERSION or package.json;
//   • UPI: native/UpiIntentPlugin.java is copied in and registered in
//     MainActivity, so Razorpay can open GPay / PhonePe / Paytm.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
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

console.log(`android patched · versionCode ${versionCode} · versionName ${versionName} · camera permission ${manifest.includes('android.permission.CAMERA') ? 'on' : 'MISSING'} · UPI plugin registered`);
