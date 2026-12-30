# Contoh Hasil Mode Pustaka (Tanpa Kunci AI)

Ini keluaran asli sistem saat `AI_API_KEY` kosong. Sistem mengambil topik pertama
dari pustaka `content/posts.json`, yaitu **01-apa-itu-tartil**.
Konten berikutnya memakai topik ke-2, ke-3, dan seterusnya sampai habis, lalu berulang.

## 1. Pesan Perencana Konten ke Telegram

```
🧠 Perencana konten (pustaka): ide dipilih
Kategori: Fakta Singkat
Judul: Apa Itu Tartil?

1. Tartil adalah membaca Al-Qur'an dengan perlahan dan jelas.
2. Setiap huruf dibaca sesuai makhraj dan sifatnya.
3. Rasulullah SAW memerintahkan kita membaca Al-Qur'an dengan tartil.
```

Data yang dibuat Perencana (JSON):

```json
{
  "source": "pustaka",
  "libraryId": "01-apa-itu-tartil",
  "category": "Fakta Singkat",
  "title": "Apa Itu Tartil?",
  "points": [
    "Tartil adalah membaca Al-Qur'an dengan perlahan dan jelas.",
    "Setiap huruf dibaca sesuai makhraj dan sifatnya.",
    "Rasulullah SAW memerintahkan kita membaca Al-Qur'an dengan tartil."
  ],
  "caption": "Tartil bukan soal cepat. Tartil adalah membaca dengan tenang, jelas, dan sesuai kaidah tajwid. Mulailah dari satu huruf yang benar.",
  "storyText": "Tartil adalah membaca Al-Qur'an dengan perlahan dan jelas.",
  "hashtags": []
}
```

Catatan: di mode pustaka, tim editor tidak mengubah teks. Poin, caption, dan teks cerita dipakai apa adanya dari pustaka.

## 2. Caption Akhir yang Dipakai Saat Posting

Sistem menambahkan judul, ajakan, info kelas, dan hashtag bawaan.

```
Apa Itu Tartil?

Tartil bukan soal cepat. Tartil adalah membaca dengan tenang, jelas, dan sesuai kaidah tajwid. Mulailah dari satu huruf yang benar.

📌 Simpan post ini untuk dibaca ulang.
Ikuti @ruang.tartil untuk tips tartil setiap hari.
Kelas online anak TK–SMP — daftar lewat WhatsApp: https://wa.me/6281234567890

#RuangTartil #WadahBelajarAlQuran #BelajarAlQuran #Tartil #Tajwid #BacaAlQuran #KelasOnline
```

## 3. Teks di Gambar

- Gambar feed: judul **"Apa Itu Tartil?"** dan 3 poin di atas.
- Gambar cerita: judul yang sama dan teks cerita **"Tartil adalah membaca Al-Qur'an dengan perlahan dan jelas."**

## 4. Pesan Editor ke Telegram

```
✍️ Editor konten (pustaka): caption & poin siap
Judul: Apa Itu Tartil?

Dikirim ke tim render di GitHub. Pratinjau akan dikirim sebentar lagi.
ID konten: c-20261230-0500-abc
```

## 5. Yang Perlu Diganti Sebelum Dipakai

- `whatsapp` di `content/posts.json`: sekarang masih contoh `6281234567890`. Ganti dengan nomor WhatsApp Ruang Tartil yang asli.
- `handle`: sekarang `@ruang.tartil`. Ganti bila akun resminya berbeda.
