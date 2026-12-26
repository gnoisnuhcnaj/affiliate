import { expect, it } from 'vitest'
import { drawTrayIcon, TRAY_ICON_SIZE } from '@/connector/core/tray-icon'

it('draws a filled tile with a phone on it, not an empty outline', () => {
  const pixels = drawTrayIcon()
  const at = (x: number, y: number) => [...pixels.subarray((y * TRAY_ICON_SIZE + x) * 4, (y * TRAY_ICON_SIZE + x) * 4 + 4)]
  expect(pixels).toHaveLength(TRAY_ICON_SIZE * TRAY_ICON_SIZE * 4)
  expect(at(0, 0)).toEqual([0, 0, 0, 0])
  expect(at(4, 16)).toEqual([235, 99, 37, 255])
  expect(at(10, 16)).toEqual([255, 255, 255, 255])
  const filled = pixels.filter((_, index) => index % 4 === 3 && pixels[index] === 255).length
  expect(filled / (TRAY_ICON_SIZE * TRAY_ICON_SIZE)).toBeGreaterThan(0.9)
})
