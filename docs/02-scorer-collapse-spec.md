# 02 — Spesifikasi Deterministic Epistemic Scorer, Echo-Chamber Collapse & Verbatim Span Grounding

- **Proyek:** CLAIMPROOF
- **Versi Formula:** **v1.0 — Dibekukan sebelum run pertama (1 Desember 2026)**
- **Eksekusi:** 100% kode TypeScript deterministik (**0 panggilan LLM**) pada Tahap 2b (*Provenance Graph Engine*) dan Tahap 4 (*Deterministic Epistemic Scorer*)
- **Jaminan Replay Deterministik:** Untuk snapshot retrieval Postgres yang sama (`retrieval_snapshot_sha256`), eksekusi ulang Tahap 2b + Tahap 4 wajib menghasilkan vonis, angka `confidence`, dan `verdict_sha256` yang **identik bit-per-bit**.

---

## 1. Definisi Input & Bobot Sumber

### 1.1 Bobot Sumber (*Source Weights*)

Setiap URL kandidat diklasifikasikan secara deterministik ke salah satu dari tiga kelas bobot:

| Kelas Sumber | Bobot $w_{\text{src}}$ | Kriteria Klasifikasi Deterministik |
|---|---|---|
| **Primary Source** (Sumber Primer) | **`1.0`** | Jurnal ilmiah *peer-reviewed* (`doi.org`, `pubmed.ncbi.nlm.nih.gov`, `pmc.ncbi.nlm.nih.gov`, `nature.com`, `thelancet.com`, `nejm.org`, `bmj.com`, `sciencedirect.com`, `jamanetwork.com`), uji klinis terdaftar (`clinicaltrials.gov`), badan regulasi/standar/statistik resmi (`.gov`, `.gov.uk`, `europa.eu`, `efsa.europa.eu`, `who.int`, `oecd.org`, `iso.org`, `sec.gov`), repositori akademik (`.edu`, `.ac.uk`, `arxiv.org` khusus klaim teknis), atau teks regulasi/undang-undang resmi. |
| **Secondary Source** (Sumber Sekunder) | **`0.5`** | Media berita arus utama, blog industri, majalah perdagangan, artikel rangkuman konsultan tanpa data mentah, Wikipedia, serta siaran pers / halaman pemasaran milik pengklaim (*self-published PR*). **Default konservatif = `0.5`** untuk domain yang tidak cocok daftar primer. |
| **Unfetchable Source** (`SOURCE_UNFETCHABLE`) | **`0.0`** | Halaman gagal di-fetch oleh Keenable (HTTP 403, 404, 429, timeout, atau *hard paywall* dengan konten teks $< 150$ karakter). Tetap tampil sebagai node bertanda khusus di DAG untuk transparansi, tetapi tidak berkontribusi pada EIS maupun bobot bukti. |

### 1.2 Definisi Variabel Input Scorer

Seluruh variabel dihitung per asersi atomik hasil Tahap 1 Decomposer:

| Variabel | Simbol | Domain | Definisi Eksak |
|---|---|---|---|
| **Effective Independent Sources** | $\text{EIS}$ | $\mathbb{Z}_{\ge 0}$ | Jumlah klaster independen hasil *Echo-Chamber Collapse* (Bagian 4) yang memuat **$\ge 1$ kutipan lulus Verbatim Span Grounding** dari sumber ter-fetch ($w_{\text{src}} > 0$). Dipecah juga menjadi $\text{EIS}_{\text{sup}}$ (klaster dengan kutipan ter-grounding `SUPPORTS`), $\text{EIS}_{\text{con}}$ (klaster dengan kutipan ter-grounding `CONTRADICTS`), dan $\text{EIS}_{\text{primary}}$ (klaster ter-grounding dengan akar bertipe sumber primer). |
| **Primary Source Ratio** | $\text{PSR}$ | $[0, 1]$ | $\text{PSR} = \dfrac{\text{EIS}_{\text{primary}}}{\text{EIS}}$ jika $\text{EIS} > 0$; else $0$. Dihitung di tingkat klaster independen agar 10 blog sekunder yang mengulang 1 kutipan tidak mendistorsi penyebut. |
| **Verbatim Grounding Rate** | $\text{VGR}$ | $[0, 1]$ | $\text{VGR} = \dfrac{Q_{\text{grounded}}}{Q_{\text{claimed}}}$ jika $Q_{\text{claimed}} > 0$; else $0$, di mana $Q_{\text{claimed}}$ = total kutipan yang diajukan Researcher + Skeptic dan $Q_{\text{grounded}}$ = jumlah kutipan yang lulus *Verbatim Span Grounding* (Bagian 5). |
| **Recency Decay** | $R_k$ | $[0.50, 1.00]$ | Faktor peluruhan usia untuk tiap klaster $k$ berdasarkan `published_at` akar klaster terhadap tanggal referensi klaim $t_{\text{ref}}$ (default: tanggal audit jika tanggal klaim tidak eksplisit): $\Delta t_k = \max\left(0,\ \dfrac{t_{\text{ref}} - t_{\text{pub},k}}{365.25}\right)$ tahun, $$R_k = \max\left(0.50,\ 2^{-\Delta t_k / 5.0}\right)$$ (half-life $H = 5{,}0$ tahun; lantai $0{,}50$). Jika `published_at` tidak tersedia (`null`), diterapkan penalti konservatif $R_k = 0.75$. |
| **Supporting Weight** | $W_{\text{sup}}$ | $\mathbb{R}_{\ge 0}$ | Bobot kumulatif **per klaster independen** berpolaritas mendukung (`SUPPORTS`), maksimal 1 kontribusi per klaster: $$W_{\text{sup}} = \sum_{k \in \mathcal{K}_{\text{sup}}} w_k \cdot R_k$$ dengan $w_k = w_{\text{src}}(\text{root}(C_k)) \in \{0.5, 1.0\}$. |
| **Contradiction Weight** | $W_{\text{con}}$ | $\mathbb{R}_{\ge 0}$ | Bobot kumulatif **per klaster independen** berpolaritas membantah (`CONTRADICTS`, terutama dari serangan Skeptic), maksimal 1 kontribusi per klaster: $$W_{\text{con}} = \sum_{k \in \mathcal{K}_{\text{con}}} w_k \cdot R_k$$ dengan $w_k = w_{\text{src}}(\text{root}(C_k)) \in \{0.5, 1.0\}$. |
| **Degradation Cap** | $C_{\text{cap}}$ | `0.45` (konstan) | Plafon keras confidence $= 0.45$ yang aktif apabila $\text{EIS} < 2$ **ATAU** `stage_failed == true` (ada kegagalan/timeout/429 pada tahap pipeline mana pun, menandai job sebagai `COMPLETED_DEGRADED`). Saat aktif, status **`Substantiated` dilarang mutlak**. |

---

## 2. Tabel Keputusan Deterministik (*Decision Table*)

Status vonis dievaluasi **berurutan dari Prioritas 1 ke Prioritas 5** (*first match wins*). Partisi ini bersifat saling lepas (*mutually exclusive*) dan tuntas (*collectively exhaustive*) atas seluruh ruang input.

| Prioritas | Status Vonis | Syarat Deterministik Eksak | Catatan & Tindakan Lanjutan |
|---|---|---|---|
| **1** | **`Non-checkable Opinion`** | Asersi diklasifikasikan subjektif / *advertising puffery* (non-falsifiable) oleh Tahap 1 Decomposer (`is_subjective == true`). | Pipeline berhenti di Tahap 1 (0 panggilan search/Skeptic). `confidence = null` (tidak masuk perhitungan Brier Score klaim faktual). |
| **2** | **`Unverifiable`** | (a) Tidak ada bukti relevan ter-grounding ($\text{EIS} = 0$, sehingga $W_{\text{sup}} = 0 \land W_{\text{con}} = 0$), **ATAU** (b) semua URL kandidat gagal di-fetch ($N_{\text{fetched}} = 0$, seluruhnya `SOURCE_UNFETCHABLE`), **ATAU** (c) asersi ditandai membutuhkan data privat/internal non-publik (`requires_private_data == true`) tanpa publikasi independen ter-grounding ($\text{EIS} = 0$). | Khusus kasus data privat atau paywall, sistem wajib mengeluarkan blok **Evidence Request** berbasis template (daftar dokumen spesifik yang perlu diserahkan untuk verifikasi, mis. laporan uji klinis RCT, sertifikat LCA teraudit ISO 14040). |
| **3** | **`Contradicted`** | Terdapat **$\ge 1$ klaster bukti kontra primer yang ter-grounding** ($N_{\text{primary\_con}} \ge 1$) **DAN** $W_{\text{con}} > W_{\text{sup}}$. | Jika $\text{EIS} = 1$ (baru 1 klaster primer kontra) atau `stage_failed == true`, status tetap `Contradicted` namun `confidence` dibatasi oleh Degradation Cap $\le 0.45$. |
| **4** | **`Substantiated`** | **Semua 5 kondisi wajib terpenuhi serentak:**<br>1. `stage_failed == false`<br>2. $\text{EIS}_{\text{sup}} \ge 2$ (sekaligus $\text{EIS} \ge 2$)<br>3. Terdapat **$\ge 1$ sumber primer pendukung ter-grounding** ($N_{\text{primary\_sup}} \ge 1$)<br>4. $\text{VGR} \ge \theta_{\text{VGR}}$ *(nilai awal beku: `0.80`)*<br>5. $W_{\text{con}} < \rho_{\text{con}} \cdot W_{\text{sup}}$ *(nilai awal beku: `0.30`)* | **Tidak dapat ditawar oleh Arbiter.** Jika salah satu kondisi meleset, langsung turun ke Prioritas 5 (`Unsupported`). |
| **5** | **`Unsupported`** | Terdapat bukti relevan ter-grounding ($\text{EIS} \ge 1$), tetapi tidak memenuhi syarat `Contradicted` maupun `Substantiated` — termasuk: $\text{EIS}_{\text{sup}} < 2$ (kasus echo-chamber runtuh), 0 sumber primer pendukung, $\text{VGR} < \theta_{\text{VGR}}$, bukti berkonflik ($W_{\text{con}} \ge \rho_{\text{con}} W_{\text{sup}}$ tanpa bukti kontra primer dominan), atau `stage_failed == true`. | Menangkap klaim pemasaran/hijau yang hanya disokong blog sekunder, siaran pers berantai, atau bukti tak lengkap. |

---

## 3. Rumus Confidence Tertutup (*Explicit Closed-Form Confidence Formula*)

### 3.1 Komponen Formula

1. **Skor Independensi Tersaturasi ($S_{\text{EIS}} \in [0, 1]$):**
   $$S_{\text{EIS}} = \min\left(1.0,\ \frac{\ln(1 + \text{EIS})}{\ln 6}\right)$$
   *(Nilai rujukan: $\text{EIS}=0 \to 0.000$, $\text{EIS}=1 \to 0.387$, $\text{EIS}=2 \to 0.613$, $\text{EIS}=3 \to 0.774$, $\text{EIS}=4 \to 0.898$, $\text{EIS}\ge 5 \to 1.000$.)*

2. **Penalti Kontradiksi ($P_{\text{con}} \in [0, 0.80]$):**
   $$r_{\text{conflict}} = \begin{cases} 0 & \text{jika } W_{\text{sup}} + W_{\text{con}} = 0 \\ \dfrac{W_{\text{sup}}}{W_{\text{sup}} + W_{\text{con}}} & \text{jika status} = \text{Contradicted} \\ \dfrac{W_{\text{con}}}{W_{\text{sup}} + W_{\text{con}}} & \text{lainnya} \end{cases}, \qquad P_{\text{con}} = 0.80 \cdot r_{\text{conflict}}$$

3. **Faktor Kebaruan Rata-Rata ($F_{\text{rec}} \in \{0\} \cup [0.925, 1.000]$):**
   $$F_{\text{rec}} = \begin{cases} 0 & \text{jika } \text{EIS} = 0 \\ 0.85 + 0.15 \cdot \bar{R} & \text{jika } \text{EIS} \ge 1 \end{cases}$$
   di mana $\bar{R}$ adalah rata-rata $R_k$ atas klaster pembentuk vonis (klaster kontra untuk `Contradicted`, klaster pendukung untuk `Substantiated`, seluruh klaster ter-grounding untuk `Unsupported`).

4. **Confidence Mentah, Clamping, dan Degradation Cap:**
   $$C_{\text{raw}} = \left(0.45 \cdot S_{\text{EIS}} + 0.25 \cdot \text{PSR} + 0.30 \cdot \text{VGR}\right) \cdot \left(1 - P_{\text{con}}\right) \cdot F_{\text{rec}}$$
   $$C_{\text{clamped}} = \operatorname{clamp}\left(C_{\text{raw}},\ 0.0,\ 1.0\right) = \min\left(1.0,\ \max\left(0.0,\ C_{\text{raw}}\right)\right)$$
   $$C_{\text{final}} = \begin{cases} \min\left(C_{\text{clamped}},\ 0.45\right) & \text{jika } \text{EIS} < 2 \lor \text{stage\_failed} = \text{true} \\ C_{\text{clamped}} & \text{lainnya} \end{cases}$$

### 3.2 Penjaga Invarian Keras & Validator Arbiter

```ts
// Invarian keras pasca Tahap 4 — tidak boleh dilanggar dalam kondisi apa pun
if (eis < 2 || stageFailed) {
  assert(status !== "Substantiated");
  assert(confidence <= 0.45);
}
```

Pada **Tahap 5 (Arbiter Terkendali)**, LLM hanya menyusun narasi penjelasan dari bukti yang lolos grounding. Validator kode murni memeriksa JSON keluaran Arbiter: setiap keluaran yang mengubah `status` atau angka `confidence` (toleransi `0.00`) ditolak, di-retry (maks 2 kali), dan dihitung pada metrik **`Arbiter Violations Blocked`**. Jika retry tetap melanggar, sistem merender narasi templat deterministik dari output Tahap 4.

### 3.3 Contoh Perhitungan Konkret (Kasus Uji Unit Scorer v1.0)

| Skenario Uji | Input Kunci | $W_{\text{sup}} / W_{\text{con}}$ | $C_{\text{raw}}$ | Cap Aktif? | Status Final | `confidence` |
|---|---|---|---|---|---|---|
| **1. Substantiated Kuat** | 2 primer (2026) + 1 sekunder (2025); $\text{EIS}=3$, $\text{PSR}=0.667$, $\text{VGR}=1.00$, $\bar{R}=0.957$ | `2.436 / 0.000` | `0.810` | Tidak | `Substantiated` | **`0.81`** |
| **2. Echo-Chamber 6→1** | 6 blog (2025) kolaps ke 1 siaran pers; $\text{EIS}=1$, $\text{PSR}=0.00$, $\text{VGR}=1.00$, $\bar{R}=0.871$ | `0.436 / 0.000` | `0.465` | **Ya** ($\text{EIS}<2$) | `Unsupported` | **`0.45`** |
| **3. Contradicted Primer** | 2 primer kontra (2026, 2025) vs 1 blog pro (2024); $\text{EIS}=3$, $\text{PSR}=0.667$, $\text{VGR}=0.90$, $\bar{R}_{\text{con}}=0.936$ | `0.379 / 1.871` | `0.673` | Tidak | `Contradicted` | **`0.67`** |
| **4. Degradasi (Skeptic 429)** | Sama seperti Skenario 1, tetapi `stage_failed = true` (`COMPLETED_DEGRADED`) | `2.436 / 0.000` | `0.810` | **Ya** (tahap gagal) | `Unsupported` *(dilarang Substantiated)* | **`0.45`** |
| **5. Paywall Total** | 3 URL semua 403/paywall (`SOURCE_UNFETCHABLE`); $\text{EIS}=0$, $\text{VGR}=0$ | `0.000 / 0.000` | `0.000` | **Ya** ($\text{EIS}<2$) | `Unverifiable` *(+ Evidence Request)* | **`0.00`** |

---

## 4. Spesifikasi Algoritma *Echo-Chamber Collapse* (Tahap 2b)

Tujuan: mendeteksi *citation laundering* sehingga $N$ artikel yang mengulang satu sumber akar dihitung sebagai **1 sumber independen**, bukan $N$.

### 4.1 Pipeline Klasterisasi Deterministik

1. **Pra-pemrosesan Span Kutipan:**
   - Untuk setiap sumber ter-fetch $u$ yang memiliki $\ge 1$ kutipan lulus *Verbatim Span Grounding*, gabungkan teks span kutipannya untuk asersi tersebut lalu normalisasi: Unicode NFKC → lowercase → hapus tanda baca non-alfanumerik (pertahankan digit dan simbol `%`) → kolaps spasi beruntun → tokenisasi kata $T(u) = (t_1, t_2, \dots, t_m)$.

2. **8-gram Shingling atas Span Kutipan:**
   - Bentuk himpunan 8-gram kata (*word 8-shingles*):
     $$S_8(u) = \left\{\, (t_i, t_{i+1}, \dots, t_{i+7}) \mid 1 \le i \le m - 7 \,\right\}$$
   - **Penanganan kutipan pendek ($m < 8$ kata):** gunakan shingle kata panjang $\max(3, m)$; jika $m < 3$ kata, mundur ke 3-gram karakter atas string ternormalisasi agar tidak menghasilkan himpunan kosong.

3. **Kemiripan Jaccard & Ambang $\tau$:**
   $$J(u, v) = \frac{|S_8(u) \cap S_8(v)|}{|S_8(u) \cup S_8(v)|}$$
   - **Nilai awal beku:** $\tau = 0.50$.
   - $\tau$ hanya boleh dikalibrasi pada paruh kalibrasi (`n = 15`), tidak pernah pada holdout (lihat Bagian 6 dan `03-gates.md`).

4. **Ekstraksi & Kanonisasi *Outbound Root URL*:**
   - Ekstrak semua hyperlink keluar (*outbound URLs*) dari markdown Keenable pada sumber $u$ — prioritas dalam jendela $\pm 500$ karakter di sekitar span kutipan ter-grounding serta bagian referensi dokumen.
   - Kanonisasi tiap URL: paksa skema `https`, hapus prefiks `www.`, hapus parameter pelacakan (`utm_*`, `fbclid`, `gclid`, `ref`), hapus `#fragment`, hapus *trailing slash*.
   - Definisikan `outbound_roots(u)` sebagai himpunan URL kanonik yang ditaut keluar oleh $u$ (mengabaikan tautan internal pada domain $u$ sendiri).

5. **Aturan Pembentukan Edge & Union-Find Clustering:**
   - Inisialisasi struktur *Disjoint Set Union* (Union-Find dengan *path compression* dan *union by rank*) atas semua sumber ter-fetch yang memiliki $\ge 1$ kutipan ter-grounding.
   - Untuk setiap pasangan sumber $(u, v)$ dengan $u \neq v$, jalankan `union(u, v)` apabila **SALAH SATU** kondisi berikut terpenuhi:
     1. **Kemiripan kutipan tinggi:** $J(u, v) \ge \tau$, **ATAU**
     2. **Same Outbound Root URL / Rujukan Langsung:** $\text{outbound\_roots}(u) \cap \text{outbound\_roots}(v) \neq \emptyset$, **ATAU** $\text{canonical\_url}(v) \in \text{outbound\_roots}(u)$, **ATAU** $\text{canonical\_url}(u) \in \text{outbound\_roots}(v)$.
   - Setiap komponen terhubung (*connected component*) membentuk 1 klaster independen $C_k$.

6. **Penentuan Akar Klaster (*Cluster Root*) & Perhitungan EIS:**
   - Untuk setiap klaster $C_k$, akar klaster $\text{root}(C_k)$ dipilih berdasarkan **`published_at` paling awal** (timestamp UTC terkecil).
   - **Urutan *tie-breaker* deterministik** (jika `published_at` identik atau `null`):
     1. Sumber dengan `published_at != null` menang atas `null`.
     2. Sumber dengan *in-degree* rujukan internal klaster tertinggi (paling banyak ditaut anggota klaster lain) menang.
     3. Sumber bertipe Primer ($w_{\text{src}} = 1.0$) menang atas Sekunder ($w_{\text{src}} = 0.5$).
     4. Urutan leksikografis `canonical_url` terkecil (menjamin 100% determinisme).
   - **Nilai EIS:**
     $$\text{EIS} = \left|\left\{\, C_k \mid \exists\text{ kutipan } q \in C_k \text{ dengan status } \in \{\text{GROUNDED\_EXACT}, \text{GROUNDED\_TRIGRAM}\} \,\right\}\right|$$
   - Pada DAG output, semua anggota non-akar $u \in C_k \setminus \{\text{root}(C_k)\}$ diberi edge `ECHOES_ROOT` ke $\text{root}(C_k)$, dan UI menampilkan `"Raw Sources: N → Effective Independent Sources: EIS"`.

> **Catatan uji Hari 1:** Uji asap Keenable jam pertama wajib memastikan apakah output markdown Keenable memuat tautan `[teks](url)`. Bila halaman tertentu tidak memuat tautan keluar, klasterisasi tetap bekerja deterministik lewat jalur 8-gram Jaccard.

---

## 5. Spesifikasi *Verbatim Span Grounding* (Tahap 2b)

Dijalankan deterministik atas setiap kutipan $q$ yang diklaim Researcher (Tahap 2) maupun Skeptic (Tahap 3) terhadap teks markdown penuh halaman sumber $D$ hasil fetch Keenable, **sebelum** masuk ke Scorer dan Arbiter.

### 5.1 Normalisasi Teks (Diterapkan ke $q$ dan $D$)

1. Normalisasi Unicode NFKC dan konversi ke huruf kecil (*lowercase*).
2. Penyeragaman tanda baca tipografis: `“` `”` → `"`, `‘` `’` → `'`, `–` `—` → `-`, hapus *soft hyphen*.
3. Pembersihan sintaks markdown dekoratif: `[teks](url)` → `teks`, hapus pembungkus `**`, `*`, `__`, `` ` ``, heading `#`.
4. Kolaps seluruh whitespace (spasi, tab, newline) menjadi satu spasi tunggal dan trim ujung.

Hasil: $q_{\text{norm}}$ dan $D_{\text{norm}}$.

### 5.2 Pipeline Pencocokan Dua Tahap & Pemblokiran

| Tahap | Mekanisme | Syarat Lulus | Status Keluaran |
|---|---|---|---|
| **Tahap 1 (Primer)** | **Normalized Substring Match** | `D_norm.includes(q_norm)` bernilai `true` (dengan panjang minimum $|q_{\text{norm}}| \ge 15$ karakter agar tidak mencocokkan frasa trivial 1 kata). | `GROUNDED_EXACT` — simpan `char_start`, `char_end`, dan `source_sha256` atas raw markdown. |
| **Tahap 2 (Fallback)** | **Trigram Similarity Fallback** (hanya bila Tahap 1 gagal) | Cari jendela teks kandidat $w \subset D_{\text{norm}}$ (panjang $|q_{\text{norm}}| \pm 15\%$, diindeks via *character 3-grams* $G_3$) yang memaksimalkan Jaccard trigram: $$\text{Sim}_3(q_{\text{norm}}, w) = \frac{|G_3(q_{\text{norm}}) \cap G_3(w)|}{|G_3(q_{\text{norm}}) \cup G_3(w)|} \ge \mathbf{0.80}$$ **DAN** seluruh token numerik/persentase inti di $q_{\text{norm}}$ (regex `\d+([.,]\d+)?%?`) muncul utuh di $w$ (mencegah pelintiran angka seperti `85%` vs `58%`). | `GROUNDED_TRIGRAM` — simpan `matched_span`, skor $\text{Sim}_3$, offset, dan `source_sha256`. |
| **Gagal (Blokir Keras)** | Tahap 1 gagal **DAN** Tahap 2 gagal (skor $< 0.80$ atau angka inti tidak cocok atau sumber `SOURCE_UNFETCHABLE`). | — | **`BLOCKED_HALLUCINATED`** — kutipan **diblokir sebelum Arbiter**, tidak masuk bukti sah Scorer, tetap dihitung di penyebut $\text{VGR}$ ($Q_{\text{claimed}}$), dan menaikkan penghitung **`Hallucinated Citations Blocked`**. |

---

## 6. Rencana Kalibrasi & Pelaporan Holdout

### 6.1 Batas Ketat Parameter yang Boleh Dikalibrasi (Maksimal 3 Parameter)

Seluruh bobot lain pada v1.0 (bobot confidence `0.45 / 0.25 / 0.30`, bobot sumber `1.0 / 0.5 / 0.0`, half-life `5.0` tahun, penalti kontradiksi `0.80`, dan Degradation Cap `0.45`) **dibekukan permanen** untuk mencegah *overfitting* pada ukuran sampel $n = 15$. Hanya **maksimal 3 parameter ambang** berikut yang boleh disetel pada **`calibration_split` (`n = 15`)**:

| # | Parameter | Peran | Nilai Awal Beku (v1.0) | Grid Kandidat Kalibrasi | Catatan Kunci |
|---|---|---|---|---|---|
| 1 | **$\tau$** | Ambang Jaccard 8-gram *Echo-Chamber Collapse* | **`0.50`** | `{0.35, 0.40, 0.45, 0.50, 0.55, 0.60}` | Dibekukan permanen di `0.50` bila Langkah 2 Gerbang A membuka 2 kasus laundering holdout (`03-gates.md`). |
| 2 | **$\theta_{\text{VGR}}$** | Ambang minimum VGR untuk `Substantiated` | **`0.80`** | `{0.70, 0.75, 0.80, 0.85, 0.90}` | Menjaga batas ketat integritas kutipan sebelum klaim boleh disahkan. |
| 3 | **$\rho_{\text{con}}$** | Rasio maksimum $W_{\text{con}} / W_{\text{sup}}$ untuk `Substantiated` | **`0.30`** | `{0.20, 0.25, 0.30, 0.35, 0.40}` | Mengatur toleransi terhadap bukti kontra sebelum status turun ke `Unsupported`. |

### 6.2 Prosedur Grid Search Deterministik (0 Panggilan LLM Tambahan)

1. Putar ulang Tahap 2b + Tahap 4 secara deterministik atas snapshot retrieval Postgres dari **`calibration_split` (`n = 15`)** untuk kombinasi grid di atas (maks $6 \times 5 \times 5 = 150$ evaluasi kode murni, selesai $< 1$ detik).
2. Pilih konfigurasi optimal dengan urutan objektif leksikografis:
   - **Objektif 1 (Utama):** Minimalkan **False-Supported Rate** di paruh kalibrasi.
   - **Objektif 2:** Di antara kandidat dengan FSR minimal, minimalkan **Brier Score ($\text{BS}_{\text{sup}}$)** dan maksimalkan **Echo-Chamber Cases Caught** + **Verdict Accuracy**.
   - **Objektif 3 (Regularisasi *tie-breaker*):** Jika seri, pilih konfigurasi dengan jarak L1 terkecil ke prior v1.0 `(0.50, 0.80, 0.30)`.
3. Bekukan konfigurasi terpilih sebagai **Scorer v1.0-cal** dan catat ke Decision Log (`03-gates.md`) **sebelum** menyentuh `holdout_split`.

### 6.3 Definisi Brier Score & Format *Reliability Table* pada Holdout (`n = 15`)

Untuk mengevaluasi kalibrasi probabilitas secara ketat (*strictly proper scoring rule*) pada seluruh 15 klaim holdout tanpa anomali pada kelas `Unverifiable`, pemetaan probabilitas dukungan $\hat{p}_i^{\text{sup}} \in [0, 1]$ ditetapkan secara deterministik dari `(status, confidence)`:

| Status Vonis $\hat{y}_i$ | Probabilitas Terkalibrasi $\hat{p}_i^{\text{sup}} = \hat{P}(y_i = \text{Substantiated})$ | Alasan Epistemik |
|---|---|---|
| `Substantiated` | $c_i$ | Confidence scorer langsung menyatakan keyakinan substansiasi. |
| `Unsupported` | $0.50 \cdot c_i$ | Bukti parsial/sekunder tidak memadai; plafon maksimal $\le 0.225$ saat cap `0.45` aktif. |
| `Unverifiable` | $c_i$ (bernilai `0.00` saat $\text{EIS}=0$) | Nol bukti publik ter-grounding = nol probabilitas klaim tersubstansiasi. |
| `Contradicted` | $1.00 - c_i$ | Makin tinggi keyakinan bantahan primer, makin mendekati 0 peluang klaim benar tersubstansiasi. |

$$\text{BS}_{\text{sup}} = \frac{1}{15}\sum_{i \in \text{holdout}} \left(\hat{p}_i^{\text{sup}} - \mathbb{I}[y_i = \text{Substantiated}]\right)^2$$

Dilaporkan pula $\text{BS}_{\text{verdict}} = \frac{1}{|E|}\sum_{i \in E} (c_i - \mathbb{I}[\hat{y}_i = y_i])^2$ pada sub-himpunan holdout berbukti ($\text{EIS} \ge 1$).

**Format wajib *Reliability Table* pada `holdout_split` (`n = 15`) di tab `/benchmarks` dan write-up:**

| Bin Probabilitas / Confidence | Jumlah Klaim ($n_b$) | Rata-Rata Prediksi ($\bar{p}_b$) | Frekuensi Aktual Substantiated ($\bar{o}_b$) | Selisih Kalibrasi ($|\bar{p}_b - \bar{o}_b|$) |
|---|---|---|---|---|
| `[0.00, 0.25)` *(bantahan kuat / tanpa bukti)* | *diisi run holdout* | *diisi* | *diisi* | *diisi* |
| `[0.25, 0.45]` *(zona Degradation Cap)* | *diisi run holdout* | *diisi* | *diisi* | *diisi* |
| `(0.45, 0.75]` *(bukti moderat)* | *diisi run holdout* | *diisi* | *diisi* | *diisi* |
| `(0.75, 1.00]` *(substansiasi kuat)* | *diisi run holdout* | *diisi* | *diisi* | *diisi* |
| **Ringkasan Holdout (`n = 15`)** | **15** | **ECE:** $\sum_b \frac{n_b}{15}|\bar{p}_b - \bar{o}_b|$ | **Brier ($\text{BS}_{\text{sup}}$):** *diisi* | **Brier ($\text{BS}_{\text{verdict}}$):** *diisi* |

> **Kunci integritas:** Setelah tabel holdout di atas terisi pada Hari 5, **tidak ada satu pun parameter ($\tau$, $\theta_{\text{VGR}}$, $\rho_{\text{con}}$) atau bobot scorer yang boleh diubah.**
