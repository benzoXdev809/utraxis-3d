/**
 * =============================================================================
 * Save File
 * =============================================================================
 *
 * One way to save any export. Browsers download the file; the desktop app asks
 * where to put it with the system's own dialog.
 */

/** True inside the installed desktop app */
export const isDesktop = process.env.NEXT_PUBLIC_DESKTOP === "1";

/** Resolves to false when the user cancels. Rejects when writing fails. */
export async function saveFile(data: Blob, filename: string): Promise<boolean> {
  if (isDesktop) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<boolean>("save_file", new Uint8Array(await data.arrayBuffer()), {
      headers: { "x-filename": encodeURIComponent(filename) },
    });
  }
  const url = URL.createObjectURL(data);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
