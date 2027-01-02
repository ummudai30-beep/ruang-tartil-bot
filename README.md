# Mesin Konten Otomatis Instagram Ruang Tartil

Semua berjalan otomatis di GitHub. Anda mengendalikannya lewat **panel web** atau bot Telegram.

Alurnya:

1. **🧠 Tim perencana** memilih ide konten baru (tajwid, makhraj, adab, tips tartil) memakai AI.
2. **✍️ Tim editor** merapikan poin, menulis caption, hashtag, dan kalimat untuk cerita (story).
3. **🎨 Tim render di GitHub** membuat bahan postingan sesuai mode: gambar biasa (single), carousel (beberapa slide), motion (video pendek 5 detik), atau **cerita** (video ±15 detik dengan narasi suara). Cerita juga dibuat otomatis.

Ingin memakai poster atau desain sendiri? **Kirim fotonya ke bot Telegram** (boleh sekaligus dengan caption). Sistem menyimpan foto, membuat versi feed dan cerita, lalu mengirim pratinjau.
4. **📲 Bot Telegram** mengirim pratinjau dengan tombol **Setujui & jadwalkan**, **Revisi**, **Tolak**. Bila persetujuan otomatis aktif (`/auto on`), konten langsung dijadwalkan tanpa perlu klik **Setujui**.
5. **🚀 Penjadwal** mengunggah feed ke slot kosong berikutnya (jam bisa diatur lewat `/jam`, bawaan **07.00, 10.00, 13.00, 16.00, 19.00, 21.00 WIB**, dengan geseran acak ±12 menit) dan cerita (story) **30 menit setelah feed**.
6. Bot mengabarkan hasilnya ke Telegram.

Semua berjalan sendiri setiap hari: perencana otomatis membuat **6 konten per hari (5 konten gambar single/carousel + 1 video cerita)**, dengan 2 di antaranya fokus branding. Anda hanya perlu menekan tombol setujui di Telegram.

## Isi folder

| File | Fungsi |
| --- | --- |
| `bot/index.js` | Bot Telegram: perintah dan tombol persetujuan |
| `lib/ai.js` | Otak tim perencana dan editor (AI) |
| `lib/render.js` | Menggambar feed dan cerita (mode single) |
| `lib/carousel.js` | Menggambar slide carousel (sampul, 1 poin per slide, penutup) |
| `lib/motion.js` | Membuat video pendek MP4 untuk reel dan cerita (mode motion) |
| `lib/motion-story.js` | Membuat video motion cerita bernarasi suara (mode cerita) |
| `lib/photo.js` | Mengolah foto kiriman pengguna menjadi feed (1080×1080) dan cerita (1080×1920) |
| `lib/supabase.js` | Penyimpanan media di Supabase Storage (unggah, hapus, tautan publik) |
| `lib/telegram.js`, `lib/github.js`, `lib/common.js` | Pembantu Telegram, GitHub, dan data |
| `docs/` | Panel web: lihat antrean, atur fokus, setujui/revisi/tolak (GitHub Pages) |
| `scripts/web-action.js` | Menjalankan aksi dari panel web (setujui, revisi, tolak, atur fokus, dll.) |
| `scripts/cleanup-media.js` | Menghapus media Supabase yang dibatalkan atau lebih dari 7 hari |
| `scripts/plan.js` | Menjalankan perencana + editor, menyimpan ke antrean (bisa banyak konten sekaligus lewat `COUNT`) |
| `scripts/render.js` | Membuat bahan postingan untuk 1 konten sesuai mode |
| `scripts/notify-review.js` | Mengirim pratinjau ke Telegram |
| `scripts/publish-due.js` | Mengunggah feed/cerita yang sudah jatuh tempo |
| `content/posts.json` | Info akun (handle, nomor WA) + 18 konten cadangan |
| `content/queue.json` | Antrean konten dan statusnya |
| `content/uploads/` | Foto kiriman Anda dari Telegram (dibuat otomatis) |
| `content/settings.json` | Mode postingan aktif, nama akun & nomor WA, jadwal posting, dan pengaturan API AI dari bot (kunci terenkripsi) |
| `.github/workflows/` | Jadwal otomatis di GitHub (4 workflow) |

## Bagian otomatis di GitHub

| Workflow | Kapan jalan | Tugas |
| --- | --- | --- |
| `0. Bot Telegram` | tiap 30 menit, aktif 24 jam | Giliran bot hidup ±5,5 jam; jadwal berikutnya menunggu di antrean lalu menyambung |
| `1. Perencana & Editor` | 6x sehari: 05.00, 08.00, 11.00, 14.00, 17.00, 19.00 WIB | Membuat 1 ide baru tiap giliran (total 5 gambar + 1 video cerita, 2 di antaranya fokus branding), lalu meminta tim render. Bisa juga membuat banyak konten sekaligus lewat input `count` (dipakai tombol render massal di panel web) |
| `2. Tim Render (GitHub)` | dipicu oleh workflow 1 atau panel web | Membuat gambar / slide / video + cerita, mengirim pratinjau. Bisa merender banyak konten sekaligus (`item_ids`) dan berjalan kapan saja (24 jam) |
| `3. Penjadwal Feed & Cerita` | tiap 15 menit | Mengunggah konten yang waktunya sudah tiba + membersihkan media Supabase |
| `4. Aksi Web` | dipicu panel web | Menyetujui, menerbitkan, merevisi, menolak, mengulang, atau menyimpan fokus dari panel web |

Bot Telegram aktif **24 jam** setiap hari, termasuk akhir pekan. GitHub Actions gratis untuk repo Public, jadi tidak ada biaya. Karena jadwal diperiksa tiap 30 menit, selalu ada giliran yang menunggu di antrean. Bila GitHub Actions sedang sibuk dan menunda jadwal, bot bisa terlambat mulai beberapa menit.

## Persiapan (sekali saja)

### 1. Buat bot Telegram

1. Buka Telegram, cari **@BotFather**, kirim `/newbot`, ikuti langkahnya. Simpan **token** yang diberikan.
2. Cari **@userinfobot**, kirim pesan apa saja. Simpan angka **Id** Anda (itu `TELEGRAM_CHAT_ID`).
3. Buka chat dengan bot baru Anda, tekan **Start** (supaya bot boleh mengirim pesan ke Anda).

### 2. Siapkan akun Instagram

- Akun Instagram harus akun **Business** atau **Creator**, dan terhubung ke sebuah **Halaman Facebook**.
- Buat aplikasi di [developers.facebook.com](https://developers.facebook.com) (tipe Business), tambahkan produk **Instagram Graph API**.
- Buat token akses dengan izin `instagram_basic`, `instagram_content_publish`, `pages_show_list` (paling mudah lewat **Graph API Explorer**).
- Ambil **IG User ID** dengan perintah `me/accounts` lalu `/{page-id}?fields=instagram_business_account`.
- Token ini berlaku sekitar 60 hari. Perbarui sebelum kedaluwarsa.

### 2b. (Opsional) Posting juga ke Halaman Facebook

Bila `FB_PAGE_ID` dan `FB_PAGE_TOKEN` diisi, setiap feed yang terbit ke Instagram juga otomatis diposting ke Halaman Facebook yang terhubung. Cerita (story) tidak ikut karena API Facebook tidak mendukung story.

- **FB_PAGE_ID**: ID Halaman Facebook. Ambil dengan `me/accounts` di Graph API Explorer, salin nilai `id`.
- **FB_PAGE_TOKEN**: Page access token Halaman itu. Di Graph API Explorer, pilih Halaman Anda di menu token (atau ambil dari `me/accounts` field `access_token`), lalu perpanjang lewat Access Token Debugger agar tahan lama.
- Izin yang dibutuhkan: `pages_manage_posts`, `pages_read_engagement`.
- Kosongkan (tidak diisi) bila tidak ingin posting ke Facebook.

### 3. (Disarankan) Siapkan kunci AI

Tanpa kunci AI, tim perencana dan editor memakai 18 konten cadangan di `content/posts.json` (lalu berulang). Dengan kunci AI, konten selalu baru dan bervariasi.

Cara termudah: **tautkan API Gemini langsung dari bot Telegram** (lihat bagian "Tautkan API AI dari bot" di bawah). Bisa juga lewat Secrets repo: isi `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` (dan `AI_API_KEY_2`, `AI_API_KEY_3` untuk cadangan). Sistem memakai API yang kompatibel dengan OpenAI.

Untuk Gemini di Secrets repo:

- `AI_BASE_URL` = `https://generativelanguage.googleapis.com/v1beta/openai`
- `AI_MODEL` = `gemini-2.5-flash`
- `AI_API_KEY` = kunci utama, `AI_API_KEY_2` dan `AI_API_KEY_3` = 2 kunci cadangan

### 4. Unggah ke GitHub

- Buat repo baru di GitHub, unggah semua isi folder ini. Repo harus **Public** karena Instagram mengambil gambar dari alamat publik repo.
- Buka **Settings → Secrets and variables → Actions → New repository secret**, isi:

| Nama | Wajib | Isi |
| --- | --- | --- |
| `TELEGRAM_BOT_TOKEN` | ya | Token dari @BotFather |
| `TELEGRAM_CHAT_ID` | ya | ID chat Anda dari @userinfobot |
| `IG_USER_ID` | ya | ID akun Instagram Business |
| `IG_ACCESS_TOKEN` | ya | Token akses dari Meta |
| `FB_PAGE_ID` | tidak | ID Halaman Facebook (bila mau ikut posting ke Halaman FB) |
| `FB_PAGE_TOKEN` | tidak | Page access token Halaman Facebook |
| `AI_API_KEY` | tidak | API key layanan AI (utama) |
| `AI_API_KEY_2` | tidak | API key cadangan 1 |
| `AI_API_KEY_3` | tidak | API key cadangan 2 |
| `AI_MODEL` | tidak | Nama model / endpoint ID |
| `AI_BASE_URL` | tidak | Alamat API AI, default BytePlus ModelArk |
| `SUPABASE_URL` | disarankan | URL proyek Supabase (mis. `https://xxxx.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | disarankan | Service role key Supabase (kunci rahasia, hanya di Secrets) |
| `SUPABASE_BUCKET` | tidak | Nama bucket, bawaan `konten` (dibuat otomatis, publik) |

### Panel web (kontrol konten)

Aktifkan sekali di GitHub: **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main`, folder `/docs` → Save**. Setelah 1–2 menit, buka **https://ummudai30-beep.github.io/ruang-tartil-bot/** untuk melihat dan mengontrol konten tanpa membuka GitHub.

- **Lihat rencana & proses**: daftar konten yang sedang dibuat/dirender, menunggu persetujuan, terjadwal, sudah terbit, dan gagal/dibatalkan. Tiap kartu menampilkan tema/kategori, gaya tulisan, tema slide carousel, mode, jadwal, caption, dan tautan media Supabase.
- **Arahkan konten**: isi **Topik fokus** dan **Arahan / catatan diskusi** (mis. "untuk orang tua anak TK, nada hangat, tekankan contoh sehari-hari"). Perencana & editor AI memakai arahan itu; mode pustaka memilih item yang cocok dengan kata kunci fokus. Tersimpan di `content/settings.json` field `focus`. Di menu yang sama ada pilihan **Tema tampilan gambar** untuk single (6 tata letak), carousel (6 tema), dan topik Arab (3 tata letak). Biarkan "Otomatis" agar bergiliran tiap hari; pilihan manual dipakai untuk semua konten baru dengan format itu. Tersimpan di field `tampilan` (`{ single, carousel, arab }`).
- **Diskusi saat revisi**: tombol **✏️ Revisi / beri arahan** mengirim catatan Anda ke editor (`REVISION_NOTE` di workflow perencana).
- **Render Massal (bisa kapan saja)**: render berjalan 24 jam kapan saja; hanya penerbitan yang mengikuti jadwal. Di menu **Render Massal**, isi jumlah konten (1–60) atau tekan **Isi semua slot 1 minggu** untuk merender sebanyak slot feed kosong 7 hari ke depan dengan pola harian (5 gambar + 1 video cerita). Hasilnya masuk **Menunggu Persetujuan** (atau langsung **Terjadwal** bila persetujuan otomatis aktif).
- **Kontrol**: Setujui & jadwalkan, Terbitkan sekarang, Revisi, Tolak/Batalkan (media Supabase ikut dihapus), Jadwalkan ulang konten gagal, ubah mode dan persetujuan otomatis, serta tombol **Buat 1 konten sekarang**.
- **Tampilan sidebar**: menu samping membagi panel menjadi Ringkasan, Arahkan Konten, Render Massal, Menunggu Persetujuan, Terjadwal, Sudah Terbit, Gagal & Dibatalkan, dan Token. Di layar HP menu pindah ke atas.
- **Token**: panel meminta fine-grained token GitHub (izin **Contents: Read and write** dan **Actions: Read and write** untuk repo ini). Token hanya disimpan di browser (localStorage), tidak masuk repo. Tanpa token, panel hanya bisa melihat.
- Semua tombol memicu workflow GitHub (`4. Aksi Web`, `1. Perencana & Editor`, atau `3. Penjadwal`), jadi proses tetap berjalan di GitHub Actions. Halaman menyegarkan data otomatis tiap 30 detik.

## Penyimpanan media di Supabase (hemat memori HP)

Bila `SUPABASE_URL` dan `SUPABASE_SERVICE_ROLE_KEY` diisi di Secrets repo:

- Tim render mengunggah semua hasil (feed, slide carousel, cerita, video) ke bucket publik Supabase (`konten`, dibuat otomatis) di folder `items/<id-konten>/`. Tautan publiknya disimpan di `item.media` pada `content/queue.json`.
- **Pratinjau Telegram hanya mengirim tautan**, bukan gambar/video, jadi memori HP tidak penuh. Instagram dan Facebook juga mengambil media dari tautan Supabase.
- **Kedaluwarsa 7 hari**: media yang sudah terbit atau sudah diunggah disimpan maksimal 7 hari, lalu dihapus otomatis oleh `scripts/cleanup-media.js` yang berjalan di workflow penjadwal.
- **Dibatalkan langsung dihapus**: konten yang ditolak/dibatalkan atau direvisi (dari bot maupun panel web) media Supabase-nya dihapus saat itu juga; pembersih berkala menjadi cadangan.
- Bila Secrets Supabase belum diisi, sistem tetap memakai tautan repo publik seperti sebelumnya (tanpa unggah ke Supabase) dan pratinjau Telegram memakai file lokal.

Cara menyiapkan Supabase (sekali saja): buat proyek gratis di [supabase.com](https://supabase.com/dashboard), lalu buka **Project Settings → API**: salin **Project URL** ke `SUPABASE_URL` dan **service_role** key ke `SUPABASE_SERVICE_ROLE_KEY` di GitHub **Settings → Secrets and variables → Actions**. Bucket publik dibuat otomatis saat render pertama.

## Gaya tulisan bergiliran

Tema tampilan gambar (bukan tema konten) dipilih per konten lewat `tampilan` di antrean. Pilihan manual di menu **Arahkan Konten** (`settings.tampilan`) dipakai lebih dulu bila cocok dengan format konten; selain itu otomatis: tiap hari konten gambar memakai tema tampilan berbeda, dan gilirannya berputar mulus antar hari (5 gambar sehari memakai 5 dari 6 tema; tema yang istirahat bergiliran di hari berikutnya). Bila suatu hari ada 6 konten gambar, keenam tema tampilan terpakai semua. Single dan carousel berbagi nomor tema 0–5, jadi tidak ada dua konten gambar sehari yang tampil sama. Gaya tulisan tetap bergiliran untuk caption.

Postingan feed dengan foto memakai 6 tata letak: **Panel** (foto penuh di atas, kartu judul putih menumpuk di tepi foto, satu panel putih untuk semua poin), **Bingkai** (foto dalam bingkai membulat, judul rata kiri, daftar bernomor), **Kutipan** (foto penuh dengan gradasi gelap, judul besar putih, satu poin inti), **Papan Navy** (latar biru tua penuh, foto berbingkai putih, teks putih), **Lengkung** (panggung biru tua berbentuk lengkung dengan foto di dalamnya, daftar poin berbentuk pil putih, footer dalam kartu biru), dan **Polaroid** (latar krem hangat, foto dalam bingkai polaroid miring dengan selotip oranye, footer tanpa pita). Tata letak hanya berganti bila foto latar tersedia; tanpa foto, feed memakai tampilan lama.

Slide carousel memakai 6 tema tampilan: **Terang** (latar terang seperti semula), **Navy** (latar biru tua penuh, teks putih, kartu tembus pandang), **Hijau** (latar hijau lembut, teks biru tua, kartu putih), **Foto** (foto penuh dengan gradasi gelap, teks putih), **Krem** (latar krem hangat, kartu putih datar, teks biru tua, badge nomor oranye), dan **Senja** (latar ungu senja, kartu kaca tembus pandang, teks putih, aksen oranye). Slide sampul hanya menampilkan judul; isi poin ada di slide berikutnya. Gaya sampul berbeda tiap tema: Terang rata kiri dengan kata terakhir oranye, Navy di dalam kartu kaca tembus pandang, Hijau di dalam kartu putih miring dengan pita oranye, Foto rata kiri di bagian bawah foto. Slide isi poin dan penutup juga mengikuti gaya tema: Terang rata kiri dengan nomor besar oranye dan garis pemisah, Navy memakai kartu kaca dengan tab nomor oranye, Hijau memakai kartu putih miring dengan lencana nomor oranye, Foto memakai nomor besar oranye dan teks putih rata kiri di atas foto. Tema Terang tidak memakai foto dan tidak menambah baris kredit di caption. Tema Navy, Hijau, dan Foto memakai foto untuk cerita (tema Foto juga memakai foto yang sama di slide); bila foto tidak tersedia, slide memakai tema Navy. Semua slide dalam satu carousel memakai tema yang sama.

Setiap konten baru memakai gaya tulisan yang berbeda secara otomatis (bergiliran, 10 gaya): Santai, Tanya-Jawab, Checklist, Kisah Singkat, Mitos vs Fakta, Singkat Padat, Langkah demi Langkah, Kuis Mini, Nasihat Hangat, dan Sorot Inti. Gaya berikutnya selalu lanjut dari gaya konten terakhir, jadi tidak ada gaya yang muncul dua kali berurutan. Gaya tampil di pesan pratinjau Telegram (`🖋️ Gaya tulisan`). Bila AI aktif, AI diminta menulis caption sesuai gaya itu; bila mode pustaka, caption disusun ulang dari poin pustaka dengan gaya tersebut. Poin dan fakta tidak diubah.

### Topik huruf hijaiyah dan ayat Al-Qur'an

Pustaka konten (`content/posts.json`) sudah memuat topik bertulisan Arab: **Huruf Hijaiyah** (28 huruf hijaiyah, 6 huruf yang tidak bisa bersambung, cara huruf bersambung, pasangan huruf yang sering tertukar, tiga harakat dasar, huruf mad, huruf dari bibir, sukun dan tasydid, serta cara membaca huruf yang sering sulit), **Makhraj** (mengenal makhraj huruf, huruf tenggorokan, tempat keluar huruf ba, huruf tengah lidah, dan huruf ujung lidah), dan **Ayat Pilihan** (QS. Al-Fatihah dan seluruh surat Juz 30, dari QS. An-Nas sampai QS. An-Naba, satu item per surat; urutan pustaka dimulai dari An-Nas ke belakang). Topik ini selalu diambil dari pustaka, juga saat AI aktif, supaya huruf Arabnya benar. AI hanya merapikan caption dan hashtag.

- Teks Arab ditampilkan dengan font **Amiri** (gratis, lisensi SIL OFL) di kartu putih, lalu judul dan poin berbahasa Indonesia. Huruf Latin tetap memakai Poppins.
- Topik bertulisan Arab selalu memakai tata letak khusus Arab dan mode `single` (gambar feed + cerita), walaupun mode aktif carousel atau video. Foto latar tidak dipakai supaya teks Arab tetap jelas.
- Teks ayat diambil dari mushaf digital edisi sederhana (quran-simple, riwayat Hafs) lewat api.alquran.cloud. Jangan mengubah tulisan Arab di `content/posts.json`; bila ingin menambah ayat, salin teksnya dari mushaf tepercaya lalu periksa ulang.
- Surat yang panjang tidak muat utuh di satu gambar. Untuk surat itu, gambar memuat ayat-ayat awal saja dan `arabNote` menyebut rentangnya (misalnya `QS. An-Naba 1–17`). Jumlah ayat surat tetap disebut di poin. Saat ini 22 surat ditulis utuh dan 16 surat ditulis sebagian (ayat awal).
- Mode AI tetap diminta menulis dengan huruf Latin dan tidak membuat ayat sendiri, supaya tidak ada teks Arab yang keliru.

### Foto latar bawaan

Gambar feed dan cerita mode `single` (dan cerita pada mode `carousel`) memakai foto latar dari koleksi foto bawaan di `assets/foto/`. Tidak perlu API key dan tidak ada batas permintaan, jadi foto selalu tersedia saat render di GitHub Actions. Koleksinya 24 foto: mushaf Al-Qur'an, suasana belajar mengaji (halaqah, santri, madrasah, membaca Al-Qur'an, membaca Al-Qur'an bersama teman), masjid modern (Sultan Qaboos, Istiqlal, Sultan Omar Ali Saifuddin, Al-Akbar, Kocatepe, Diyanet, Masjid Amman), Kaaba, Masjid Nabawi, dan sajadah. Foto dipilih bergiliran sesuai kategori dan topik konten.

- Semua foto berasal dari Wikimedia Commons dengan lisensi bebas (Public domain, CC0, atau CC BY).
- Daftar pembuat, lisensi, dan tautan sumber ada di `assets/foto/kredit.json`.
- Foto berlisensi CC BY (wajib sebut nama) otomatis menambah baris kredit di caption, misalnya `Foto: Meshari Alawfi / Wikimedia Commons (CC BY 4.0)`.
- Ingin menambah atau mengganti foto? Taruh berkas JPG/PNG di `assets/foto/`, lalu catat pembuat dan lisensinya di `assets/foto/kredit.json`. Nama berkas yang sama dipakai di `lib/stock.js` untuk mengelompokkan foto.

- Buka **Settings → Actions → General → Workflow permissions**, pilih **Read and write permissions**, lalu simpan. Ini dibutuhkan bot untuk mengubah antrean dan memicu workflow lain.

### 5. Ubah info akun

Di `content/posts.json`, bagian `config`: ganti nomor WhatsApp (`6281234567890` masih contoh), handle, tagline, dan kalimat ajakan.

## Cara pakai

Buka chat dengan bot Anda di Telegram:

| Perintah | Fungsi |
| --- | --- |
| `/buat` | Buat konten baru sekarang juga, tidak perlu menunggu jadwal (boleh `/buat cerita`, `/buat carousel`, `/buat single`, `/buat motion`) |
| `/mulai` | Sama dengan `/buat` memakai mode aktif |
| `/mode` | Lihat atau ganti mode postingan (`single`, `carousel`, `motion`, `cerita`) |
| `/akun` | Lihat atau ganti nama akun Instagram dan nomor WhatsApp, misalnya `/akun @namaakun 6281234567890` |
| `/wa` | Ganti nomor WhatsApp saja, misalnya `/wa 6281234567890` |
| `/jam` | Lihat atau ganti jam posting feed, misalnya `/jam 7 10 13 16 19 21` atau `/jam 7:30 10:00 13:00` |
| `/jeda` | Lihat atau ganti jeda cerita setelah feed, misalnya `/jeda 30` (menit) |
| `/acak` | Lihat atau ganti geseran jam acak, misalnya `/acak 12` (menit, 0 = mati) |
| `/auto` | Lihat, nyalakan, atau matikan persetujuan otomatis (`/auto on`, `/auto off`), atur batas harian (`/auto batas 4`), dan jam tenang (`/auto tenang 22 6`) |
| `/token` | Lihat umur token Instagram (Meta) dan perkiraan sisa harinya; catat token baru dengan `/token baru` |
| `/ulang` | Coba terbitkan lagi konten yang gagal terbit, misalnya `/ulang c-20270101-0237-5y8` |
| `/api` | Lihat status API AI, tautkan kunci Gemini + 2 cadangan, ganti model, atau hapus kunci |
| `/antri` | Lihat antrean dan jadwal konten |
| `/terbit` | Lihat konten yang sudah terbit |
| `/bantuan` | Daftar perintah |

Saat pratinjau masuk, tekan salah satu tombol:

- **✅ Setujui** — feed masuk slot kosong berikutnya sesuai jam di `/jam` (bawaan 07.00, 10.00, 13.00, 16.00, 19.00, atau 21.00 WIB) dengan geseran acak, cerita terbit 30 menit setelah feed.
- **🚀 Terbitkan** — feed dan cerita langsung diunggah ke Instagram dan Halaman Facebook saat itu juga, tanpa menunggu jam jadwal. Bila belum ada konten lain yang sedang diunggah, postingan biasanya terbit dalam 1–5 menit (video lebih lama karena diproses Instagram).
- **✏️ Revisi** — tim editor memperbaiki konten, lalu pratinjau baru dikirim.
- **❌ Tolak** — konten dibuang.

### Persetujuan otomatis (`/auto`)

Kirim `/auto on` di bot Telegram supaya konten yang selesai dirender **langsung dijadwalkan** ke slot feed kosong berikutnya, tanpa perlu menekan **Setujui**. Bawaan: mati (`/auto off`).

- Pratinjau tetap dikirim ke Telegram, dengan keterangan jadwal feed dan cerita. Tombol yang tersedia hanya **✏️ Revisi** dan **❌ Tolak**.
- Selama konten belum terbit, tombol **✏️ Revisi** dan **❌ Tolak** masih bisa dipakai. Revisi membatalkan jadwal otomatis dan mengirim konten ke editor. Tolak membuang konten dan mengosongkan slotnya.
- Pengaturan disimpan di `content/settings.json` (field `autoApprove`) dan berlaku untuk konten baru berikutnya (otomatis maupun `/buat` maupun foto kiriman).
- Status bisa dicek kapan saja dengan `/auto`.

**Batas harian dan jam tenang.** Supaya persetujuan otomatis tidak mengambil alih antrean, ada dua pengaman (bawaan: maksimal **4** konten per hari dan jam tenang **22.00–06.00 WIB**):

- `/auto batas 4` — batas jumlah konten yang disetujui otomatis per hari (angka 1–6).
- `/auto tenang 22 6` — rentang jam tenang dalam WIB (boleh melewati tengah malam). `/auto tenang off` mematikan jam tenang.
- Bila batas harian tercapai atau sedang jam tenang, konten **tidak** disetujui otomatis. Konten tetap menunggu tombol **Setujui** seperti biasa, dan pratinjau Telegram memberi tahu alasannya.
- Pengaturan disimpan di `content/settings.json` (field `autoLimit`). Tanggal persetujuan otomatis dicatat di `autoApprovedAt` pada tiap konten.

Mau pakai poster atau desain sendiri? **Kirim foto ke bot Telegram.** Tulis caption di kolom pesan foto, lalu kirim. Sistem akan:

1. Menyimpan foto ke `content/uploads/`.
2. Membuat versi feed 1080×1080 dan cerita 1080×1920. Gambar asli tidak dipotong; sisa ruang diisi latar gelap dari gambar itu sendiri.
3. Mengirim pratinjau dengan tombol Setujui / Revisi / Tolak, seperti konten lain.

Poster juga bisa menjadi slide carousel:

- **Kirim beberapa foto sekaligus (album).** Tiap foto menjadi satu slide (1080×1350) dengan urutan sesuai pilihan Anda. Carousel tetap dibuat walau mode aktif `single`.
- **Mode aktif `carousel`, kirim 1 foto.** Foto menjadi slide 1, lalu sistem menambah slide penutup ajakan (handle, tagline, nomor WA) sebagai slide 2.
- Cerita (story) memakai foto pertama.

Catatan: kirim foto dalam satu pesan bersama caption. Format yang didukung: JPG, PNG, WebP (maksimal 10 MB). Foto juga bisa dikirim sebagai **File** agar resolusinya tidak dikompres Telegram.

Mau uji tanpa menunggu jam 05.00? Jalankan **Actions → "1. Perencana & Editor" → Run workflow**.

## Jadwal 6 konten sehari (fokus branding)

Perencana otomatis berjalan 6x sehari (05.00, 08.00, 11.00, 14.00, 17.00, 19.00 WIB) dan membuat 1 konten tiap giliran. Total harian: **5 konten gambar (single dan carousel bergantian) + 1 video `cerita`**. Posisi video berganti tiap hari (6 posisi) supaya pola tidak selalu sama.

Akun ini dipakai untuk **branding Ruang Tartil**. Dua dari enam konten harian (giliran ke-3 dan ke-6) diberi sudut pandang branding: mengenalkan kelas tartil online anak TK–SMP, membangun kepercayaan orang tua, dan mengajak bergabung. Konten lain tetap membawa pesan branding halus di caption. Tim AI dan editor diminta menyebut Ruang Tartil secara halus tanpa mengarang klaim (harga, diskon, jumlah murid, sertifikat, garansi). Bila stok konten pustaka habis dan AI tidak aktif, konten branding memakai item kategori **Branding** di `content/posts.json` (7 item cadangan).

Setelah Anda setujui, tiap konten mengisi slot feed kosong berikutnya sesuai jam di `/jam` (bawaan **07.00, 10.00, 13.00, 16.00, 19.00, atau 21.00 WIB**). Cerita (story) terbit **30 menit setelah feed** (bisa diubah lewat `/jeda`). Bila slot hari ini sudah lewat atau terisi, konten masuk slot hari berikutnya.

Jam posting tidak selalu tepat di menit yang sama: tiap slot digeser acak ±12 menit (bawaan, bisa diubah lewat `/acak`). Penjadwal GitHub memeriksa tiap 15 menit, jadi waktu terbit nyata jatuh di putaran 10–15 menit terdekat. Untuk variasi lebih, campur jam manual (`/jam`) dan kirim foto sendiri sesekali.

Perintah `/buat` dan `/mulai` dari bot memakai mode aktif hasil `/mode` (tidak ikut pola otomatis). `/buat` bisa dipakai kapan saja tanpa menunggu jam perencana otomatis.

Tombol **🚀 Terbitkan** di pratinjau mengabaikan jam jadwal: feed dan cerita langsung masuk antrean unggah saat tombol ditekan.

Bila `FB_PAGE_ID` dan `FB_PAGE_TOKEN` sudah diisi, feed juga ikut terposting ke Halaman Facebook (gambar, album carousel, atau video). Tautan postingan Facebook ikut dikirim di pesan Telegram.

## Pemeriksa judul ganda

Sebelum konten baru disimpan, tim perencana membandingkan judul hasil editor dengan semua judul yang pernah ada di `content/queue.json` (huruf besar/kecil, tanda baca, dan spasi berlebih diabaikan; konten yang ditolak tidak dihitung).

- Bila judul sudah dipakai, editor diminta sekali lagi membuat judul baru (maksimal 6 kata).
- Di mode pustaka tanpa AI, bila judul item pustaka sudah dipakai, sistem memilih item pustaka lain yang belum dipakai dan judulnya unik. Bila tidak ada, judul diberi pembeda.
- Bila judul tetap sama (misalnya editor mengulang, atau semua judul pustaka sudah terpakai), judul diberi pembeda `(Bagian 2)`, `(Bagian 3)`, dan seterusnya, lalu bot mengirim pemberitahuan.
- Foto kiriman juga diperiksa: bila baris pertama caption (judul foto) sama dengan konten lain, judul foto diberi pembeda `(Bagian N)` dan bot memberi tahu di balasan pesan foto. Caption tetap dipakai apa adanya.
- Revisi tidak diperiksa, supaya judul konten yang direvisi boleh tetap sama.

## Pengingat otomatis dari bot

- **Token Instagram (Meta) hampir kedaluwarsa.** Token Meta berlaku sekitar 60 hari. Tanggal mulai pakai dicatat otomatis saat konten pertama berhasil terbit (tersimpan di `content/settings.json`, field `meta.tokenSince`). Bila sisa perkiraan 15 hari atau kurang, penjadwal mengirim pengingat ke Telegram sekali sehari. Setelah memasang token baru di Secrets repo (`IG_ACCESS_TOKEN`, dan `FB_PAGE_TOKEN` bila dipakai), kirim `/token baru` di bot. Status bisa dicek dengan `/token`.
- **Konten menunggu persetujuan.** Bila ada konten berstatus menunggu persetujuan (`review`) lebih dari 2 jam dan slot feed berikutnya kurang dari 1 jam lagi, bot mengirim pengingat berisi judul dan ID konten. Pengingat dikirim sekali untuk tiap konten.
- **Workflow gagal.** Bila workflow "1. Perencana & Editor" atau "2. Tim Render (GitHub)" gagal, bot mengirim pesan ⚠️ berisi tautan log di GitHub Actions.
- **Laporan mingguan.** Penjadwal mengirim laporan ringkas ke Telegram sekali seminggu, pada putaran pertama tiap minggu (Senin–Minggu WIB). Isinya: jumlah konten terbit, gagal terbit, dan menunggu persetujuan; tema yang terpakai dalam 7 hari terakhir; serta sisa umur token Instagram. Penanda minggu terakhir disimpan di `content/settings.json` field `meta.weeklyReportWeek`. Bila Telegram sedang gagal, laporan dicoba lagi di putaran penjadwal berikutnya (tiap 15 menit).

## Batas percobaan konten gagal terbit

Penjadwal mencoba ulang konten yang gagal diunggah pada putaran berikutnya (tiap 15 menit), maksimal **3 kali**. Kegagalan satu konten tidak menghentikan konten lain yang sudah jatuh tempo.

- Percobaan 1 dan 2: bot mengirim pesan ⚠️ berisi penyebab, lalu mencoba lagi otomatis.
- Percobaan ke-3: status konten menjadi `failed` (Gagal terbit), slotnya dilepas, dan bot mengirim pesan ❌ berisi ID konten. Konten tidak dicoba lagi supaya tidak mengulang kesalahan yang sama.
- Setelah masalah diperbaiki (misalnya token diperbarui), kirim `/ulang ID` untuk menjadwalkan ulang. Daftar konten gagal dan penyebabnya terlihat di `/antri`.
- Kesalahan pengaturan (`IG_USER_ID`/`IG_ACCESS_TOKEN` kosong) dan token kedaluwarsa (`code 190`) tidak dihitung sebagai percobaan; penjadwal langsung berhenti dan mengirim peringatan.

## Ganti profil dan jadwal lewat bot

Tanpa ubah kode, kirim perintah ini di chat bot:

- `/akun` — lihat nama akun Instagram dan nomor WA yang dipakai sekarang.
- `/akun @namaakun` — ganti nama akun saja.
- `/akun @namaakun 6281234567890` — ganti nama akun dan nomor WA.
- `/wa 6281234567890` — ganti nomor WA saja (boleh ditulis `0812...`, otomatis jadi `62812...`).
- `/jam 7 10 13 16 19 21` — ganti jam feed (1–6 jam, WIB, boleh pakai menit seperti `7:30`).
- `/jeda 30` — jeda cerita setelah feed (0–240 menit).
- `/acak 12` — besar geseran jam acak (0–45 menit, 0 = mati).

Nilai tersimpan di `content/settings.json` (field `profile` dan `schedule`) dan dipakai untuk konten baru berikutnya: tulisan di gambar, caption, dan video. Konten yang sudah terlanjur dijadwalkan tidak berubah jamnya; ubah jam lalu jadwalkan ulang atau tunggu konten berikutnya.

## Tautkan API AI dari bot (Gemini + 2 kunci cadangan)

Kirim perintah ini di chat bot (hanya bisa dari chat Anda sendiri):

```
/api gemini KUNCI1 KUNCI2 KUNCI3
```

- Kunci 1 dipakai utama. Kunci 2 dan 3 jadi cadangan.
- Bila kunci utama gagal (misalnya kuota harian gratis habis), sistem otomatis mencoba kunci cadangan berikutnya.
- Kunci disimpan **terenkripsi** di `content/settings.json` (kuncinya diturunkan dari `TELEGRAM_BOT_TOKEN`), jadi tidak terbaca walau repo Public. Pesan berisi kunci dihapus dari chat bila memungkinkan.
- `/api` — lihat status (kunci ditampilkan tertutup).
- `/api model gemini-2.5-flash` — ganti nama model.
- `/api hapus` — hapus kunci yang disimpan lewat bot.

Kunci cadangan juga bisa diisi lewat Secrets repo: `AI_API_KEY`, `AI_API_KEY_2`, `AI_API_KEY_3`.

## Mode postingan

Ganti mode lewat Telegram: `/mode carousel`, `/mode motion`, `/mode cerita`, atau `/mode single`. Mode berlaku untuk konten baru berikutnya lewat `/buat` atau `/mulai`.

| Mode | Hasil di Instagram |
| --- | --- |
| `single` | 1 gambar feed (1080×1350) + 1 gambar cerita (1080×1920). Ini mode bawaan. |
| `carousel` | 1 postingan feed berisi 5 slide: sampul, 1 slide per poin (3–4 slide), dan penutup. Cerita tetap 1 gambar. Slide dibuat otomatis dari poin konten. |
| `motion` | Video pendek 5 detik (1080×1920, 30 fps, tanpa suara) untuk reel feed dan video untuk cerita. Judul dan poin masuk satu per satu. |
| `cerita` | Video motion ±15–30 detik (1080×1920, 30 fps) dengan **narasi suara Bahasa Indonesia** (Gemini TTS, suara `Charon`), cadangan edge-tts (`id-ID-ArdiNeural`). 5 adegan: judul, 3 poin, dan ajakan. Naskah narasi ditulis AI dengan bahasa lisan yang natural (pembuka, 3 kalimat isi, penutup), bukan bacaan poin mentah; mode pustaka menyusun narasi otomatis dengan kalimat pembuka, kata sambung alami ("Jadi, …", "Lalu, …", "Nah, …"), dan penutup ajakan. Transisi pudar halus (crossfade), zoom pelan, subjudul berganti potongan pendek mengikuti suara. Video yang sama dipakai untuk reel feed dan cerita. |

Narasi mode cerita memakai **Gemini TTS** (`gemini-3.8-flash-tts`) dengan kunci Gemini yang sama seperti Tim AI (dari bot Telegram atau Secrets `AI_API_KEY`). Bila Gemini gagal (misalnya kunci tidak mendukung TTS atau kuota habis), narasi otomatis memakai edge-tts (gratis). Bila keduanya gagal, video tetap dibuat tanpa suara.

Ganti pengaturan narasi lewat env di workflow render: `CERITA_GEMINI_VOICE` (suara Gemini, bawaan `Charon`; lihat daftar suara di dokumen Gemini TTS), `CERITA_GEMINI_MODEL` (bawaan `gemini-3.8-flash-tts`), `CERITA_GEMINI_STYLE` (gaya bicara, bawaan santai dan akrab), `CERITA_TTS` (`auto`, `gemini`, atau `edge`), dan `CERITA_VOICE` (suara edge-tts: `id-ID-ArdiNeural` pria, `id-ID-GadisNeural` wanita).

Ingin membandingkan beberapa suara Gemini dulu? Jalankan **Actions → "2. Tim Render (GitHub)" → Run workflow**, isi `item_id` dan `voices` (misalnya `Charon,Puck,Iapetus,Kore`). Setiap suara dibuatkan video contoh singkat (satu adegan, kalimat contoh yang sama) di `public/contoh-suara/`. Tiap suara memakai 1 permintaan Gemini TTS agar hemat kuota gratis (batas gratis: 10 permintaan sehari; bila habis, isi `model` dengan `gemini-2.5-flash-preview-tts` yang kuotanya terpisah). Antrean tidak berubah dan pratinjau Telegram tidak dikirim.

Gambar dan video dibuat di GitHub memakai ffmpeg. Gemini TTS memakai kunci API yang sudah ada; edge-tts tetap gratis dan dipasang otomatis di workflow render sebagai cadangan.

Catatan untuk mode motion: Instagram butuh waktu lebih lama memproses video (biasanya 1–3 menit). Penjadwal menunggu sampai 5 menit. Repo tetap harus Public agar Instagram bisa mengambil file video.

## Ganti jam tayang

Cara termudah lewat bot: `/jam`, `/jeda`, `/acak` (lihat bagian "Ganti profil dan jadwal lewat bot"). Nilai bawaan di kode:

- Slot feed: `FEED_SLOTS_WIB` di `lib/common.js` (sekarang 07.00, 10.00, 13.00, 16.00, 19.00, 21.00 WIB).
- Jeda cerita setelah feed: `STORY_DELAY_MINUTES` di file yang sama (sekarang 30 menit).
- Geseran jam acak: `JITTER_MINUTES` di file yang sama (sekarang 12 menit).
- Jam perencana otomatis: baris `cron` di `.github/workflows/plan.yml` (sekarang 22.00, 01.00, 04.00, 07.00, 10.00, 12.00 UTC = 05.00, 08.00, 11.00, 14.00, 17.00, 19.00 WIB).
- Giliran bot Telegram: baris `cron` di `.github/workflows/telegram-bot.yml` (sekarang tiap 30 menit, disambung terus).

GitHub terkadang menjalankan jadwal terlambat beberapa menit saat sibuk. Ini normal.

## Contoh hasil

- Mode single: `public/contoh-feed.png` dan `public/contoh-cerita.png`.
- Mode carousel: `public/contoh-carousel-1-cover.png` sampai `public/contoh-carousel-5-penutup.png`.
- Mode motion: `public/contoh-motion-feed.mp4` (reel).
- Mode cerita: `public/contoh-motion-cerita-pria.mp4` (suara pria, sekarang bawaan) dan `public/contoh-motion-cerita.mp4` (suara wanita, untuk pembanding).
- Foto kiriman: `public/contoh-foto-feed.png` (1080×1080) dan `public/contoh-foto-cerita.png` (1080×1920), dibuat dari poster "Mari Semangat Belajar Al-Qur'an".

## Jika gagal

Cek pesan ⚠️ di Telegram, lalu lihat log di tab **Actions** pada workflow yang gagal.

- **Bot tidak membalas** → pastikan `TELEGRAM_BOT_TOKEN` dan `TELEGRAM_CHAT_ID` benar, dan Anda sudah menekan Start di chat bot.
- **`Graph API error ... code 190`** → token Meta kedaluwarsa, buat token baru.
- **`Instagram gagal memproses gambar`** → pastikan repo Public dan gambar sudah ter-push sebelum upload.
- **`Instagram gagal memproses media`** atau **`Waktu tunggu proses media habis`** (mode motion) → video masih diproses Instagram atau file terlalu besar. Coba jalankan ulang workflow penjadwal.
- **`ffmpeg tidak ditemukan`** → hanya terjadi di komputer lokal. Di GitHub Actions ffmpeg sudah tersedia.
- **`Semua kunci AI gagal dipakai`** → periksa kunci/model lewat `/api` di bot, atau isi ulang dengan `/api gemini KUNCI1 KUNCI2 KUNCI3`. Cek juga kuota harian tiap kunci.
- **Narasi suara tidak ada (mode cerita)** → lihat log workflow "2. Tim Render (GitHub)". Bila Gemini TTS gagal, log menyebut alasannya lalu memakai edge-tts. Pastikan langkah `pip install edge-tts` berhasil dan kunci Gemini aktif. Video tetap dibuat tanpa suara.
- **Bot berhenti sebentar** → GitHub kadang menjalankan jadwal terlambat beberapa menit; bot menyambung sendiri.
