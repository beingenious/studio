const fs = require('fs');

const FOUR_HOURS = 1000 * 60 * 60 * 4;
// Squirrel.Mac unpacks each attempt into a random folder; one message per failure keeps
// retries of the same refusal together.
const SQUIRREL_FOLDER = /\/update\.[^/]+\//g;

// Recognized by code: Squirrel.Mac's messages follow the system language. Its extraction
// errors are the exception: their message is the output of ditto, which is always English.
const isDiskFull = (error) => !!error && (
  error.code === 'ENOSPC'
  || (error.domain === 'NSPOSIXErrorDomain' && error.code === 28)
  || (error.domain === 'NSCocoaErrorDomain' && error.code === 640)
  || (error.domain === 'SQRLZipArchiverErrorDomain'
    && String(error.message).includes('No space left on device'))
);

// Expected while Studio runs from the disk image or Downloads: not a fault.
const isReadOnlyVolume = (error) => !!error
  && error.domain === 'SQRLUpdaterErrorDomain' && error.code === 8;

// Squirrel.Mac's wording, in English whatever the system language and without a code, when
// macOS cannot read the signature of the running app.
const NO_SIGNATURE = 'Could not get code signature for running application';

// Tells one file from another under the same path. `false` when nothing is there, `null`
// when the file cannot be looked at.
const identity = (path) => {
  try {
    const { dev, ino } = fs.statSync(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch (error) {
    return error.code === 'ENOENT' ? false : null;
  }
};

// Checks for updates at startup and every four hours where the installation can update
// itself. Download failures are reported as handled errors; check failures (offline,
// proxy, DNS) stay silent and are retried at the next check. A full disk is the one
// failure the user can fix: warnDiskFull tells them, once per launch.
module.exports = function autoUpdate(
  autoUpdater,
  report,
  warnDiskFull,
  executable = process.execPath,
) {
  if (!autoUpdater.isUpdaterActive()) return null;

  // macOS cannot read the signature of an app deleted or replaced while it runs, and
  // nothing can be installed from that process: expected, the copy on disk updates at
  // its next launch. Any other cause of that error is a fault.
  const launched = identity(executable);
  const isLaunchedCopyGone = (error) => {
    if (!launched || !error || error.message !== NO_SIGNATURE) return false;
    const current = identity(executable);
    return current !== null && current !== launched;
  };
  const isExpected = (error) => isReadOnlyVolume(error) || isLaunchedCopyGone(error);

  let warned = false;
  autoUpdater.on('error', (error) => {
    if (warned || !isDiskFull(error)) return;
    warned = true;
    Promise.resolve().then(warnDiskFull).catch(() => {});
  });

  if (autoUpdater.nativeUpdater) {
    autoUpdater.nativeUpdater.on('error', (error) => {
      if (isExpected(error)) return;
      if (error && typeof error.message === 'string') {
        // eslint-disable-next-line no-param-reassign
        error.message = error.message.replace(SQUIRREL_FOLDER, '/update.*/');
      }
      report(error);
    });
  }

  const check = () => autoUpdater.checkForUpdates().then(
    (result) => result && result.downloadPromise
      && result.downloadPromise.catch((error) => {
        if (!isExpected(error)) report(error);
      }),
    () => {},
  );
  check();
  return setInterval(check, FOUR_HOURS);
};
