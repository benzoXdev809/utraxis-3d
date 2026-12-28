/**
 * =============================================================================
 * Opened Files
 * =============================================================================
 *
 * The desktop app receives files through the system's "Open with". Nothing
 * here runs in a browser.
 */

/** The block sent by the app: see `pack` in packages/desktop/src-tauri/src/lib.rs */
export function unpackFiles(buffer: ArrayBuffer): File[] {
  const view = new DataView(buffer);
  let at = 0;
  const number = () => {
    const value = view.getUint32(at, true);
    at += 4;
    return value;
  };
  const block = () => {
    const length = number();
    const data = new Uint8Array(buffer, at, length);
    at += length;
    return data;
  };
  return Array.from({ length: number() }, () => {
    const name = new TextDecoder().decode(block());
    return new File([block()], name);
  });
}

/** Calls `onFiles` with every batch the system asks to open. Returns a way to stop. */
export function watchOpenedFiles(onFiles: (files: File[]) => void, onError: (message: string) => void): () => void {
  let stopped = false;
  let unlisten: (() => void) | undefined;
  const start = async () => {
    const [{ invoke }, { listen }] = await Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/api/event")]);
    const take = async () => {
      // A stopped watcher must not take files meant for the next one
      if (stopped) return;
      try {
        const files = unpackFiles(await invoke<ArrayBuffer>("take_opened_files"));
        if (files.length > 0) onFiles(files);
      } catch (error) {
        onError(error instanceof Error ? error.message : String(error));
      }
    };
    const stop = await listen("open-file", take);
    if (stopped) return stop();
    unlisten = stop;
    await take();
  };
  void start().catch(() => onError("The file could not be opened."));
  return () => {
    stopped = true;
    unlisten?.();
  };
}
