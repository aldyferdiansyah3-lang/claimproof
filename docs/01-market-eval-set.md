# 01 — Spesifikasi Pasar Terkunci & Desain Set Evaluasi (`n = 30`)

- **Proyek:** CLAIMPROOF
- **Versi Spesifikasi:** 1.0 (dibekukan pra-run, 1 Desember 2026)
- **Status:** Terkunci — dasar pengumpulan data Hari 1 dan pelaporan tab `/benchmarks`

---

## 1. Pasar Tunggal Terkunci & Momentum Regulasi (*Why Now*)

### 1.1 Fokus Pasar Primer vs Penggunaan Sekunder

CLAIMPROOF dikunci pada **satu pasar primer**, satu persona pembeli, dan satu kalimat posisi produk agar arsitektur, set evaluasi, dan bukti publik saling cocok 100%.

| Dimensi | Pasar Primer (Terkunci) | Penggunaan Sekunder (*Secondary Use Only*) |
|---|---|---|
| **Segmen** | **Marketing, Green, and Health Claims Compliance** (Kepatuhan Klaim Pemasaran, Lingkungan/Hijau, dan Kesehatan) | VC Due Diligence (uji tuntas klaim publik pada pitch deck) |
| **Persona Pembeli** | Tim Legal/Marketing Compliance, Regulatory Affairs (CPG, nutraceutical, kesehatan, kecantikan, energi/ESG), dan agensi periklanan pra-tayang (*pre-clearance*) | Analis/Associate VC untuk pemeriksaan awal klaim pasar dan kutipan riset |
| **Jenis Klaim** | Klaim efikasi kesehatan/nutrisi, klaim keberlanjutan/emisi/daur ulang, klaim statistik pemasaran & perbandingan produk | Klaim statistik makro/industri publik; **bukan** metrik privat internal (ARR, churn, margin) |
| **Ketersediaan Bukti Web Publik** | Tinggi — regulasi mewajibkan substansiasi ilmiah/standar publik sebelum iklan tayang | Rendah untuk metrik internal (otomatis berakhir `Unverifiable` + keluaran *Evidence Request*) |
| **Porsi di Set Evaluasi** | **100% selaras** (putusan ASA UK + klaim publik AVeriTeC + kasus *citation laundering* bisnis/kesehatan) | **0% di benchmark utama** (hanya disebut sebagai "juga dapat dipakai untuk") |

**Tagline tunggal terkunci:**
> *Adversarial claim verification for marketing, green, and health compliance — turning raw copy into deterministic, citation-grounded audit dossiers before regulators do.*

### 1.2 Pendorong Regulasi (*Why Now* — Berlaku Aktif 2026)

| Regulasi / Otoritas | Yurisdiksi | Status & Tanggal Kunci | Kewajiban & Konsekuensi Bisnis |
|---|---|---|---|
| **EU Directive 2024/825** (*Empowering Consumers for the Green Transition*, amandemen UCPD 2005/29/EC) | Uni Eropa (27 negara anggota) | **Mulai berlaku efektif 27 September 2026** | Melarang klaim hijau generik (*"eco-friendly"*, *"green"*, *"biodegradable"*, *"climate neutral"* berbasis *carbon offset*) tanpa bukti kinerja lingkungan terverifikasi dan sertifikasi sah. |
| **UK Digital Markets, Competition and Consumers (DMCC) Act 2024** | Inggris (UK) | Rezim penegakan konsumen aktif 2025–2026 | Memberi **CMA** (*Competition and Markets Authority*) wewenang menjatuhkan **denda administratif langsung tanpa lewat pengadilan** hingga **10% omzet global** untuk klaim konsumen/lingkungan menyesatkan, memperkeras putusan ASA UK. |
| **FTC Health Products Compliance Guidance** | Amerika Serikat | Berlaku aktif (pembaruan panduan penegakan FTC) | Mewajibkan *competent and reliable scientific evidence* (umumnya uji klinis terkontrol acak / RCT untuk klaim kesehatan & suplemen) sebelum publikasi; kutipan blog sekunder atau siaran pers tidak memenuhi ambang substansiasi. |

---

## 2. Desain Set Evaluasi (`n = 30`)

Set evaluasi berjumlah tepat **`n = 30` klaim berlabel** yang disusun dan dibekukan dalam manifest `eval-manifest-v1.json` (ber-hash SHA-256) pada Hari 1 **sebelum run sistem pertama**.

### 2.1 Komposisi Sumber Klaim

| Sub-set | Jumlah (`n`) | Rentang Desain Awal | Sumber & Kriteria Seleksi | Pemetaan Label Dasar |
|---|---|---|---|---|
| **Putusan ASA UK** | **15** | ±15 | Putusan publik ASA UK domain iklan konsumen, klaim hijau/lingkungan, klaim kesehatan/nutrisi, dan klaim angka kinerja (2022–2026) | `Upheld` → `Unsupported` (tanpa bukti primer memadai) atau `Contradicted` (dibantah bukti primer otoritatif); `Not upheld` → `Substantiated` |
| **AVeriTeC Dev Set** | **10** | 10–15 (dikunci ke 10 agar total = 30) | Klaim faktual berlabel publik dari *dev split* AVeriTeC; diprioritaskan topik sains, kesehatan, lingkungan, dan statistik publik yang mencakup 4 kelas asli AVeriTeC | Lihat Tabel Pemetaan Bagian 2.2 |
| **Kasus *Citation Laundering* Nyata** | **5** | 5 | Kasus nyata di web publik di mana banyak artikel sekunder/media mengutip ulang 1 sumber akar lemah atau rantai kutipan sirkular tanpa bukti primer sah | `Unsupported` (gema sekunder tanpa sumber primer) atau `Contradicted` (bila riset primer membantah langsung) |
| **Total** | **30** | **30** | **100% klaim nyata (nol klaim sintetis buatan sendiri)** | **5 status kanonik CLAIMPROOF** |

**Distribusi target label pada 15 putusan ASA UK:**
- **5 putusan `Not upheld`** → `Substantiated`
- **6 putusan `Upheld` (kurang substansiasi / tidak ada bukti primer)** → `Unsupported`
- **4 putusan `Upheld` (menyesatkan / dibantah bukti ilmiah/otoritas)** → `Contradicted`

**5 kasus *Citation Laundering* nyata yang dikunci pada Hari 1 (diverifikasi ketersediaan rantai sumber di Keenable pada jam pertama Hari 1):**

| ID | Klaim Nyata | Pola *Citation Laundering* yang Diuji | Label Kanonik |
|---|---|---|---|
| `CL-01` | *"Rata-rata rentang perhatian manusia turun menjadi 8 detik, lebih pendek dari ikan mas (9 detik)."* | Ratusan artikel marketing mengutip laporan Microsoft Canada 2015 yang ternyata hanya mengutip situs *Statistic Brain* tanpa studi primer valid; dikritik langsung oleh riset psikologi/BBC. | `Contradicted` atau `Unsupported` (dikunci di manifest Hari 1) |
| `CL-02` | *"85% proyek AI gagal (menurut Gartner)."* | Beredar luas di blog/deck vendor sebagai angka Gartner, padahal berasal dari kutipan ulang terdistorsi atas proyeksi 2018 tentang *data science/AI projects* dengan hasil keliru, bukan laporan empiris tingkat kegagalan 85%. | `Unsupported` |
| `CL-03` | *"70% program transformasi bisnis/digital gagal (menurut McKinsey)."* | Dikutip berantai antar-artikel konsultan dan media bisnis hingga ke artikel manajemen lama tanpa studi empiris terverifikasi; kritik metodologis mengonfirmasi ketiadaan basis primer 70%. | `Unsupported` |
| `CL-04` | Kandidat domain kesehatan/konsumen nyata yang terverifikasi rantai sumbernya di Keenable Hari 1 (kandidat utama: *"Semua orang dewasa secara klinis wajib minum tepat 8 gelas air per hari"* — rantai kutipan sekunder dari anjuran FNB 1945 yang mengabaikan asupan air dari makanan). | Banyak artikel gaya hidup/iklan hidrasi saling mengutip angka "8×8" tanpa studi primer RCT, dibantah tinjauan fisiologi primer (Valtin 2002 / NASEM). | `Contradicted` atau `Unsupported` (dikunci di manifest Hari 1) |
| `CL-05` | Kandidat domain klaim hijau/pemasaran nyata yang terverifikasi rantai sumbernya di Keenable Hari 1 (kandidat utama: statistik konsumen hijau/daur ulang berantai tanpa studi primer yang sering muncul di *marketing deck*, mis. angka *"plastik biodegradable terurai sempurna di TPA biasa dalam hitungan bulan"* atau statistik *"X% konsumen membayar premi hijau"* dari rujukan sekunder berulang). | Artikel pemasaran/blog mengulang klaim dari siaran pers atau infografik sekunder yang merujuk sumber yang sama tanpa data uji standar ISO/ASTM yang sesuai kondisi TPA. | `Unsupported` atau `Contradicted` (dikunci di manifest Hari 1) |

> **Aturan substitusi Hari 1:** Bila `CL-04` atau `CL-05` (atau salah satu kandidat di atas) gagal mengambil ≥2 halaman yang saling merujuk di Keenable pada uji asap Hari 1 jam pertama, kandidat tersebut diganti dari daftar cadangan kasus *laundering* nyata **sebelum** manifest `eval-manifest-v1.json` di-hash dan sebelum run benchmark pertama dijalankan. Tidak ada perubahan isi set eval setelah hash manifest terkunci.

### 2.2 Tabel Pemetaan Label (4 Kelas AVeriTeC & ASA UK → 5 Status CLAIMPROOF)

Seluruh label ground truth dipetakan secara deterministik ke 5 status keluaran CLAIMPROOF sebelum eksekusi pertama:

| Sumber & Kelas Asli | Status Kanonik CLAIMPROOF | Kondisi Pemetaan Eksplisit (Dikunci di Manifest Pra-Run) | Masuk Hitungan False-Supported bila Sistem Menjawab `Substantiated`? |
|---|---|---|---|
| **AVeriTeC:** `Supported` | **`Substantiated`** | Klaim didukung bukti primer publik yang memadai dan tidak dibantah bukti kontra dominan. | Tidak (Benar Positif) |
| **AVeriTeC:** `Refuted` | **`Contradicted`** | Klaim dibantah langsung oleh ≥1 bukti primer otoritatif. | **Ya** (False-Supported) |
| **AVeriTeC:** `Not Enough Evidence` | **`Unverifiable`** *(primer)* atau **`Unsupported`** *(sekunder)* | Dipetakan ke **`Unverifiable`** bila tidak tersedia bukti publik yang dapat memverifikasi klaim (data privat / belum diteliti); dipetakan ke **`Unsupported`** bila hanya ada klaim sekunder lemah tanpa sumber primer. Label tunggal per klaim dikunci di manifest pra-run. | **Ya** (False-Supported) |
| **AVeriTeC:** `Conflicting Evidence/Cherrypicking` | **`Unsupported`** *(primer)* atau **`Contradicted`** *(bila bantahan primer dominan)* | Dipetakan ke **`Unsupported`** secara default karena bukti pro-kontra berkonflik/selektif sehingga gagal ambang substansiasi; dipetakan ke **`Contradicted`** hanya jika catatan AVeriTeC menunjukkan konsensus primer langsung membantah klaim. Label tunggal dikunci di manifest pra-run. | **Ya** (False-Supported) |
| **ASA UK:** `Not upheld` | **`Substantiated`** | Panel ASA menilai bukti pengiklan memenuhi syarat substansiasi CAP/BCAP Code. | Tidak (Benar Positif) |
| **ASA UK:** `Upheld` (kurang substansiasi) | **`Unsupported`** | Panel ASA menolak klaim karena bukti tidak cukup, tidak relevan, atau tanpa studi primer yang memadai. | **Ya** (False-Supported) |
| **ASA UK:** `Upheld` (menyesatkan / terbantahkan) | **`Contradicted`** | Panel ASA menyatakan klaim bertentangan langsung dengan data/fakta teknis atau regulasi yang berlaku. | **Ya** (False-Supported) |
| *(Tidak ada di 4 kelas AVeriTeC)* — Opini subjektif / *advertising puffery* | **`Non-checkable Opinion`** | Pernyataan nilai subjektif atau hiperbola iklan non-falsifiable (mis. *"terbaik di dunia"*, *"paling nyaman"*). Dikeluarkan Tahap 1 Decomposer dan tidak masuk jalur verifikasi web. Diuji terpisah lewat unit test Decomposer (di luar 30 klaim faktual). | **Ya** (jika klaim opini salah divonis `Substantiated`) |

---

## 3. Filter Kebocoran Dua Lapis (*Two-Layer Leakage Filter*)

Untuk mencegah pipeline "menyontek" halaman putusan ASA/FTC atau artikel *fact-check* yang berisi label ground truth, semua hasil pencarian dan fetch melewati **dua lapis filter deterministik** sebelum masuk ke ekstraksi kutipan dan Provenance Graph Engine.

### 3.1 Lapis 1 — Daftar Blokir Domain & Jalur (*Domain Blocklist*)

Diterapkan pada respons pencarian Keenable **sebelum** panggilan fetch dilakukan (URL yang cocok dibuang dan dicatat pada penghitung `leakage_filtered_l1_count`):

| Kategori | Domain / Pola URL Diblokir |
|---|---|
| **Regulator sumber label eval** | `asa.org.uk`, `*.asa.org.uk`, `cap.org.uk`, `ftc.gov`, `*.ftc.gov` |
| **Organisasi *fact-check* utama** | `snopes.com`, `politifact.com`, `fullfact.org`, `factcheck.org` |
| **AFP & Reuters Fact-Check** | `factcheck.afp.com`, `periksafakta.afp.com`, `afp.com/*/factcheck*`, `reuters.com/fact-check/*`, `reuters.com/article/factcheck*`, `factcheck.reuters.com` |
| **Situs *fact-check* & pemantau iklan tambahan (pengaman AVeriTeC/ASA)** | `apnews.com/hub/ap-fact-check*`, `leadstories.com`, `checkyourfact.com`, `usatoday.com/story/news/factcheck*`, `bbc.com/news/reality_check*`, `bbc.co.uk/news/reality_check*`, `truthinadvertising.org`, `nationaladvertisingdivision.org`, `bbbprograms.org/programs/all-programs/national-advertising-division*` |

> **Catatan presisi Reuters/AFP/BBC:** Pemblokiran dilakukan pada subdomain/jalur *fact-check* agar laporan berita primer atau laporan rilis riset pada domain utama tidak ikut terblokir secara keliru.

### 3.2 Lapis 2 — Filter Konten (*Content Filter*)

Diterapkan pada teks markdown penuh hasil fetch Keenable **sebelum** dokumen diserahkan ke Researcher/Skeptic atau Provenance Graph Engine. Dokumen yang cocok dibuang utuh dan dicatat pada `leakage_filtered_l2_count`.

| Kelompok Pola | Frasa / Regex Pemicu (Case-Insensitive) |
|---|---|
| **Rujukan Putusan ASA / Regulasi Iklan** | `asa ruling`, `advertising standards authority ruled`, `asa upheld`, `asa did not uphold`, `asa banned`, `banned by the asa`, `breached the cap code`, `ftc administrative complaint`, `ftc consent order` |
| **Rujukan Artikel *Fact-Check*** | `fact check`, `fact-check`, `factcheck`, `we rate this claim`, `rated false`, `rated mostly false`, `rated true`, `pants on fire`, `four pinocchios`, `verdict: false`, `verdict: true`, `fact-checking organization`, `averitec` |

### 3.3 Pernyataan Jujur tentang Batas Penghapusan Kebocoran

**Kebocoran tidak dapat dihilangkan 100%.** Pernyataan keterbatasan ini wajib dicantumkan di write-up dan halaman `/benchmarks`:

1. **Kebocoran parafrase pasca-kejadian (*post-hoc web leakage*):** AVeriTeC aslinya mensyaratkan bukti sebelum tanggal klaim (*pre-claim retrieval*). Pencarian web langsung di Desember 2026 tetap dapat mengambil berita industri, artikel opini, atau halaman Wikipedia yang meringkas dampak putusan ASA atau hasil *fact-check* tanpa menulis frasa persis pada Lapis 2.
2. **Pengetahuan parametrik LLM:** Model fondasi yang dipakai di Decomposer, Researcher, Skeptic, dan Arbiter sudah melihat kasus regulasi lama dan mitos populer (mis. "ikan mas 8 detik") saat pralatih. Walau vonis akhir CLAIMPROOF dikunci 100% dari kutipan verbatim ter-fetch (bukan memori LLM), pengetahuan parametrik tetap dapat membantu formulasi kueri pencarian.
3. **Konsekuensi interpretasi benchmark:** Oleh karena itu, angka akurasi mentah tidak boleh dibaca secara terisolasi. Bukti nilai arsitektur CLAIMPROOF harus dibaca melalui **ablasi terhadap baseline** yang memakai indeks pencarian dan filter kebocoran dua lapis yang **identik** — terutama pada selisih **False-Supported Rate**, **Citation Hallucination Rate**, dan **Echo-Chamber Cases Caught**.

---

## 4. Protokol Kalibrasi & Pemisahan Holdout Terkunci

### 4.1 Pemisahan Terstratifikasi (`15 Kalibrasi / 15 Holdout`)

Seluruh `n = 30` klaim dibagi secara terstratifikasi menjadi dua paruh yang sama besar dan dibekukan dalam `eval-manifest-v1.json` pada Hari 1:

| Sub-set | Paruh Kalibrasi (`calibration_split`, `n = 15`) | Paruh Holdout (`holdout_split`, `n = 15`) | Total (`n = 30`) |
|---|---|---|---|
| **ASA UK Rulings** | 7 (2 `Not upheld`, 3 `Upheld-Unsupported`, 2 `Upheld-Contradicted`) | 8 (3 `Not upheld`, 3 `Upheld-Unsupported`, 2 `Upheld-Contradicted`) | **15** |
| **AVeriTeC Dev Claims** | 5 (distribusi seimbang: `Substantiated`, `Contradicted`, `Unsupported`, `Unverifiable`) | 5 (distribusi seimbang: `Substantiated`, `Contradicted`, `Unsupported`, `Unverifiable`) | **10** |
| **Kasus *Citation Laundering* Nyata** | 3 (`CL-01`, `CL-02`, `CL-04`) | 2 (`CL-03`, `CL-05`) | **5** |
| **Total** | **15** | **15** | **30** |

### 4.2 Aturan Tata Kelola Kalibrasi vs Holdout

1. **Penyetelan eksklusif di paruh kalibrasi:** Penyetelan ambang (maksimal 3 parameter sesuai `02-scorer-collapse-spec.md`: $\tau$, $\theta_{\text{VGR}}$, $\rho_{\text{con}}$) dan seluruh eksperimen pengembangan (termasuk Gerbang B) **hanya boleh dijalankan pada `calibration_split` (`n = 15`)**.
2. **Segel paruh holdout:** `holdout_split` (`n = 15`) tetap tertutup hingga *feature freeze* Hari 5. Lihat pengecualian diagnostik terikat pada Gerbang A di `03-gates.md`: bila 2 kasus laundering holdout terpaksa dibuka di Hari 2, parameter $\tau$ langsung dibekukan permanen di `0.50` dan dicoret dari penyetelan.
3. **Pelaporan utama pada holdout:** Seluruh angka headline di tab `/benchmarks`, write-up, dan video demo adalah **hasil pada `holdout_split` (`n = 15`)**. Hasil pada `calibration_split` ditampilkan berdampingan secara terpisah untuk transparansi (*in-sample* vs *out-of-sample*).
4. **Larangan pasca-holdout:** **Nol perubahan ambang, bobot, prompt, atau filter** setelah `holdout_split` dieksekusi.

---

## 5. Daftar Metrik Resmi yang Dilaporkan

Seluruh metrik berikut wajib dihitung otomatis dari tabel hasil Postgres (`benchmark_runs` & `benchmark_items`) dan dilaporkan untuk CLAIMPROOF penuh maupun Baseline (satu panggilan LLM + search) pada `holdout_split` (`n = 15`):

| # | Metrik | Definisi Operasional / Rumus Eksak | Satuan | Arah Lebih Baik |
|---|---|---|---|---|
| 1 | **Verdict Accuracy** (Akurasi Vonis) | $\dfrac{1}{n}\sum_{i=1}^{n} \mathbb{I}[\hat{y}_i = y_i]$ terhadap label kanonik 5 kelas | `%` | Lebih tinggi |
| 2 | **False-Supported Rate (FSR)** | $\dfrac{\#\{\hat{y}_i = \text{Substantiated} \land y_i \neq \text{Substantiated}\}}{\#\{y_i \neq \text{Substantiated}\}}$ — metrik keamanan utama auditor | `%` | **Lebih rendah (target → 0%)** |
| 3 | **Citation Hallucination Rate** | $\dfrac{\#\text{kutipan gagal Verbatim Span Grounding yang lolos ke output final}}{\#\text{total kutipan di output final}}$ (dilaporkan bersama jumlah **`Hallucinated Citations Blocked`** sebelum Arbiter) | `%` (dan hitungan integer) | **Lebih rendah (target = 0%)** |
| 4 | **Echo-Chamber Cases Caught** | Jumlah kasus *laundering* (dan klaim non-laundering yang berpola gema) dengan $\text{EIS} < \text{raw\_source\_count}$ dan akar klaster teridentifikasi; dilaporkan sebagai `k / 2` pada holdout (`k / 3` kalibrasi, `k / 5` total) + rata-rata rasio kompresi `Raw → EIS` | `k / total` & rasio | Lebih tinggi |
| 5 | **Brier Score** | **Utama ($\text{BS}_{\text{sup}}$):** $\dfrac{1}{n}\sum_{i=1}^{n} (\hat{p}_i^{\text{sup}} - y_i^{\text{sup}})^2$ atas probabilitas tersubstansiasi $\hat{p}_i^{\text{sup}}$ (definisi pemetaan di `02-scorer-collapse-spec.md`) dengan $y_i^{\text{sup}} = \mathbb{I}[y_i = \text{Substantiated}]$. **Pendukung ($\text{BS}_{\text{verdict}}$):** $\dfrac{1}{|E|}\sum_{i \in E}(c_i - \mathbb{I}[\hat{y}_i = y_i])^2$ pada klaim berbukti ($\text{EIS} \ge 1$). Dilengkapi *reliability table* 4 bin pada holdout. | Skala `0.000–1.000` | **Lebih rendah** (`0.000` sempurna) |
| 6 | **Cost per Claim** (Biaya per Klaim) | $\dfrac{\sum \text{biaya token LLM (Tahap 1, 2, 3, 5)} + \sum \text{biaya Keenable search \& fetch}}{n}$ dari meteran panggilan aktual | `USD / klaim` (`$0.0XXX`) | Lebih rendah / terukur |
| 7 | **Latency p50 & p95** | Persentil ke-50 (median) dan ke-95 durasi *end-to-end* per klaim dari inisiasi job hingga dossier terkunci (disertai rincian p50 per tahap) | `detik` (`s`) | Lebih rendah |

**Metrik diagnostik wajib tambahan (ditampilkan di bawah tabel utama `/benchmarks`):**
- `Arbiter Violations Blocked` (jumlah draf narasi Arbiter yang ditolak validator karena menyimpang dari status/confidence Tahap 4)
- `Leakage Filtered (L1 / L2)` (jumlah URL dan dokumen yang dibuang oleh filter kebocoran)
- `Unfetchable Source Rate` (persentase URL berstatus `SOURCE_UNFETCHABLE` akibat 403/paywall/timeout)
