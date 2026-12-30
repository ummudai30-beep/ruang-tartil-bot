# Contoh Hasil Tim AI untuk Satu Konten

Ini contoh keluaran Perencana Konten lalu Editor Konten untuk satu ide.
Bentuknya sama dengan yang nanti dikirim AI saat `AI_API_KEY` dan `AI_MODEL` sudah diisi.
Topik dipilih yang belum ada di pustaka: **Mad Lazim**.

## 1. Pesan Perencana Konten ke Telegram

```
🧠 Perencana konten (AI): ide dipilih
Kategori: Mad
Judul: Mad Lazim: Panjang 6 Harakat

1. Mad lazim terjadi saat mad thabi'i bertemu sukun asli.
2. Dibaca panjang 6 harakat, baik saat washal maupun waqaf.
3. Contohnya huruf muqatta'ah di awal surah, seperti alif lam mim.
```

Data yang dibuat Perencana (JSON):

```json
{
  "category": "Mad",
  "title": "Mad Lazim: Panjang 6 Harakat",
  "points": [
    "Mad lazim terjadi saat mad thabi'i bertemu sukun asli.",
    "Dibaca panjang 6 harakat, baik saat washal maupun waqaf.",
    "Contohnya huruf muqatta'ah di awal surah, seperti alif lam mim."
  ],
  "storyText": "Mad lazim selalu dibaca 6 harakat, tidak boleh kurang."
}
```

## 2. Hasil Editor Konten

Editor merapikan poin, menulis caption, hashtag, dan teks cerita.

```json
{
  "title": "Mad Lazim: Selalu 6 Harakat",
  "points": [
    "Mad lazim terjadi saat mad thabi'i bertemu sukun asli dalam satu kata.",
    "Dibaca panjang 6 harakat, baik saat dibaca terus maupun berhenti.",
    "Contohnya huruf muqatta'ah di awal surah, seperti alif lam mim."
  ],
  "caption": "Ada bacaan yang panjangnya tidak boleh ditawar, yaitu mad lazim. Panjangnya selalu 6 harakat. Yuk, kenali mad lazim agar bacaan kita makin rapi.",
  "hashtags": ["#RuangTartil", "#BelajarAlQuran", "#Tajwid", "#Mad", "#BacaAlQuran", "#KelasOnline", "#Tartil"],
  "storyText": "Mad lazim selalu dibaca 6 harakat, tidak boleh kurang."
}
```

## 3. Caption Akhir yang Dipakai Saat Posting

Sistem menambahkan judul, ajakan, info kelas, dan hashtag bawaan.

```
Mad Lazim: Selalu 6 Harakat

Ada bacaan yang panjangnya tidak boleh ditawar, yaitu mad lazim. Panjangnya selalu 6 harakat. Yuk, kenali mad lazim agar bacaan kita makin rapi.

📌 Simpan post ini untuk dibaca ulang.
Ikuti @ruang.tartil untuk tips tartil setiap hari.
Kelas online anak TK–SMP — daftar lewat WhatsApp: https://wa.me/6281234567890

#RuangTartil #BelajarAlQuran #Tajwid #Mad #BacaAlQuran #KelasOnline #Tartil #WadahBelajarAlQuran
```

## 4. Teks di Gambar

- Gambar feed: judul **"Mad Lazim: Selalu 6 Harakat"** dan 3 poin di atas.
- Gambar cerita: judul yang sama dan teks cerita **"Mad lazim selalu dibaca 6 harakat, tidak boleh kurang."**

## 5. Pesan Editor ke Telegram

```
✍️ Editor konten (AI): caption & poin siap
Judul: Mad Lazim: Selalu 6 Harakat

Dikirim ke tim render di GitHub. Pratinjau akan dikirim sebentar lagi.
ID konten: c-20261230-0512-abc
```

Catatan: contoh ini disusun mengikuti aturan yang sama dengan perintah ke AI. Angka "6 harakat" adalah kaidah tajwid yang mapan. Kalau mau hasil langsung dari AI, isi `AI_API_KEY` dan `AI_MODEL`, lalu jalankan workflow **1. Perencana & Editor**.
