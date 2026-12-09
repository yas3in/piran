# مستند جامع فنی اکوسیستم شطرنج پیران (Piran)

این مستند معماری کامل پلتفرم **پیران** را شرح می‌دهد که بر پایه دو سیستم هوش مصنوعی مستقل روی یک هسته مشترک شطرنج (`Rust + shakmaty`) طراحی شده است:
1. **سیستم ۱ — تحلیلگر بازی (`Chess Move Analyzer`)**: بررسی حرکت‌به‌حرکت بازی، استخراج معیارهای کمی، تشخیص کیفیت حرکات و تولید بازخورد آموزشی.
2. **سیستم ۲ — موتور مستقل شطرنج (`Independent Chess Engine`)**: موتور جست‌وجوی درخت بازی (`Alpha-Beta + PVS + TT + Quiescence`) و پروتکل استاندارد `UCI`.

---

## ۱. معماری جریان داده در سیستم تحلیلگر (از ورودی PGN تا گزارش نهایی)

کل فرآیند تحلیل یک بازی در پیران از ۵ لایه مستقل تشکیل شده است:

1. **پارس و اعتبارسنجی PGN** ([pgn.rs](file:///home/yasin/Desktop/piran/backend/src/pgn.rs)، [chess.rs](file:///home/yasin/Desktop/piran/backend/src/chess.rs))
   - متن PGN دریافت می‌شود، هدرها (`White`، `Black`، `Result`، `FEN` سفارشی) استخراج می‌شوند و تک‌تک نیم‌حرکت‌ها (Ply) با کتابخانه `shakmaty` از نظر قانونی بودن بررسی می‌شوند.
2. **تحلیل مرجع موتور با Stockfish** ([engine.rs](file:///home/yasin/Desktop/piran/backend/src/engine.rs))
   - بک‌اند Rust موتور Stockfish را به‌صورت Process مستقل از طریق پروتکل UCI (`EngineAnalyzer`) اجرا می‌کند.
   - برای هر پوزیشن، موتور `MultiPV = 3` (سه حرکت برتر کاندید) را محاسبه می‌کند و هیچ منطق طبقه‌بندی حرکتی داخل آداپتور موتور قرار نمی‌گیرد.
3. **محاسبه معیارهای کمی و دقت** ([analysis.rs](file:///home/yasin/Desktop/piran/backend/src/analysis.rs))
   - ارزیابی قبل و بعد از هر حرکت نرمال‌سازی می‌شود و `Centipawn Loss`، `Expected Points Loss` و `Accuracy` محاسبه می‌شوند.
4. **استخراج ویژگی‌ها (`FeatureVector v2`)** ([features.rs](file:///home/yasin/Desktop/piran/backend/src/features.rs))
   - برای هر نیم‌حرکت ۱۸ ویژگی عددی و ساختاری استخراج می‌شود و همراه با `fen_before` و `move_uci` به مدل عصبی ارسال می‌گردد.
5. **طبقه‌بندی ترکیبی (`HybridClassifier`)** ([classifier.rs](file:///home/yasin/Desktop/piran/backend/src/classifier.rs)، [ml_client.rs](file:///home/yasin/Desktop/piran/backend/src/ml_client.rs))
   - خروجی مدل ML (`HttpMlClientAdapter` یا `RuleFallbackModel`) با قوانین قطعی موتور ترکیب می‌شود و دلیل تصمیم (`ClassificationReason`) با تفکیک منبع (`rule` در برابر `model`) ذخیره می‌شود.

---

## ۲. عمق جست‌وجو در دو سیستم

### الف) تحلیلگر در برابر Stockfish (`SearchBudget`)
در فایل [engine.rs](file:///home/yasin/Desktop/piran/backend/src/engine.rs)، عمق نگاه به آینده (تعداد نیم‌حرکت یا Ply) بر اساس سطح تحلیل انتخابی کاربر (`AnalysisLevel`) تنظیم می‌شود:

| سطح تحلیل | عمق جستجو (`depth`) | سقف زمان هر پوزیشن (`movetime`) | Timeout ایمنی |
|---|---:|---:|---:|
| `Quick` | **۱۲ نیم‌حرکت** (۶ حرکت کامل) | `150 ms` | `5,000 ms` |
| `Normal` | **۱۸ نیم‌حرکت** (۹ حرکت کامل) | `500 ms` | `10,000 ms` |
| `Deep` | **۲۲ نیم‌حرکت** (۱۱ حرکت کامل) | `1,500 ms` | `20,000 ms` |

### ب) موتور مستقل شطرنج (`piran_engine` و `piran_uci`)
موتور مستقل پیران در [piran_engine.rs](file:///home/yasin/Desktop/piran/backend/src/piran_engine.rs) و باینری UCI در [piran_uci.rs](file:///home/yasin/Desktop/piran/backend/src/bin/piran_uci.rs) بدون اتکا به Stockfish عمل می‌کند:
- **جست‌وجو:** `Alpha-Beta` + `Principal Variation Search (PVS)` + `Iterative Deepening` + `Aspiration Windows`
- **حافظه و هرس:** `Transposition Table` (`65,536` خانه با `Zobrist64`)، `Null Move Pruning (NMP)`، `Late Move Reductions (LMR)` و `Quiescence Search` (با `Delta Pruning`)
- **مرتب‌سازی حرکات:** `TT Move`، ارتقای پیاده، `MVV-LVA`، `Killer Moves` و `History Heuristic`
- **ارزیابی (`Tapered HCE`):** ارزش مهره‌ها و جداول مکانی `MG/EG` برای هر ۶ مهره، جفت فیل، پیاده رونده، جریمه پیاده دوبل و رخ در ستون باز/نیمه‌باز.
- **آرنای زنده (`POST /api/v1/arena/step`):** در حالت `piran_model`، بک‌اند مستقیماً `piran_engine` را روی پوزیشن جاری اجرا می‌کند تا در برابر `Stockfish Max` بازی کند.

---

## ۳. فرمول‌های محاسبه ارزیابی، CPL، شانس برد و Accuracy

### ۳.۱. نرمال‌سازی دید ارزیابی (`WhiteEvaluation`)
خروجی خام UCI همیشه از دید بازیکنی است که نوبت حرکت اوست. پیران در [domain.rs](file:///home/yasin/Desktop/piran/backend/src/domain.rs) و [engine.rs](file:///home/yasin/Desktop/piran/backend/src/engine.rs) تمام ارزیابی‌ها را صریحاً به **دید سفید (`WhiteEvaluation`)** تبدیل می‌کند:
- اگر نوبت سفید باشد: علامت حفظ می‌شود.
- اگر نوبت سیاه باشد: علامت قرینه می‌شود (`-cp` یا `-mate`).
- امتیازهای سانتی‌پاون در بازه `[-10000, +10000]` محدود (`clamp`) می‌شوند و مات در $n$ حرکت به شکل زیر به سانتی‌پاون نگاشت می‌شود:
  - مات به نفع سفید ($n > 0$): $10000 - \min(n, 100) \times 10$
  - مات به نفع سیاه ($n < 0$): $-10000 + \min(|n|, 100) \times 10$

### ۳.۲. افت سانتی‌پاون (`Centipawn Loss / CPL`)
برای نیم‌حرکتِ بازیکن $p$ (سفید یا سیاه)، ابتدا ارزیابی قبل و بعد به دید همان بازیکن برگردانده می‌شود:

$$\text{CPL} = \max\left(0,\ \text{Eval}_{\text{before}}(p) - \text{Eval}_{\text{after}}(p)\right)$$

اگر حرکت انجام‌شده دقیقاً بهترین حرکت پیشنهادی موتور باشد (`ply.uci == best_move_uci`)، مقدار `CPL` و `Expected Points Loss` به‌طور قطعی برابر **`0`** ثبت می‌شود.

### ۳.۳. تبدیل ارزیابی به شانس برد مورد انتظار (`Expected Points`)
پیران در [analysis.rs](file:///home/yasin/Desktop/piran/backend/src/analysis.rs) ارزیابی را با تابع لجستیک به احتمال امتیاز مورد انتظار سفید در بازه `[0, 1]` تبدیل می‌کند:

$$\text{EP}_{\text{white}} = \frac{1}{1 + e^{-0.00368208 \times \text{cp}_{\text{white}}}}$$

- مات به نفع سفید: $\text{EP}_{\text{white}} = 1.0$
- مات به نفع سیاه: $\text{EP}_{\text{white}} = 0.0$
- برای بازیکن سیاه: $\text{EP}_{\text{black}} = 1 - \text{EP}_{\text{white}}$
- افت شانس برد: $\text{EP Loss} = \max\left(0,\ \text{EP}_{\text{before}}(p) - \text{EP}_{\text{after}}(p)\right)$

### ۳.۴. فرمول محاسبه درصد دقت (`CAPS2 Volatility-Weighted Accuracy`)
برای هر نیم‌حرکت با تابع `per_move_accuracy`:

$$\text{Acc}_i = \text{clamp}\left(103.1668 \cdot e^{-8.2 \cdot \text{EP Loss}_i} - 3.1669,\ 0,\ 100\right)$$

سپس در `accuracy_from_player_plies` ([analysis.rs](file:///home/yasin/Desktop/piran/backend/src/analysis.rs#L87-L133))، حرکات ابتدایی گشایش کم‌خطا (`idx < 3 && ep_loss < 0.045`) کنار گذاشته می‌شوند و دقت نهایی با **میانگین وزن‌دار بر اساس انحراف معیار پنجره نوسان ۵ نیم‌حرکته** محاسبه می‌شود تا در پوزیشن‌های تیز و پرتنش وزن بیشتری به دقت بازیکن داده شود.

---

## ۴. دسته‌بندی حرکات و هماهنگی با فلش پیشنهاد موتور

### ۴.۱. قوانین پایه مبتنی بر `Expected Points Loss` ([ml_client.rs](file:///home/yasin/Desktop/piran/backend/src/ml_client.rs))
برچسب **`Best`** منحصراً زمانی صادر می‌شود که حرکت انجام‌شده با گزینه اول موتور (`PV1`, `is_best_move = true`) یکی باشد تا هیچ‌گاه تضادی بین برچسب `Best` و فلش پیشنهادی موتور ایجاد نشود. حرکات غیر-PV1 با افت ناچیز در کلاس `Excellent` قرار می‌گیرند:

| شرط | دسته‌بندی (`MoveClassification`) |
|---|---|
| `is_best_move == true` (حرکت اول موتور / PV1) | `Best` (بهترین) |
| `!is_best_move && EP Loss <= 0.02` | `Excellent` (عالی) |
| `0.02 < EP Loss <= 0.05` | `Good` (خوب) |
| `0.05 < EP Loss <= 0.095` | `Inaccuracy` (نادقیق) |
| `0.095 < EP Loss <= 0.20` | `Mistake` (اشتباه) |
| `EP Loss > 0.20` | `Blunder` (اشتباه فاحش) |

همچنین در [classifier.rs](file:///home/yasin/Desktop/piran/backend/src/classifier.rs#L134-L149)، زمانی که `!features.is_best_move` باشد، مدل ML اجازه بازگرداندن کلاس `Best` را ندارد و کلاس‌های ویژه (`Brilliant`، `Great`، `Miss`) تنها در صورت پاس کردن Guardrailهای قطعی (`ml_confidence >= 0.45` و محدوده `EP Loss` و ارزیابی) پذیرفته می‌شوند.

### ۴.۲. تشخیص `Brilliant`، `Great` و `Miss` در تولید دیتاست ([collect.py](file:///home/yasin/Desktop/piran/ml/piran_ml/collect.py))
1. **`Brilliant` (شاهکار):** قربانی واقعی و سالم مهره (`net_risk >= 2` یا قربانی بی‌دفاع/کم‌ارزش‌تر)، همراه با دقت بالا (`EP Loss <= 0.025`) در پوزیشنی که از قبل کاملاً برنده نباشد (`eval_before <= 350cp`) و به موقعیت باخت نرود (`eval_after >= -50cp`).
2. **`Great` (تک‌حرکت حیاتی):** حرکت اول موتور با شکاف قابل توجه امتیاز مورد انتظار نسبت به حرکت دوم (`ep_gap >= 0.095` و `ep_line2 < 0.88` یا اختلاف `>= 120cp`).
3. **`Miss` (فرصت ازدست‌رفته):** از دست دادن شانس پیروزی واضح با عدم انجام حرکت برتر (`ep_gap >= 0.14`, `ep_loss >= 0.10`, `ep_before >= 0.65`).

---

## ۵. آموزش مدل یادگیری ماشین (`piran_ml`)

### ۵.۱. ورودی‌های شبکه عصبی `PiranChessNetV2` ([model_nn.py](file:///home/yasin/Desktop/piran/ml/piran_ml/model_nn.py), [schema.py](file:///home/yasin/Desktop/piran/ml/piran_ml/schema.py))
- **تنسور صفحه (`17×8×8`):** ۱۲ کانال مهره‌ها + نوبت + ۴ وضعیت قلعه (`Conv2d + GroupNorm`).
- **بردار حرکت (`133` بعد):** مبدا (`64`) + مقصد (`64`) + ترفیع (`5`).
- **بردار ویژگی‌های عددی (`18` بعد):** شامل ۱۰ ویژگی موقعیت/تاکتیک (`material_balance_white`، تعداد مهره‌ها، کیش/مات/پات، فاز بازی، زدن، ترفیع، قلعه) و ۸ ویژگی استخراج‌شده از موتور (`is_best_move` تا `candidate_eval_gap_player_cp`). در حالت آزمایشی `--feature-mode position_only`، ۸ ویژگی موتور صفر می‌شوند تا یادگیری خالص بدون نشت اطلاعات بررسی شود.

### ۵.۲. ممیزی دیتاست، `FocalLoss` و تقسیم بازی‌محور ([dataset.py](file:///home/yasin/Desktop/piran/ml/piran_ml/dataset.py)، [train.py](file:///home/yasin/Desktop/piran/ml/piran_ml/train.py))
- تقسیم مجموعه به آموزش (`70%`)، اعتبارسنجی (`15%`) و تست (`15%`) **منحصراً بر اساس `game_id`** انجام می‌شود (`split_by_game`) تا هیچ نشتی بین حرکت‌های یک بازی رخ ندهد.
- تابع `audit_and_clean_jsonl` ردیف‌های خراب، کلیدهای تکراری و برچسب‌های متناقض `Best` غیر-PV1 را پاک‌سازی می‌کند.
- آموزش با تابع هزینه **`FocalLoss`** (`gamma = 2.0`, `label_smoothing = 0.02`) و وزن‌دهی معکوس جذر فراوانی کلاس‌ها (`clip [0.5, 10.0]`) و بهینه‌ساز `AdamW` + `CosineAnnealingLR` روی `PiranChessNetV2` (`2,000,153` پارامتر) انجام می‌شود.
- خروجی علاوه بر `model.pt` در قالب `TorchScript` (`model.torchscript.pt`) و در صورت نصب بودن پکیج `onnx` در قالب `model.onnx` ذخیره می‌شود.

---

## ۶. نتایج ارزیابی و ریتینگ (`Benchmark` و `Elo`)

- **ارزیابی مدل تحلیلگر (`v2.2.0` روی `25,730` نمونه تست مستقل از `168,439` نمونه پاک‌سازی‌شده):**
  - **Accuracy:** **`96.17%`**
  - **Weighted F1:** **`96.13%`**
  - **Macro F1:** **`0.8268`**
  - **Estimated Review Elo (هم‌ترازی تحلیلی با Stockfish):** **`2452`**

- **ریتینگ بازی استادها / ربات‌ها (`800` تا `1900 Elo`):**
  در حالت **بازی با استادها** ([PlayPage.tsx](file:///home/yasin/Desktop/piran/frontend/src/pages/PlayPage.tsx))، موتور Stockfish از طریق پارامترهای رسمی UCI (`Skill Level` برای زیر `1320` و `UCI_LimitStrength=true` + `UCI_Elo` برای `1320` به بالا) در سطح Elo هر استاد کالیبره می‌شود:
  - سوزی جونیور (`800`)، سیبیل (`1000`)، سوزی (`1200`)، موجی (`1350`)، ماب سی ار (`1450`)، بوبر (`1650`) و متین خان (`1900`).

---

## ۷. اجرای کامل پروژه و تست‌ها

- اجرای کل سیستم (ML Inference + Rust Backend + React Frontend):
  ```bash
  ./scripts/dev.sh
  ```
- اجرای موتور مستقل UCI برای ابزارهایی مثل CuteChess یا Arena:
  ```bash
  cd backend && cargo run --release --bin piran_uci
  ```
- اجرای تست‌های خودکار:
  ```bash
  cd backend && cargo clippy --all-targets -- -D warnings && cargo test
  cd ml && .venv/bin/pytest -v tests
  cd frontend && npx tsc --noEmit && npm run build
  ```
