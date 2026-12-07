# TUGAS — Token Radar (make.fun, slug: token-radar-01)

## Yang disuruh (tugas aslinya, dalam bahasa Inggris dari make.fun)
"Build the best token launch radar" — buat dashboard terbaik yang menemukan
protokol yang tokennya belum ada, memberi peringkat berdasarkan implied value
(nilai token seandainya protokol itu menerbitkan token), dan menunjukkan cara
farm tiap protokol. Dashboard pemenang ditampilkan di situs make.fun.

## Hadiah dan tenggat
- Hadiah total $1.325 (~Rp24.393.000, kurs 1 USD = 18.410 IDR):
  juara 1 $1.000, juara 2–5 masing-masing $50, juara 6–10 masing-masing $25.
  Dibayar USDC di Solana. Hanya 10 tempat dibayar.
- Deadline submit: Senin 14 Desember 2026, 17:00 WIB (10:00 UTC).
  Hasil diumumkan paling lambat 1 hari setelah deadline.
- Gratis: entry_fee null, tidak ada biaya masuk.
- Sudah ada 56.484 submission saat dicek 7 Des 2026. Final hanya untuk
  entri yang lolos screening (peringkat dev masuk 40 besar).

## Data yang dipakai (sudah ada di kit, JANGAN diubah)
- File `token-radar-01-kit/input/snapshot.json`: 758 protokol dari DefiLlama
  (diambil 14 Nov 2026), masing-masing 10 field: slug, name, category,
  chains, tvl_usd, change_7d, mcap_usd, listed_at, gecko_id, symbol.
- `floor_usd` = $50.000.000. `watchlist` = 40 protokol: TVL >= floor,
  tidak tercatat punya token (gecko_id dan symbol null), bukan produk
  wrapped/staked/bridge dari token yang sudah ada.
- Watchlist adalah lantai, bukan langit-langit: board boleh (dan wajib)
  menambah protokol pre-token di bawah floor. Board minimal 100 baris.

## Yang harus dihasilkan program (main.ts, Node 22, tanpa network)
- Baca `/input/snapshot.json`, tulis `/output/board.json` (rows 100–4.000,
  tiap row: slug, name, rank 1..N unik, implied_value_usd bilangan bulat
  positif, farm_steps 3–12 langkah, tiap langkah 20–600 karakter).
- Tulis dashboard statis ke `/output/dashboard/` (index.html + minimal
  1 file .css + 1 file .js, total <= 4 MiB, sumber dashboard <= 65.536 byte
  supaya juri baca semuanya, TIDAK BOLEH ada alamat http/https di atribut
  HTML, CSS, atau import JS).
- Salin `screenshots/` (3–4 gambar PNG/JPEG, masing-masing <= 512 KiB,
  sisi panjang <= 1440 px, sisi pendek >= 800 px): 1) board, 2) detail
  satu protokol, 3) tampilan terfilter.
- Tulis `/output/dossier.json` dengan `buildDossier` dari
  `vendor/makefun-board.ts` (harus byte-identik dengan yang library tulis).
- Program jalan 2x dan kedua run harus menulis byte yang sama persis.
- Repo harus dibuat SETELAH kompetisi dibuka (14 Nov 2026 10:00 UTC),
  berlisensi OSI (MIT sudah ada), dan `makefun init` SUDAH dijalankan
  SEBELUM file entry ditulis (sudah: anchor 4c0028968f2456c0f4fb2c48ac75b88243abbd67,
  round 34600492, wallet 8ZbokSiZZu8tcnYtkZjRapeuGeLWF2D9J24YL7QiHt6e).

## Cara juri menilai (AI judge superbot, pairwise, tanpa seri)
Urutan kriteria, yang paling penting dulu:
1. Radar yang bekerja: board menutupi SEMUA watchlist, memberi peringkat
   protokol pre-token berdasarkan implied value yang dinyatakan, dan
   screenshot + kode cocok.
2. Model nilai: implied value mengikuti angka snapshot sendiri — TVL,
   pertumbuhan 7 hari, dan lamanya berjalan tanpa token — bukan daftar
   nama yang di-hardcode; protokol yang tokennya sudah ada dipisah.
3. Farm plan: tiap protokol punya langkah konkret + biaya + waktu, bukan slogan.
4. Dashboard sebagai halaman: bisa di-sort dan di-filter, mudah dibaca,
   ada detail view tiap protokol.
5. Tampilan: palet dipilih, spasi konsisten, huruf terbaca, bukan framework
   tempelan.

## Yang SUDAH dibuat wok (bahan di zip ini, BELUM DI-SUBMIT)
- `repo/main.ts`, `repo/lib/model.ts` (model radar-2), `repo/dashboard/`
  (index.html, app.css, app.js), `repo/vendor/makefun-board.ts`,
  `repo/LICENSE` (MIT), `repo/.makefun/freshness.json` (anchor init).
- Model radar-2: implied = exp(6.965) * tvl^0.522, dikali penyesuaian
  pertumbuhan (bobot 0,25, clamp -60..120%) dan kematangan (0,6..1,0
  selama 1.095 hari, umur tak diketahui = 365 hari), rasio implied/TVL
  dibatasi 0,02..0,60.
- Validasi leave-one-out pada 128 protokol live-token di snapshot:
  model ini median |log error| 1,2234, model starter (TVL x 0,25)
  1,5914. Angka ini dihitung program di `lib/model.ts` (validateModel)
  dan ditampilkan di dashboard.
- Early radar BERSIH: di bawah floor hanya protokol pre-token yang bukan
  bridge / liquid-staking / restaking / CEX, bukan pool berversi, bukan
  wrapped/staked. Starter membiarkan WBTC, Binance staked ETH, Bybit
  masuk ke board pre-token — bahan ini tidak.
- Hasil run lokal (2x, byte-identik): 178 baris (40 watchlist + 138 early),
  24 live-token dipisah. Top 5: 1 Steakhouse Financial $71,2 jt,
  2 Veda $54,3 jt, 3 Gauntlet $54,3 jt, 4 USDD $44,4 jt, 5 Upshift $32,2 jt.
  Dossier 730.836 byte, teks dashboard 28.379 byte (< 65.536, juri baca penuh).
- 3 screenshot asli dashboard ini ada di `repo/screenshots/`:
  1-board.png (board), 2-detail.png (detail Steakhouse Financial),
  3-filtered.png (filter kategori Risk Curators). Ukuran 1280x900,
  149 / 216 / 151 KiB.
- Cara tes ulang: `cd repo && mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json`
  (Node 24 tersedia di mesin ini; grader pakai Node 22.23.4).

## Yang diminta Doni untuk agent berikutnya (perbaiki bahan ini)
1. Perbaiki / tingkatkan bahan di atas supaya bisa masuk 10 besar
   (atau minimal lolos screening final 40 besar). Fokus: model nilai
   yang lebih akurat dan jujur, dashboard yang lebih meyakinkan juri,
   farm plan yang lebih konkret.
2. JANGAN mengubah fakta snapshot, JANGAN hardcode nama protokol sebagai
   pemenang, JANGAN menambah network / API key / secret ke repo.
3. JANGAN submit dulu. Setelah bahan diperbaiki, kirim kembali ke Doni
   untuk dicek. Submit hanya kalau Doni bilang submit.
4. Perhatikan transcript gate make.fun: entry hanya valid kalau transkrip
   sesi AI yang membangunnya di-upload (bundle), sesi dimulai setelah
   kompetisi dibuka, minimal 5 assistant turn berisi teks, file entrypoint
   punya baris yang ditulis agen dan direvisi (>= 2 pesan write/edit),
   dan minimal 30% baris terhitung ditulis agen. Baca
   `token-radar-01-kit/RULES.txt` bagian "Transcript gate" sebelum submit.
5. Submit (nanti, kalau Doni suruh): source bundle via kit CLI
   `node token-radar-01-kit/cli/makefun.mjs submit --competition token-radar-01 --source <repo> --commit <sha> --title "<nama>" --bundle transcripts.tar.gz --keypair <keypair @zenbase>`,
   lalu `status --submission <id>` sampai checks selesai. Akun @zenbase,
   wallet Solana 8ZbokSiZZu8tcnYtkZjRapeuGeLWF2D9J24YL7QiHt6e, API key
   tersimpan di ~/.makefun/credentials (berlaku s.d. 5 Jan 2027).
   JANGAN PERNAH minta private key / recovery phrase ke Doni.
