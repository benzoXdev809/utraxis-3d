/**
 * FFmpeg can take the address of a custom worker. The editor never gives one,
 * but Turbopack stops the build on this address it can't know in advance.
 */
module.exports = (source) =>
  source.replaceAll("new URL(classWorkerURL", "new URL(/* turbopackIgnore: true */ classWorkerURL");
