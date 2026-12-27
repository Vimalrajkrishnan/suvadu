const path = require('path');
const fs = require('fs');

/**
 * electron-builder afterPack hook:
 * Locks down Electron runtime fuses so attackers (or automated scripts) cannot
 * use ELECTRON_RUN_AS_NODE, NODE_OPTIONS, --inspect, or swap out app.asar.
 *
 * NOTE on EnableEmbeddedAsarIntegrityValidation:
 * electron-builder v24 on Windows does not always emit the integrity PE resource
 * unless supported for the target Electron version; verify packaged launch in
 * smoke_packaged.js.
 */
exports.default = async function afterPack(context) {
  const { flipFuses, FuseVersion, FuseV1Options } = await import('@electron/fuses');
  const productFilename = context.packager.appInfo.productFilename;
  const appOutDir = context.appOutDir;

  let executablePath;
  if (context.electronPlatformName === 'win32') {
    executablePath = path.join(appOutDir, `${productFilename}.exe`);
  } else if (context.electronPlatformName === 'darwin') {
    executablePath = path.join(appOutDir, `${productFilename}.app`);
  } else {
    executablePath = path.join(appOutDir, productFilename);
  }

  if (!fs.existsSync(executablePath)) {
    throw new Error(`[afterPack] Executable not found for fuse flipping: ${executablePath}`);
  }

  console.log(`[afterPack] Flipping Electron fuses on: ${executablePath}`);

  await flipFuses(executablePath, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });

  console.log('[afterPack] Electron fuses successfully locked.');
};
