/**
 * =============================================================================
 * Logo Pixels
 * =============================================================================
 *
 * The logo of Utraxis 3D on a grid of 64 cells: what the pixel drawing shows
 * until someone draws their own.
 */

/** Cells across that the pixel drawing can have */
export const GRID_SIZES = [16, 32, 48, 64] as const;

/** Cells across a drawing, kept as one "0" or "1" per cell, row by row */
export const gridSizeOf = (pixels: string): number => Math.round(Math.sqrt(pixels.length));

/** One row of 64 cells each, four cells to a digit */
const ROWS = [
  "0000000000000000", "0000000000000000", "0000000180000000", "00000007e0000000",
  "0000000ff0000000", "00000013c8000000", "0000001c38000000", "0000001e78000000",
  "0000001e78000000", "0000001e78000000", "0000001e78000000", "0018001e78000000",
  "007e001e7807c000", "00ff001e781ff000", "013c801e787fc000", "01c1801e79ff3e00",
  "01e7801e67feff00", "01f7801e4ff9ff80", "01f7801e3fe7ff80", "01f7801cff9fff80",
  "01f78013fe7fff80", "01f7800ff9ff8f80", "01f78007e7fe6f80", "01f780199ff9e780",
  "01f7801e7fe3ef00", "01f7801e7f83ef00", "01f7801e7e03ef00", "01f7801e7807ef00",
  "01f780066007de00", "01f78018480fde00", "01f7801c380fbc00", "01f7801e7807bc00",
  "01f7801e78737800", "01f7801e79fc7800", "01f7801e7bfcf000", "01f7801e79f3fc00",
  "01f7801e7a4ffe00", "01f7801e7b9fff00", "01f7801e7bbfff00", "01f7801e7bbfff80",
  "01f7801e7bbc1f80", "01f7801e79b9cf80", "01f7801e7821ef80", "01f6401e7801ef80",
  "01f1f01e7801e780", "01f7fc1e7803ef80", "01f9fe1e7807ef00", "01feff9e7807ef00",
  "01ff3fde781fdf00", "007fcfbef07fde00", "001ff07ef0ff3e00", "000ffffee3fcfc00",
  "0003fffecff9f800", "0000fffd3fe7f000", "00003ff8ff9fe000", "00000ff3fe7fc000",
  "0000000ff9ff8000", "000001ffe7fe0000", "0000007ffff80000", "0000003fffe00000",
  "0000000fff800000", "00000003fe000000", "0000000000000000", "0000000000000000",
];

export const LOGO_PIXELS = ROWS
  .map((row) => [...row].map((digit) => parseInt(digit, 16).toString(2).padStart(4, "0")).join(""))
  .join("");
