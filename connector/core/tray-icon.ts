/** Tray icon size in pixels; Windows shows it at 16 and uses the rest on sharper screens. */
export const TRAY_ICON_SIZE = 32

const BLUE = [235, 99, 37, 255] // BGRA, the order Electron expects on Windows
const WHITE = [255, 255, 255, 255]

/** Whether a pixel centre lies inside a box with rounded corners. */
function inside(x: number, y: number, left: number, top: number, right: number, bottom: number, radius: number): boolean {
  const dx = Math.max(left + radius - x, x - (right - radius), 0)
  const dy = Math.max(top + radius - y, y - (bottom - radius), 0)
  return dx * dx + dy * dy <= radius * radius
}

/**
 * A white phone on a blue tile, drawn in code because an update replaces only the app's script and
 * could not bring an image file along.
 */
export function drawTrayIcon(): Buffer {
  const pixels = Buffer.alloc(TRAY_ICON_SIZE * TRAY_ICON_SIZE * 4)
  for (let row = 0; row < TRAY_ICON_SIZE; row += 1) {
    for (let column = 0; column < TRAY_ICON_SIZE; column += 1) {
      const x = column + 0.5
      const y = row + 0.5
      if (!inside(x, y, 0, 0, 32, 32, 7)) continue
      const phone = inside(x, y, 9, 4, 23, 28, 3)
      const screen = x > 11 && x < 21 && y > 7 && y < 22
      const button = x > 14 && x < 18 && y > 24 && y < 26
      pixels.set(phone && !screen && !button ? WHITE : BLUE, (row * TRAY_ICON_SIZE + column) * 4)
    }
  }
  return pixels
}
