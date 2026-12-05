# 03 — Spesifikasi Gerbang Keputusan (Gate A & Gate B) & Log Keputusan

- **Proyek:** CLAIMPROOF
- **Versi:** 1.0 — Dibekukan sebelum eksekusi pertama (1 Desember 2026)
- **Tujuan:** Menggantikan "Gerbang Hari 2" lama yang cacat urutan waktu (Skeptic & Scorer baru ada di Hari 3) menjadi dua gerbang berurutan berbasis komponen yang benar-benar sudah dibangun pada hari pengujian, dengan aturan lulus tertulis **sebelum data dilihat**.

---

## 1. Aturan Keras Anti-Peeking (*Holdout Lock*)

> **TIDAK ADA SATU PUN AMBANG ($\tau$, $\theta_{\text{VGR}}$, $\rho_{\text{con}}$), BOBOT SCORER, PROMPT, ATAU FILTER KEBOCORAN YANG BOLEH DIUBAH SETELAH MELIHAT DATA PARUH HOLDOUT (`n = 15`).**

- Seluruh eksperimen Gerbang A (uji verbatim), Gerbang B (ablasi Skeptic), dan penyetelan maksimal 3 parameter kalibrasi dijalankan secara eksklusif pada **`calibration_split` (`n = 15`)** yang didefinisikan di `01-market-eval-set.md`.
- Paruh holdout (`holdout_split`, `n = 15`) dibuka **maksimal 1 kali** pada run evaluasi resmi Hari 5 (pasca *feature freeze*). Jika terjadi kegagalan infrastruktur murni saat run holdout (mis. API key kedaluwarsa atau timeout jaringan), hanya masalah infrastruktur yang boleh diperbaiki dan wajib dicatat pada Log Keputusan dengan `run_id` baru tanpa menyentuh ambang atau logika skor.

---

## 2. Gerbang A — Akhir Hari 2 (Selasa, 2 Desember 2026)

### 2.1 Ruang Lingkup & Pertanyaan Keputusan

Pada akhir Hari 2, komponen yang sudah siap adalah **Tahap 1 Decomposer**, **Tahap 2 Researcher** (Keenable search + fetch markdown penuh), **Tahap 2b Provenance Graph Engine** (*Verbatim Span Grounding* + *Echo-Chamber Collapse*), serta **Baseline** (satu panggilan Gemini + search dengan filter kebocoran dua lapis yang sama).

Gerbang A menjawab dua pertanyaan empiris sebelum UI atau kosmetik dibangun:
1. Apakah **Verbatim Guard** memblokir mayoritas besar kutipan halusinasi yang lolos pada baseline?
2. Apakah **Echo-Chamber Collapse** benar-benar menyala pada data web nyata dari Keenable?

### 2.2 Protokol Pengukuran

1. **Uji A1 — Baseline Verbatim-Failure Rate vs Verbatim Guard (`n = 15` paruh kalibrasi):**
   - Jalankan **Baseline** (1 panggilan Gemini + search) dan **Pipeline Tahap 1–2b dengan Verbatim Guard** pada `calibration_split` (`n = 15`).
   - Audit seluruh kutipan yang diloloskan Baseline menggunakan Verbatim Matcher yang sama (terhadap teks markdown penuh halaman sumber):
     - $H_{\text{base}}$ = jumlah kutipan dalam keluaran Baseline yang **gagal** Verbatim Span Grounding (`verbatim-failure count`), dan $r_{\text{base}} = H_{\text{base}} / Q_{\text{base}}$.
     - $H_{\text{blocked}}$ = jumlah kutipan dari $H_{\text{base}}$ yang berhasil **diblokir** ketika dilewatkan melalui Verbatim Guard (sekaligus verifikasi tingkat kutipan halusinasi yang lolos akhir di pipeline CLAIMPROOF, $r_{\text{guard}}$, target `0%`).
   - Hitung tingkat blokir:
     $$\text{Guard Block Rate} = \frac{H_{\text{blocked}}}{H_{\text{base}}} \times 100\%$$
     *(Kasus batas: bila $H_{\text{base}} = 0$ pada 15 klaim, jalankan uji mutasi deterministik atas 20 kutipan yang dipelintir kata/angkanya dan wajib mencapai recall blokir $\ge 80\%$ serta false-block $\le 10\%$ pada kutipan sah).*

2. **Uji A2 — Pemicuan *Echo-Chamber Collapse* pada 5 Kasus *Citation Laundering* Nyata (dengan Protokol Proteksi Holdout):**
   - Gunakan parameter awal beku **$\tau = 0.50$** (sesuai `02-scorer-collapse-spec.md`).
   - Definisi "collapse menyala" pada kasus $i$: $\text{EIS}_i < \text{raw\_source\_count}_i$ (setidaknya 2 halaman sumber yang berhasil di-fetch dan memiliki kutipan ter-grounding menyatu ke dalam 1 klaster akar).
   - **Protokol Proteksi Holdout (2 langkah berurutan):**
     - **Langkah 1 (Paruh Kalibrasi dulu — 3 kasus: `CL-01`, `CL-02`, `CL-04`):** Jika $\ge 2$ dari 3 kasus menyala, maka syarat **$\ge 2$ dari 5 kasus** sudah **terpenuhi secara matematis** tanpa pernah membuka 2 kasus holdout (`CL-03`, `CL-05`). Paruh holdout tetap 100% tersegel dan $\tau$ tetap boleh dikalibrasi di paruh kalibrasi.
     - **Langkah 2 (Hanya jika Langkah 1 memberi `0/3` atau `1/3`):** Jalankan diagnostik beku ($\tau = 0.50$) pada `CL-03` dan `CL-05` untuk mengevaluasi total `k / 5`. **Konsekuensi wajib bila Langkah 2 dipakai:** parameter **$\tau$ dibekukan permanen di `0.50`** dan dicoret dari daftar kalibrasi (hanya tersisa maksimal 2 parameter kalibrasi: $\theta_{\text{VGR}}$ dan $\rho_{\text{con}}$) agar tidak ada penyetelan pasca-melihat data holdout.

### 2.3 Aturan Lulus Tertulis Sebelumnya & Matriks Keputusan Gerbang A

| Kondisi Uji | Ambang Lulus (*Pre-Written Pass Rule*) | Hasil & Aksi Wajib |
|---|---|---|
| **A1 LULUS** (`Guard Block Rate >= 80%`) **DAN** **A2 LULUS** (`collapse menyala pada >= 2 dari 5 kasus laundering`) | **LULUS PENUH** | Pertahankan bingkai penuh **CLAIMPROOF — Marketing, Green & Health Claims Compliance Auditor** dengan *Echo-Chamber Collapse* + *Verbatim Grounding* sebagai mekanisme pembeda utama. Lanjut ke Hari 3 (Skeptic, Scorer, Arbiter). |
| **A1 LULUS** (`>= 80%`) **DAN** **A2 GAGAL** (`collapse menyala pada < 2 dari 5 kasus laundering`) | **PIVOT TERKENDALI DI GERBANG A** | **Pivot segera ke bingkai "Citation Forensics"** (audit forensik sitasi klaim / keluaran AI: apakah kutipan benar-benar ada secara verbatim, apakah sumber dapat di-fetch, dan bagaimana jejak rujukannya) **memakai mesin yang sama persis** (Decomposer + Researcher + Provenance Graph Engine + Verbatim Guard + Scorer + Arbiter). Hanya tagline, copy UI, narasi write-up, dan skrip video yang diubah — **0 tulis ulang mesin**. Keputusan diambil sekali dan tidak dibuka lagi. |
| **A1 GAGAL** (`Guard Block Rate < 80%`) | **BLOKIR & PERBAIKI GUARD** | Hentikan pembangunan fitur baru; perbaiki normalizer / pencocokan trigram Verbatim Guard (maks 2 jam, diuji hanya pada `calibration_split`), lalu ulangi Uji A1 hingga $\ge 80\%$ sebelum masuk Hari 3. |

---

## 3. Gerbang B — Akhir Hari 3 (Rabu, 3 Desember 2026)

### 3.1 Ruang Lingkup & Pertanyaan Keputusan

Pada akhir Hari 3, seluruh pipeline 5 tahap telah selesai termasuk **Tahap 3 Skeptic** (model lintas-keluarga non-Gemini hasil uji asap Hari 1), **Tahap 4 Deterministic Epistemic Scorer v1.0**, dan **Tahap 5 Arbiter Terkendali**.

Gerbang B menjawab satu pertanyaan kausal: **Apakah tahap Skeptic benar-benar menurunkan *False-Supported Rate* (FSR)?**

### 3.2 Protokol Ablasi Terkontrol (Paruh Kalibrasi `n = 15`)

Semua konfigurasi diputar di atas **snapshot retrieval Tahap 2 yang identik** (di-checkpoint di Neon Postgres) untuk `calibration_split` (`n = 15`) agar varians pencarian tidak mencemari perbandingan:

| Konfigurasi | Tahap yang Dijalankan | Tujuan |
|---|---|---|
| **`B0` — Tanpa Skeptic** | Tahap 1 → Tahap 2 → Tahap 2b → Tahap 4 (Scorer v1.0) → Tahap 5 | Kontrol dasar tanpa serangan adversarial. Menghasilkan $\text{FSR}_{\text{no-skeptic}}$. |
| **`B1` — Dengan Skeptic (Lintas-Keluarga Non-Gemini)** | Tahap 1 → Tahap 2 → Tahap 2b → **Tahap 3 (Skeptic non-Gemini)** → Tahap 2b → Tahap 4 → Tahap 5 | Konfigurasi produksi utama. Menghasilkan $\text{FSR}_{\text{with-skeptic}}$. |
| **`B2` — Ablasi Sekunder: Sesama Keluarga (`Gemini-as-Skeptic`)** *(opsional murah di atas checkpoint yang sama)* | Sama seperti `B1`, tetapi Tahap 3 memakai model keluarga Gemini | Menguji secara empiris apakah perbedaan keluarga model benar-benar menambah penurunan FSR dibanding sesama keluarga. Dilaporkan jujur apa pun hasilnya. |

> **Kejujuran vendor:** Dokumentasi, diagram, kode, dan tag *Built With* hanya mencantumkan model non-Gemini yang benar-benar lolos uji asap Hari 1 dan dipakai pada `B1` (tidak menyisakan nama vendor lain apabila tidak dipakai di produksi).

### 3.3 Aturan Lulus Tertulis Sebelumnya & Matriks Keputusan Gerbang B

Hitung penurunan relatif *False-Supported Rate* pada `calibration_split` (`n = 15`):

$$\Delta_{\text{rel}}\text{FSR} = \frac{\text{FSR}_{\text{no-skeptic}} - \text{FSR}_{\text{with-skeptic}}}{\text{FSR}_{\text{no-skeptic}}} \times 100\%$$

| Hasil Teramati pada Paruh Kalibrasi | Status Gerbang B | Aksi Wajib |
|---|---|---|
| **$\text{FSR}_{\text{no-skeptic}} > 0$** **DAN** **$\Delta_{\text{rel}}\text{FSR} \ge 20\%$** *(yakni $\text{FSR}_{\text{with-skeptic}} \le 0.80 \cdot \text{FSR}_{\text{no-skeptic}}$)* | **LULUS** | Tahap Skeptic tetap menjadi sorotan utama di arsitektur, tab `/benchmarks`, dan momen #2 video demo, didukung angka ablasi `B0` vs `B1` (plus `B2`). |
| **$\Delta_{\text{rel}}\text{FSR} < 20\%$** *(atau $\text{FSR}_{\text{with-skeptic}} \ge \text{FSR}_{\text{no-skeptic}}$)* | **GAGAL (DEMOSI JUJUR)** | Tahap Skeptic **TETAP dipertahankan di dalam pipeline** (karena masih menambah bukti tandingan ter-grounding pada Audit Dossier), **TETAPI diturunkan posisinya (*demoted*) di write-up dan video** — tidak lagi dipromosikan sebagai penggerak utama akurasi. **Seluruh hasil ablasi `B0` vs `B1` dilaporkan apa adanya secara jujur** (termasuk tambahan biaya & latensi per klaim). |
| **$\text{FSR}_{\text{no-skeptic}} = 0\%$** *(efek plafon / pembagi nol)* | **CEILING EFFECT (DEMOSI JUJUR)** | Penurunan relatif tidak terdefinisi karena Verbatim Guard + Collapse + Scorer sudah menekan FSR ke `0%` tanpa Skeptic. Skeptic tetap dipertahankan di pipeline untuk kedalaman dossier (konversi `Unsupported` → `Contradicted` bila bukti kontra primer ditemukan), tetapi posisinya diturunkan pada klaim utama write-up dan hasil ablasi dilaporkan jujur. |

---

## 4. Log Keputusan (*Decision Log Table*)

Setiap keputusan gerbang dan kunci konfigurasi wajib dicatat pada tabel ini segera setelah run selesai, ditandatangani dengan pengenal run Postgres (`run_id`), hash commit Git (`commit_sha`), dan hash manifest set eval (`manifest_sha256`).

| Tanggal (WIB) | Gerbang / Tonggak | Angka Teramati | Keputusan | Ditandatangani oleh Run (`run_id` / `commit_sha`) |
|---|---|---|---|---|
| **1 Des 2026** | **Pra-Run Lock** *(Spesifikasi v1.0 & Split 15/15)* | `n = 30` (15 ASA + 10 AVeriTeC + 5 Laundering); Split `15 cal / 15 holdout`; Scorer v1.0 beku: $\tau=0.50$, $\theta_{\text{VGR}}=0.80$, $\rho_{\text{con}}=0.30$ | Spesifikasi `01`, `02`, `03` dibekukan sebelum run pertama | `run_id: PRE-RUN-LOCK` / `commit: TBD-DAY1-MANIFEST` |
| **3 Des 2026** *(Hari 3, 12:37 WIB)* | **Gerbang A** *(Verbatim Guard + Collapse)* — **LULUS PENUH** | `r_base = 0%` (`H_base = 0/52` kutipan, **15/15 klaim kalibrasi terukur** — 11 baseline segar diselesaikan Hari 3 sesudah perbaikan `maxOutputTokens` Gemini 4096 → 16384, akar kegagalan Hari 2/3 pagi: model reasoning memotong balasan JSON di tengah, `finishReason: MAX_TOKENS`); kasus batas docs/03 §2.2: uji mutasi guard recall **`83,3%`** (`10/12` twisted terblokir — dari 20 kutipan genuine hanya 12 yang bisa dipelintir angka/kata, syarat `>= 80%`), false-block **`0%`** (`0/20` genuine, syarat `<= 10%`) → **A1 LULUS**; Collapse laundering kalibrasi = **`2/3`** (`CL-01` Raw 8 → EIS 4, `CL-02` Raw 8 → EIS 4, `CL-04` Raw 5 → EIS 5 tidak menyala — retrieval live bervariasi vs Hari 2) → **A2 LULUS** (`>= 2/3` memenuhi `>= 2/5` secara matematis, holdout `CL-03`/`CL-05` tetap tersegel); bukti sampingan: baseline menjawab `Substantiated` pada 9/15 klaim padahal hanya 3 yang benar Substantiated (FSR baseline `7/12 = 58,3%` — baseline terlalu percaya halaman vendor, inilah yang harus dikalahkan pipeline di Gerbang B) | **☑ LULUS PENUH** — bingkai penuh **CLAIMPROOF — Marketing, Green & Health Claims Compliance Auditor** dipertahankan; lanjut Hari 3 (Skeptic, Scorer, Arbiter) | `run_id: gate-a-20261203-final` / `commit: e3e454d` / `manifest_sha256: 231e0ed59ead4a194ccc9baae96b23bfed4ba5388ef9324aeb6c36d7ad5e4af5` |
| **3 Des 2026** *(Akhir Hari 3)* | **Gerbang B** *(Ablasi Skeptic di Kalibrasi)* | `FSR_no_skeptic (B0) = 33,3%` (`4/12`, akurasi 53,3%, Brier 0,2588); `FSR_with_skeptic (B1, Nemotron) = 41,7%` (`5/12`, akurasi 46,7%, Brier 0,2876); `Δ_rel FSR = −25,0%` (syarat `>= 20%`); `B2 (Gemini-as-Skeptic) FSR = —` (opsional, TIDAK SELESAI: 9/15, dihentikan 10:15 WIB sesudah CL-01 macet ~24 mnt, `skepticFailed` 2/9 — keputusan tidak bergantung B2). False-Substantiated B1: CL-01 (**BARU** — di B0 benar Unsupported), CL-04, AV-02, AV-03, AV-04. Mekanisme: counter-query Skeptic mengembalikan halaman yang ikut mengulang mitos sebagai fakta (CL-01/CL-04) + heuristik polaritas salah membaca negasi sumber primer (AV-03). Arbiter violations **0/45** (perbaikan presisi penuh Hari 3 bekerja; run pertama yang dibatalkan sempat 3/3 per item karena prompt `0.720` vs validator `0.71953125`) | *[ ] LULUS (Skeptic sorotan utama)*<br>**[x] DEMOSI JUJUR (Skeptic dipertahankan, ablasi dilaporkan jujur)** — Skeptic tetap di pipeline (bukti tandingan ter-grounding di Audit Dossier) tetapi DITURUNKAN dari sorotan utama write-up/video; angka ablasi dilaporkan apa adanya. Tindak lanjut Hari 4: perbaiki heuristik polaritas (pola negasi) + re-checkpoint sebelum Kalibrasi Lock | `run_id: gate-b-20261203` / `commit: d5e1360` / `manifest_sha256: 231e0ed59ead4a194ccc9baae96b23bfed4ba5388ef9324aeb6c36d7ad5e4af5` |
| **4 Des 2026** *(Pra-Freeze)* | **Kalibrasi Lock** *(Penyetelan Maks 3 Parameter di Kalibrasi)* | Perbaikan polaritas v2-negasi dulu (researcher.ts `classifyQuotePolarity`: pola "recommends against", "not authorized/approved", "should not use", "only ... within clinical trials", "not effective" + aturan AV-04 — pola negasi ditekan bila asersi sendiri bernegasi); re-checkpoint deterministik dari markdown tersimpan Gerbang B (0 LLM, URL+markdown identik, teks kutipan diasertasi identik): **7 flip, semua AV-03 SUPPORTS → CONTRADICTS** (2 flip AV-04 yang mula-mula muncul DIBATALKAN oleh aturan AV-04 — kutipan "NOT effective" mendukung asersi "masks are not effective"). Baseline baru v1.0 di snapshot kalibrasi: **FSR 3/12 = 25,0%** (CL-04, AV-02, AV-04; AV-03 keluar dari false-Substantiated), Acc 53,3%, Brier 0,2045 (dari B0 Gerbang B: FSR 33,3%, Brier 0,2588). Grid 150 kombinasi (τ×θ×ρ), replay Tahap 2b+4 B0, validasi replay 0 mismatch status vs B0 Gerbang B (drift confidence maks 0,00003 — recency wall-clock), lantai FSR grid **2/12** (60/150 kombinasi; echo 2/3 di SEMUA kombinasi — CL-04 tidak pernah collapse). **Pemenang: τ = 0,50, θ_VGR = 0,80, ρ_con = 0,25** (hanya ρ_con bergerak dari v1.0; tie-break L1 = 0,05); Kalibrasi `n=15`: **Acc 53,3%, FSR 16,7% (2/12: CL-04, AV-04), Brier 0,1858**, echo-caught 2/3; replay pemenang deterministik (0 mismatch status, drift maks 1e-8). Sisa false-Substantiated: CL-04 (mitos 8 gelas diulang luas sebagai fakta — butuh bukti kontra, bukan ambang) + AV-04 (kasus nuansa fact-check yang tak terjangkau ambang). Akurasi tidak naik di grid mana pun (maks 53,3%) — dicatat jujur, bukan disembunyikan | **Scorer v1.0-cal BEKU: τ=0,50, θ_VGR=0,80, ρ_con=0,25** (`SCORER_V1_CAL` di `src/lib/graph/types.ts`; production default sejak commit ini). Holdout TETAP tersegel — evaluasi resmi Hari 5 memakai v1.0-cal tanpa ubah ambang lagi | `run_id: calibrate-2026-12-04` / `commit: 2ab66b4` / `manifest_sha256: 231e0ed59ead4a194ccc9baae96b23bfed4ba5388ef9324aeb6c36d7ad5e4af5` |
| **5 Des 2026** *(Feature Freeze)* | **Evaluasi Resmi Holdout (`n = 15`)** | Holdout `n=15`, pipeline produksi B1 (Nemotron Skeptic + Arbiter, Scorer v1.0-cal beku): Acc **33,3% (5/15)** — JAUH di bawah kalibrasi 53,3%; FSR **60,0% (6/10)** — JAUH di atas kalibrasi 16,7%; false-Substantiated: **CL-03, CL-05, AV-06, AV-08, AV-09, AV-10**; Hallucination: **1 kutipan terblokir** (mean VGR 1,0); Echo-Chamber **2/2** (CL-03 EIS 12/14, CL-05 EIS 11/13); Brier $\text{BS}_{\text{sup}}=\mathbf{0,4087}$, $\text{BS}_{\text{verdict}}=\mathbf{0,4535}$; ECE **0,3565** (bin atas (0.75, 1.00]: prediksi rata-rata 0,8541 vs aktual 0,25 — gap 0,6041, overconfidence berat); Cost **tidak terukur** (free tier, tidak ada paid call yang dilacak); Latensi **p50=58,0 dtk / p95=375,2 dtk** (AV-10 375 dtk); Skeptic failed **0/15**, Arbiter violations blocked **0**. **Interupsi infra di tengah run (dicatat jujur):** attempt 1 (12:00 WIB) terbunuh SIGTERM eksternal 12:33 WIB saat replay 1/15 — checkpoint 15/15 SUDAH tersimpan; attempt 2 (12:34 WIB) resume implisit via skrip yang sama (15/15 snapshot dilewati, replay dari snapshot identik, 0 ubah kode/ambang). `run_id` sama di kedua attempt karena skrip menurunkannya dari tanggal (`holdout-2026-12-05`); angka resmi = attempt 2 yang selesai. Replay tidak 100% deterministik (Skeptic = LLM): ASA-03 attempt 1 conf 0,6097/EIS 13 vs attempt 2 conf 0,6263/EIS 11 — vonis sama (Unsupported, benar). **Vonis jujur:** kalibrasi TIDAK menggeneralisasi ke holdout — pipeline over-substantiate di holdout (8/15 vonis Substantiated, hanya 2 benar) dan Skeptic tidak menyelamatkan satu pun dari 6 false-Substantiated. Angka ini dipublikasikan apa adanya di `/benchmarks`; keputusan submit 6 Des malam tetap di tangan Boy + agen utama dengan angka ini di depan mata | **FINAL — Nihil ubah ambang/bobot/prompt sesudah baris ini** | `run_id: holdout-2026-12-05` / `commit: 6468ad7` / `manifest_sha256: 231e0ed59ead4a194ccc9baae96b23bfed4ba5388ef9324aeb6c36d7ad5e4af5` |

---

## 5. Daftar Periksa Kepatuhan Eksperimen Sebelum Submit

1. **Integritas urutan waktu:** Timestamp commit `eval-manifest-v1.json` dan dokumen `01`/`02`/`03` mendahului timestamp `run_id` Gerbang A, Gerbang B, Kalibrasi, dan Holdout.
2. **Nol kebocoran penyetelan holdout:** Tidak ada commit perubahan pada `tau`, `vgrThreshold`, `contradictionRatio`, bobot scorer, atau filter kebocoran yang memiliki timestamp setelah `run_id` Evaluasi Resmi Holdout.
3. **Transparansi penuh di `/benchmarks`:** Semua angka pada baris Evaluasi Resmi Holdout dan hasil ablasi Gerbang B (termasuk bila hasilnya marjinal/negatif) dipublikasikan langsung dari Postgres tanpa seleksi manual.
