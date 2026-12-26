/**
 * How to switch on USB debugging per brand. Menu names differ a little between versions, so the
 * words people have to look for matter more than the exact path.
 */
export interface PhoneBrandGuide {
  id: string
  label: string
  /** Recognises the names Android reports for this brand. */
  names?: RegExp
  /** Where to tap seven times to unlock developer options. */
  unlock: string
  /** Where the USB debugging switch is afterwards. */
  enable: string
  /** A second switch this brand needs before a PC may tap the screen. */
  extra?: string
}

export const PHONE_BRANDS: readonly PhoneBrandGuide[] = [
  {
    id: 'samsung',
    label: 'Samsung',
    names: /samsung|galaxy|^sm[ -]/i,
    unlock: 'Pengaturan → Tentang ponsel → Informasi perangkat lunak, lalu ketuk Nomor versi 7 kali',
    enable: 'Pengaturan → Opsi pengembang, lalu nyalakan Debugging USB',
  },
  {
    id: 'xiaomi',
    label: 'Xiaomi / Redmi / POCO',
    names: /xiaomi|redmi|poco|^mi /i,
    unlock: 'Pengaturan → Tentang ponsel, lalu ketuk Versi OS atau Versi MIUI 7 kali',
    enable: 'Pengaturan → Setelan tambahan → Opsi pengembang, lalu nyalakan Debugging USB',
    extra: 'Nyalakan juga Debugging USB (Setelan keamanan). Tanpa ini HP terbaca, tapi tidak bisa digerakkan.',
  },
  {
    id: 'oppo',
    label: 'OPPO / realme',
    names: /oppo|realme|^cph|^rmx/i,
    unlock: 'Pengaturan → Tentang perangkat → Versi, lalu ketuk Nomor versi 7 kali',
    enable: 'Pengaturan → Setelan sistem → Opsi pengembang, lalu nyalakan Debugging USB',
    extra: 'Nyalakan juga Nonaktifkan pemantauan izin. Tanpa ini HP terbaca, tapi tidak bisa digerakkan.',
  },
  {
    id: 'vivo',
    label: 'vivo',
    names: /vivo|^v\d{4}/i,
    unlock: 'Pengaturan → Tentang ponsel → Versi perangkat lunak, lalu ketuk Nomor versi 7 kali',
    enable: 'Pengaturan → Sistem → Opsi pengembang, lalu nyalakan Debugging USB',
  },
  {
    id: 'other',
    label: 'Merek lain',
    unlock: 'Pengaturan → Tentang ponsel, lalu ketuk Nomor versi (Build number) 7 kali',
    enable: 'Pengaturan → Opsi pengembang, lalu nyalakan Debugging USB',
  },
]

/** Best guess from the phone's own name; people can still pick another brand. */
export function guessPhoneBrand(name: string | undefined): PhoneBrandGuide {
  return PHONE_BRANDS.find((brand) => name && brand.names?.test(name)) ?? PHONE_BRANDS[0]
}
