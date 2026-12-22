# Akses agent Mac ke desktop Windows kantor

**Riset sumber primer · 14 November 2026**

## Rekomendasi

Untuk uji coba paling kecil tanpa memasang software baru, gunakan **Chrome Remote Desktop (CRD) yang sudah diotorisasi, dibuka di Ego Browser**, lalu biarkan manusia mengawasi desktop Windows yang sedang aktif dan tidak terkunci. Ego Browser memiliki API screenshot, mouse, dan keyboard untuk halaman visual/canvas. Karena itu, agent *mungkin* dapat mengoperasikan remote desktop yang dirender CRD di browser. **Kompatibilitas ini belum diuji dan tidak dijamin oleh Google atau Ego Browser.** Jangan anggap berhasil sebelum uji aman.

Jika akses GUI lewat browser terbukti rapuh, atau perlu antarmuka MCP yang konsisten untuk GUI sekaligus terminal, opsi berikutnya adalah **Windows-MCP yang berjalan lokal di Windows**, dikonfigurasi dengan tool minimal dan dipanggil dari sesi Mac melalui transport privat terautentikasi. Ini lebih terintegrasi, tetapi menambah software berhak luas dan konfigurasi keamanan pada PC kantor. Dapatkan persetujuan pemilik/IT sebelum pemasangan atau konfigurasi.

Untuk terminal saja, **OpenSSH Server Windows melalui jaringan Tailscale** merupakan jalur terpisah yang lebih sederhana. SSH memberi shell jarak jauh, bukan kendali mouse/keyboard desktop yang sedang berjalan. Tailscale SSH sendiri tidak mendukung Windows sebagai server.

## Apa yang tersedia di sesi Mac ini

- `/usr/bin/ssh` tersedia, tetapi keberadaan klien SSH tidak membuktikan bahwa PC Windows memiliki `sshd`, alamat Tailscale, kredensial, atau akses yang telah diotorisasi.
- Ego Browser tersedia. Panduannya mengekspos `page.screenshot()`, `page.mouse.*`, `page.keyboard.*`, dan `page.cdp()` untuk halaman visual seperti canvas. Ini cukup untuk mencoba mengirim input ke halaman remote-desktop, **bukan bukti bahwa CRD menerima atau meneruskan input tersebut**.
- Belum ada sesi Windows/CRD yang terhubung dan belum ada Windows desktop/MCP tool yang terdaftar pada sesi ini. Tailscale CLI tidak ditemukan.
- Tidak ada PC yang dihubungi, software yang dipasang, pengaturan yang diubah, atau paid model call yang dilakukan untuk riset ini.

## Opsi dibandingkan

| Jalur | GUI Windows | Terminal | Penilaian |
|---|---|---|---|
| CRD di Ego Browser | Potensial melalui screenshot + input ke halaman remote; **belum diuji** | Buka Windows Terminal/PowerShell dalam desktop remote | Pilot tercepat jika CRD sudah disiapkan dan diizinkan. Bergantung pada fokus tab, sesi remote aktif, dan penerimaan input oleh client CRD. |
| Tailscale + OpenSSH Server Windows | Tidak dengan SSH sendiri | Ya, melalui shell jarak jauh | Cocok untuk tugas terminal. Memerlukan server Windows dan akses jaringan/kredensial yang sah; tidak mengendalikan desktop interaktif. |
| Windows-MCP di Windows | Ya, menyediakan tools input dan screenshot | Ya, termasuk tool PowerShell | Paling dekat dengan integrasi agent/MCP yang lengkap, tetapi permukaan aksesnya luas. Perlu pemasangan dan konfigurasi di Windows serta endpoint MCP yang aman. |
| Microsoft Power Automate Desktop | Mengotomasi UI melalui desktop flow | Bukan terminal agent umum | Lebih tepat untuk proses UI berulang yang didefinisikan eksplisit. Mode unattended membuat sesi RDP tersendiri dan bukan cara menghubungkan agent Mac ke desktop yang sedang dipakai. |
| Anthropic API computer use | Bergantung pada executor yang dibuat pemanggil | Tidak menyediakan terminal Windows dengan sendirinya | Dokumentasi API menjelaskan toolset dan executor client-side, bukan akses otomatis dari Claude Code ke PC kantor. Tidak ada pernyataan resmi eksplisit bahwa Windows native didukung atau dilarang. |

## Rincian dan batas penting

### CRD + Ego Browser: pilot minimal

Google mendokumentasikan CRD untuk host Windows, macOS, dan Linux; setup remote access dilakukan melalui browser dan PIN. Google menyebut sesi remote terenkripsi. Akses CRD tetap memberikan kendali luas atas aplikasi dan isi komputer kepada pihak yang tersambung. [Google: set up Chrome Remote Desktop](https://support.google.com/chrome/answer/1649523?hl=en)

Ego Browser mendokumentasikan screenshot, pointer, keyboard, serta CDP untuk halaman visual/canvas. Maka CRD di browser adalah **jalur yang masuk akal untuk dites**, bukan integrasi yang sudah tervalidasi. Tidak ada uji nyata terhadap CRD dalam riset ini. Bila halaman CRD tidak meneruskan input browser, jangan menyiasati kontrol/permission; hentikan dan pilih integrasi yang disetujui.

Uji awal yang disarankan: user/IT membuka koneksi CRD dan mempertahankan Windows dalam sesi pengguna biasa yang aktif; agent mengamati layar, lalu melakukan hanya satu tindakan aman yang disetujui, misalnya membuka Notepad dan mengetik teks sementara. Untuk terminal, tindakan awal harus berupa perintah baca-saja yang disetujui. Verifikasi hasil lewat layar, lalu tutup tanpa menyimpan. Jangan masukkan password/token ke chat, prompt, clipboard, atau shell history.

### Tailscale + OpenSSH: jalur terminal saja

Microsoft mendokumentasikan OpenSSH Server sebagai Windows optional feature pada Windows 10 (build 1809+) dan Windows Server 2019+, termasuk konfigurasi service `sshd`, firewall, dan login shell. Microsoft juga mendokumentasikan public-key authentication untuk local/Active Directory accounts, perlindungan private key, dan lokasi `authorized_keys` yang berbeda bagi user administrator. Remote session yang memakai key **tidak memiliki kredensial user untuk outbound authentication**. [Microsoft: OpenSSH Server for Windows](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_install_firstuse) · [Microsoft: key-based authentication](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_keymanagement)

Tailscale menyatakan Tailscale SSH server berjalan pada Linux dan macOS CLI tertentu, **bukan Windows**. Windows dapat menjadi client Tailscale, tetapi untuk Windows server gunakan OpenSSH biasa di atas jaringan Tailscale; autentikasi SSH tetap dikelola OpenSSH, bukan digantikan Tailscale SSH. [Tailscale: Tailscale SSH](https://tailscale.com/kb/1193/tailscale-ssh)

OpenSSH berguna untuk command-line work, tetapi Microsoft mendokumentasikan sesi login shell, bukan jembatan ke desktop pengguna yang sedang berjalan. Jangan memperlakukan SSH session sebagai akses GUI; RDP/CRD atau Windows UI automation merupakan jalur berbeda.

### Windows-MCP (CursorTouch)

Repository Windows-MCP mendokumentasikan 21 tool: `Click`, `Type`, `Scroll`, `Move`, `Shortcut`, `Wait`, `WaitFor`, `ControlStatus`, `DisplayInventory`, `Screenshot`, `Snapshot`, `App`, `PowerShell`, `FileSystem`, `Scrape`, `MultiSelect`, `MultiEdit`, `Clipboard`, `Process`, `Notification`, dan `Registry`. Server berjalan pada Windows 10/11 dengan Python 3.14+ dan `uv`. `stdio` adalah default; juga ada SSE dan Streamable HTTP. Repository merekomendasikan Streamable HTTP untuk network deployment. [README: tools](https://github.com/CursorTouch/Windows-MCP/blob/main/README.md#mcp-tools) · [Requirements/install](https://github.com/CursorTouch/Windows-MCP/blob/main/README.md#️installation) · [Transport](https://github.com/CursorTouch/Windows-MCP/blob/main/README.md#transport-options)

README mendokumentasikan bearer auth, IP allowlist, TLS, batasan origin/Host, OAuth Authorization Code dengan PKCE, dan pilihan allow/exclude tools. **Tool default luas dan server bukan sandbox.** PowerShell, filesystem, process, dan registry berpotensi membuat perubahan besar. Koordinasi desktop/takeover bukan security boundary, dan input takeover tidak menjamin perintah eksternal yang sudah berjalan berhenti. `relaxed` hanya meng-gate sebagian operasi; `strict` meng-gate hampir semua tool kecuali `ControlStatus`, tetapi countdown consent yang tidak dijawab tetap mengizinkan aksi lanjut. Telemetry anonymized menyala secara default dan README menyediakan opt-out. Baca dan setel batas tersebut, jangan mengandalkan nama MCP sebagai isolasi. [README: security/access control](https://github.com/CursorTouch/Windows-MCP/blob/main/README.md#-security--access-control) · [Desktop policies](https://github.com/CursorTouch/Windows-MCP/blob/main/README.md#desktop-gate-policies) · [Telemetry](https://github.com/CursorTouch/Windows-MCP/blob/main/README.md#telemetry) · [MIT license](https://github.com/CursorTouch/Windows-MCP/blob/main/LICENSE.md) · [Releases](https://github.com/CursorTouch/Windows-MCP/releases) (rilis yang ditandai latest saat riset: v0.8.9, 12 Nov; status latest bukan bukti jaminan production-ready)

Untuk klien Mac, Windows-MCP harus berjalan di Windows dan diekspos melalui transport network MCP yang dikonfigurasi dengan autentikasi dan TLS. Claude Code mendukung remote MCP via HTTP/Streamable HTTP, sehingga penghubungan teknis dimungkinkan bila endpoint dapat dijangkau; **belum dikonfigurasi pada sesi ini dan jangan membuka listener ke internet**. Jika tersedia, batasi jalur ke tailnet/firewall yang dikelola IT dan gunakan bearer credential terpisah yang bisa dicabut. Pilih hanya tool yang diperlukan; berikan user Windows khusus non-admin tanpa secrets/data tak terkait; mulai dengan manusia mengawasi sesi aktif. Jangan matikan UAC untuk membuat automation bekerja. Windows-MCP sendiri bukan model, tetapi pemanggilan tool oleh sesi agent tetap memakai sesi/token model normal; agent/model terpisah di Windows dapat menimbulkan biaya model terpisah. [Claude Code: remote MCP servers](https://code.claude.com/docs/en/mcp#option-1-add-a-remote-http-server) · [Claude Code: MCP configuration](https://code.claude.com/docs/en/mcp) 

### UAC, aplikasi elevated, dan sesi terkunci

Microsoft mendokumentasikan bahwa pengaturan default “Switch to the secure desktop when prompting for elevation” menempatkan prompt UAC di secure desktop. Kebijakan UIAccess tertentu dapat mengubah apakah prompt standard-user tampil di secure desktop; itu **bukan** jaminan bahwa automation dapat atau harus menyetujui prompt. README Windows-MCP juga mencatat bahwa target app elevated bisa menyebabkan input gagal. Karena perilaku tergantung policy, tingkat privilege, dan tool, klaim “semua UAC pasti tak bisa dikendalikan” atau “agent bisa melewati UAC” tidak didukung. Minta manusia menangani elevation; jangan melemahkan UAC atau menjalankan agent sebagai administrator. [Microsoft: UAC settings](https://learn.microsoft.com/en-us/windows/security/application-security/application-control/user-account-control/settings-and-configuration) · [Windows-MCP limitations](https://github.com/CursorTouch/Windows-MCP/blob/main/README.md#limitations)

Status lock juga bergantung pada mekanisme. Microsoft Power Automate unattended membuat sesi RDP-nya sendiri, mengunci layar selama run, dan pada Windows 10/11 menolak unattended run jika ada sesi Windows user yang aktif, termasuk sesi terkunci. Unattended run butuh semua user sign out dan tidak dapat berjalan elevated. Fakta ini berlaku untuk Power Automate unattended, bukan bukti bahwa CRD atau Windows-MCP mempunyai perilaku identik. Untuk pilot CRD/MCP, jangan mengasumsikan GUI bisa dipakai ketika desktop terkunci; minta user menjaga sesi tetap terbuka dan uji hanya dengan pengawasan. [Microsoft: unattended desktop flows](https://learn.microsoft.com/en-us/power-automate/desktop-flows/run-unattended-desktop-flows)

### Power Automate Desktop

Microsoft memposisikan unattended desktop flow untuk tugas tanpa supervisi dan mensyaratkan Power Automate Process plan. Sesi dibuat/diatur melalui RDP dan lifecycle user session dikelola Power Automate. Persyaratan semua user signed out pada Windows 10/11 dan tidak elevated membuatnya pilihan yang lebih cocok untuk workflow bisnis yang sengaja dirancang dan dijalankan melalui Power Platform, bukan solusi cepat bagi agent Mac yang perlu berbagi desktop kantor aktif. [Microsoft: unattended desktop flows](https://learn.microsoft.com/en-us/power-automate/desktop-flows/run-unattended-desktop-flows)

### Anthropic computer use

Anthropic Computer Use adalah client-side toolset: aplikasi pemanggil menjalankan aksi pada komputernya sendiri dan mengirim screenshot/result kembali. Referensi resmi mencontohkan Docker dengan desktop Linux/X11/Xvfb. Dokumentasi menawarkan custom environment, tetapi **tidak menetapkan Windows sebagai OS yang didukung maupun melarangnya secara eksplisit**. Sampel Linux bukan matriks OS. Platform API/provider yang tercantum (Claude API, Bedrock, Google Cloud, Microsoft Foundry, dan lainnya) juga tidak menyatakan OS target komputer. Computer use API tidak tersedia di Managed Agents pada halaman yang ditinjau. [Anthropic: Computer Use](https://platform.claude.com/docs/en/agents-and-tools/tool-use/computer-use-tool) · [Anthropic reference implementation](https://github.com/anthropics/claude-quickstarts/tree/main/computer-use-demo)

Fitur API ini bukan tombol remote-desktop bawaan Claude Code. Pada API, developer harus menyediakan executor dan lingkungan; untuk sesi Mac saat ini, browser Ego atau Windows-MCP/MCP wiring adalah mekanisme konkret yang perlu dipilih dan diotorisasi.

## Batas keamanan untuk pilot

1. Dapatkan persetujuan eksplisit pemilik PC dan IT; pastikan remote access sesuai kebijakan perusahaan.
2. Awali dengan manusia hadir, sesi user biasa tetap aktif/tidak terkunci, layar tanpa data sensitif, dan user Windows non-admin.
3. Jangan berbagi/menaruh password, cookie, SSH private key, token, atau kredensial ke model, prompt, clipboard, log, atau screenshot. Tutup aplikasi sensitif.
4. Untuk Windows-MCP, allowlist tool minimum, pilih transport ber-autentikasi, batasi jaringan ke private tailnet/firewall, aktifkan TLS, jangan expose port publik, dan uji revoke/stop sebelum memberi akses kerja nyata.
5. UAC/elevation, install, registry/system changes, pengiriman pesan, submit/publish, transaksi, delete, serta aksi yang mengubah data bersama perlu persetujuan manusia per aksi. Jangan gunakan countdown otomatis sebagai approval.
6. Hentikan saat user mengambil kontrol atau muncul prompt UAC/permission yang tidak diantisipasi. Jangan berusaha menembus layar terkunci, consent, atau batas akses.

## Sumber primer

Semua tautan di atas merupakan dokumentasi Microsoft, Google, Tailscale, Anthropic, atau repository Windows-MCP pemilik implementasi, diakses 2026-11-14. Dokumentasi menggambarkan kemampuan produk; tidak menggantikan uji kompatibilitas/otorisasi untuk PC kantor tertentu.