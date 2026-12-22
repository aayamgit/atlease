// Applies patches/ to node_modules after install. The only patch is for the mobile app's
// Cashfree SDK (Android build), so where patch-package is not installed (e.g. a web deploy that
// skips dev tools) this step is skipped instead of failing the whole install.
const { spawnSync } = require('node:child_process');

let cli;
try {
  cli = require.resolve('patch-package/dist/index.js');
} catch {
  console.log('postinstall: patch-package is not installed here, skipping patches (only the mobile app needs them).');
  process.exit(0);
}
const result = spawnSync(process.execPath, [cli], { stdio: 'inherit' });
process.exit(result.status ?? 1);
