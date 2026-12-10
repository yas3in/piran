# Piran ML Model Benchmark & Independent Engine Report

این مستند مشخصات، معماری، هایپرپارامترها، آمار دیتاست پاک‌سازی‌شده و نتایج بنچمارک **دو سیستم مستقل هوش مصنوعی پیران** را ثبت می‌کند:
1. **سیستم ۱ — تحلیلگر کیفیت حرکات (`piran-chessnet-v2`, نسخه `2.2.0`)**: مدل شبکه عصبی ۲ میلیون پارامتری آموزش‌دیده با `FocalLoss` و قوانین هم‌تراز با **Chess.com Game Review V2**.
2. **سیستم ۲ — موتور مستقل شطرنج (`piran_engine` / `Piran Engine 1.0`)**: موتور جست‌وجوی CPU-محور با Rust (`Alpha-Beta + PVS + TT + Quiescence + NMP + LMR`) و پشتیبانی از پروتکل استاندارد **UCI**.

---

## ۱. مشخصات و پارامترهای سیستم تحلیلگر (`v2.2.0`)

- **شناسه و آرتیفکت مدل:** `piran-chessnet-v2` (فایل‌های [`ml/artifacts/current/model.pt`](../ml/artifacts/current/model.pt)، `model.torchscript.pt` و [`metadata.json`](../ml/artifacts/current/metadata.json))
- **معماری شبکه عصبی:** `PiranChessNetV2 (Board CNN + Residual Fusion)`
  - **ورودی بورد (`17×8×8`):** ۱۲ کانال مهره‌های سفید و سیاه + ۱ کانال نوبت حرکت + ۴ کانال حقوق قلعه (`fen_before`) با ۲ لایه `Conv2d` + `GroupNorm` + پروجکشن مکانی (`1152` بعد)
  - **ورودی حرکت (`133` بعد):** کدگذاری One-Hot خانه مبدا (`64`)، خانه مقصد (`64`) و نوع ترفیع (`5`) از `move_uci`
  - **ورودی ویژگی‌های تاکتیکی (`18` بعد):** `FeatureVector v2` نرمال‌سازی‌شده با `mean`/`std` مجموعه آموزش (همراه با قابلیت `--feature-mode position_only` برای آزمایش حذف ویژگی‌های موتور / Target Leakage Ablation)
  - **بدنه ترکیبی و Residual:** لایه تلفیق `1303 -> 608` و ۳ بلوک Residual (`Linear(608, 608) + LayerNorm + GELU + Dropout(0.15)`) + هد ۹ کلاسه
- **تعداد کل پارامترهای قابل آموزش:** **`2,000,153`** پارامتر (`2.00M`)
- **اسکیما ویژگی‌ها:** `v2` (سرویس استنتاج `/predict` با اسکیماهای `v2` و `v1` سازگار است)
- **هایپرپارامترهای آموزش (`v2.2.0`):**
  - `loss`: **`FocalLoss`** (`gamma = 2.0`, `label_smoothing = 0.02`, وزن‌دهی متعادل کلاس‌ها با سقف `10.0`)
  - `epochs`: `8` (بهترین چک‌پوینت بر اساس `val_macro_f1 = 0.8364` در ایپاک ۸ با `val_acc = 0.9632`)
  - `batch_size`: `512`
  - `learning_rate`: `0.0008` (`AdamW`, `weight_decay = 1e-4`, `CosineAnnealingLR`, گرادیان کلیپ `1.0`)
  - `device`: `cpu`
  - `random_state`: `42`

---

## ۲. ممیزی و پاک‌سازی دیتاست (`v2.2`)

قبل از آموزش `v2.2.0`، تابع `audit_and_clean_jsonl` ([dataset.py](../ml/piran_ml/dataset.py)) کل دیتاست را ممیزی و پاک‌سازی کرد:

- **منبع داده:** بازی‌های واقعی و ریویوشده کاربران Chess.com (با تایید `accuracies`) از لیدربورد، بازیکنان عنوان‌دار و بازیکنان پایه تا سطح ۲۵۰۰+، تحلیل‌شده با Stockfish (`MultiPV=3`).
- **پشتیبانی از Lichess Evaluations DB:** ماژول [`lichess.py`](../ml/piran_ml/lichess.py) برای استخراج استریمینگ FEN + ارزیابی‌های Stockfish با فیلتر `min_depth`, `min_knodes` و حذف موقعیت‌های تکراری اضافه شده است.
- **آمار پاک‌سازی:**
  - **تعداد بازی‌های یکتا:** `2,154` بازی (`202` بازیکن یکتا)
  - **مجموع نمونه‌ها:** **`168,439`** نیم‌حرکت (`156,207` ترکیب یکتای موقعیت و حرکت؛ `0` ردیف نامعتبر، `0` کلید تکراری)
  - **اصلاح برچسب‌های قدیمی غیر-PV1:** **`14,048`** نمونه که انتخاب اول موتور نبودند (`is_best_move = False`) اما با آستانه قدیمی `ep_loss <= 0.005` برچسب `best` خورده بودند به `excellent`/`good` اصلاح شدند تا برچسب `Best` منحصراً به حرکت اول موتور (`PV1`) اختصاص یابد و تضادی با فلش پیشنهادی موتور ایجاد نشود.
- **تقسیم‌بندی بر اساس `game_id` (Zero Data Leakage):**
  - `train`: `117,727` نمونه
  - `val`: `24,982` نمونه
  - `test`: `25,730` نمونه
- **توزیع نهایی کلاس‌ها پس از پاک‌سازی:**
  - `best`: `55,330`
  - `excellent`: `34,794`
  - `good`: `28,249`
  - `inaccuracy`: `18,227`
  - `great`: `13,428`
  - `mistake`: `11,821`
  - `blunder`: `4,605`
  - `miss`: `1,255`
  - `brilliant`: `730` (~`0.43%`)

---

## ۳. نتایج بنچمارک مدل تحلیلگر روی `25,730` نمونه تست مستقل

| معیار | `v2.1.0` (قبل از پاک‌سازی و Focal) | `v2.2.0` (دیتاست پاک + FocalLoss) |
|---|---:|---:|
| **تطابق دقیق با مرجع (Accuracy)** | `95.79%` (`0.9579`) | **`96.17%`** (`0.9617`) |
| **Weighted F1** | `95.69%` (`0.9569`) | **`96.13%`** (`0.9613`) |
| **Macro F1** | `82.41%` (`0.8241`) | **`82.68%`** (`0.8268`) |
| **Estimated Review Elo** | `2447` | **`2452`** |

### عملکرد به تفکیک کلاس در `v2.2.0`

| کلاس | Precision | Recall | F1-Score | تعداد نمونه تست (`support`) |
|---|---|---|---|---|
| `excellent` | `0.9716` | `0.9842` | **`0.9779`** | `5,316` |
| `best` | `0.9823` | `0.9698` | **`0.9760`** | `8,588` |
| `inaccuracy` | `0.9816` | `0.9670` | **`0.9743`** | `2,760` |
| `good` | `0.9717` | `0.9686` | **`0.9702`** | `4,331` |
| `mistake` | `0.9636` | `0.9586` | **`0.9611`** | `1,740` |
| `great` | `0.8953` | `0.9420` | **`0.9180`** | `2,069` |
| `blunder` | `0.8738` | `0.8990` | **`0.8863`** | `624` |
| `miss` | `0.6485` | `0.7005` | **`0.6735`** | `187` |
| `brilliant` | `0.1282` | `0.0870` | **`0.1036`** | `115` |

> **تحلیل فنی `brilliant`:** به دلیل سهم بسیار پایین کلاس `brilliant` (`730` نمونه در کل `168K` داده) و ماهیت تاکتیکی عمیق آن، بهبود معنادار این کلاس نیازمند جمع‌آوری نمونه‌های قربانی واقعی بیشتر (از دیتابیس Lichess و بازی‌های تاکتیکی) و افزودن ویژگی‌های صریح قربانی/مهره معلق در اسکیما است.

### ماتریس سردرگمی (Confusion Matrix روی تست `v2.2.0`)

ردیف‌ها برچسب واقعی (True) و ستون‌ها پیش‌بینی مدل (Predicted) هستند:

| True \ Pred | `best` | `blunder` | `brilliant` | `excellent` | `good` | `great` | `inaccuracy` | `miss` | `mistake` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `best` | **8329** | 0 | 43 | 0 | 0 | 216 | 0 | 0 | 0 |
| `blunder` | 0 | **561** | 0 | 0 | 0 | 0 | 0 | 54 | 9 |
| `brilliant` | 41 | 0 | **10** | 49 | 3 | 12 | 0 | 0 | 0 |
| `excellent` | 0 | 1 | 13 | **5232** | 70 | 0 | 0 | 0 | 0 |
| `good` | 0 | 0 | 1 | 104 | **4195** | 0 | 31 | 0 | 0 |
| `great` | 109 | 0 | 11 | 0 | 0 | **1949** | 0 | 0 | 0 |
| `inaccuracy` | 0 | 0 | 0 | 0 | 49 | 0 | **2669** | 0 | 42 |
| `miss` | 0 | 44 | 0 | 0 | 0 | 0 | 0 | **131** | 12 |
| `mistake` | 0 | 36 | 0 | 0 | 0 | 0 | 19 | 17 | **1668** |

---

## ۴. سیستم ۲ — موتور مستقل شطرنج (`piran_engine` و `piran_uci`)

در فاز دوم، یک موتور جست‌وجوی کاملاً مستقل از Stockfish در Rust توسعه داده شد ([`piran_engine.rs`](../backend/src/piran_engine.rs) و [`piran_uci.rs`](../backend/src/bin/piran_uci.rs)):

- **معماری جست‌وجو:** `Alpha-Beta` + `Principal Variation Search (PVS)` + `Iterative Deepening` + `Aspiration Windows`
- **جدول جابه‌جایی (Transposition Table):** `65,536` خانه مبتنی بر کلیدهای `Zobrist64` با نگاشت دقیق امتیاز مات به عمق (`ply`)
- **هرس و کاهش عمق:**
  - `Null Move Pruning (NMP)` (با گارد نبودن مهره‌های غی پیاده جهت جلوگیری از Zugzwang)
  - `Late Move Reductions (LMR)` برای حرکات آرام انتهایی
  - `Quiescence Search` همراه با `Delta Pruning` در افق جست‌وجو
- **مرتب‌سازی حرکات (Move Ordering):** `TT Move` → ارتقای پیاده → `MVV-LVA` برای زدن مهره‌ها → `Killer Moves` → `History Heuristic`
- **ارزیابی دست‌ساز (`Tapered HCE`):** جداول مکانی `MG/EG` (PST) برای هر ۶ مهره، پاداش جفت فیل، پیاده‌های رونده، جریمه پیاده‌های دوبل و رخ در ستون باز/نیمه‌باز.
- **پروتکل UCI و آرنا:**
  - باینری استاندارد `piran_uci` از `uci`, `isready`, `ucinewgame`, `position`, `go depth/movetime/wtime/btime`, `quit` پشتیبانی می‌کند.
  - در بخش **آرنای زنده** (`POST /api/v1/arena/step` در [`api.rs`](../backend/src/api.rs))، `piran_engine` به‌صورت مستقیم و بدون کمک Stockfish حرکت خود را انتخاب و با `Stockfish Max` رقابت می‌کند.

---

## ۵. مشاهده زنده و بازتولید

- اجرای تست‌ها:
  ```bash
  cd backend && cargo clippy --all-targets -- -D warnings && cargo test
  cd ml && .venv/bin/pytest -v tests
  ```
- اجرای باینری UCI موتور مستقل:
  ```bash
  cd backend && cargo run --release --bin piran_uci
  ```
- پاک‌سازی دیتاست و بازآموزش مدل با `FocalLoss`:
  ```bash
  cd ml && .venv/bin/python -m piran_ml.train --dataset data/labeled_games.jsonl --out artifacts/current --version 2.2.0 --dataset-version v2.2 --model-type nn --loss focal --focal-gamma 2.0 --epochs 8 --clean-dataset
  ```
- آزمایش حذف ویژگی‌های موتور (`Target Leakage Ablation`):
  ```bash
  cd ml && .venv/bin/python -m piran_ml.train --dataset data/labeled_games.jsonl --out artifacts/ablation_pos_only --feature-mode position_only --loss focal
  ```
