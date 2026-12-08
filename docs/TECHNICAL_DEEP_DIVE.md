# مستند جامع فنی پلتفرم تحلیل شطرنج پیران (Piran)

این مستند به‌صورت کامل و دقیق توضیح می‌دهد که در پلتفرم **پیران** داده‌ها چطور جمع‌آوری و تحلیل می‌شوند، هر معیار و درصد چگونه محاسبه می‌شود، موتور شطرنج و مدل یادگیری ماشین تا چند حرکت جلوتر را می‌بینند، مدل چگونه آموزش می‌بیند و کیفیت حرکت‌ها (`Best` تا `Blunder`، `Brilliant`، `Great` و `Miss`) بر چه اساسی تشخیص داده می‌شوند.

---

## ۱. معماری جریان داده (از ورودی PGN تا گزارش نهایی)

کل فرآیند تحلیل یک بازی در پیران از ۵ لایه مستقل تشکیل شده است:

1. **پارس و اعتبارسنجی PGN** ([pgn.rs](file:///home/yasin/Desktop/piran/backend/src/pgn.rs)، [chess.rs](file:///home/yasin/Desktop/piran/backend/src/chess.rs))
   - متن PGN دریافت می‌شود، هدرها (`White`، `Black`، `Result`، `FEN` سفارشی) استخراج می‌شوند و تک‌تک نیم‌حرکت‌ها (Ply) با کتابخانه `shakmaty` از نظر قانونی بودن بررسی می‌شوند.
2. **تحلیل موتور شطرنج با Stockfish** ([engine.rs](file:///home/yasin/Desktop/piran/backend/src/engine.rs))
   - بک‌اند Rust موتور Stockfish را به‌صورت Process مستقل از طریق پروتکل UCI (`EngineAnalyzer`) اجرا می‌کند.
   - برای هر پوزیشن، موتور `MultiPV = 3` (سه حرکت برتر کاندید) را محاسبه می‌کند و هیچ منطق طبقه‌بندی حرکتی داخل آداپتور موتور قرار نمی‌گیرد.
3. **محاسبه معیارهای کمی و دقت** ([analysis.rs](file:///home/yasin/Desktop/piran/backend/src/analysis.rs))
   - ارزیابی قبل و بعد از هر حرکت نرمال‌سازی می‌شود و `Centipawn Loss`، `Expected Points Loss` و `Accuracy` محاسبه می‌شوند.
4. **استخراج ویژگی‌ها (`FeatureVector v1`)** ([features.rs](file:///home/yasin/Desktop/piran/backend/src/features.rs))
   - برای هر نیم‌حرکت ۱۸ ویژگی عددی و ساختاری استخراج می‌شود.
5. **طبقه‌بندی ترکیبی (`HybridClassifier`)** ([classifier.rs](file:///home/yasin/Desktop/piran/backend/src/classifier.rs)، [ml_client.rs](file:///home/yasin/Desktop/piran/backend/src/ml_client.rs))
   - خروجی مدل ML (`HttpMlClientAdapter` یا `RuleFallbackModel`) با قوانین قطعی موتور ترکیب می‌شود و دلیل تصمیم (`ClassificationReason`) با تفکیک منبع (`rule` در برابر `model`) ذخیره می‌شود.

---

## ۲. موتور و مدل تا چند حرکت بعدی را پیش‌بینی می‌کنند؟

### الف) پیش‌بینی عمقی Stockfish (`SearchBudget`)
در فایل [engine.rs](file:///home/yasin/Desktop/piran/backend/src/engine.rs)، عمق نگاه به آینده (تعداد نیم‌حرکت یا Ply) بر اساس سطح تحلیل انتخابی کاربر (`AnalysisLevel`) تنظیم می‌شود:

| سطح تحلیل | عمق جستجو (`depth`) | سقف زمان هر پوزیشن (`movetime`) | Timeout ایمنی |
|---|---:|---:|---:|
| `Quick` | **۱۲ نیم‌حرکت** (۶ حرکت کامل) | `150 ms` | `5,000 ms` |
| `Normal` | **۱۸ نیم‌حرکت** (۹ حرکت کامل) | `500 ms` | `10,000 ms` |
| `Deep` | **۲۲ نیم‌حرکت** (۱۱ حرکت کامل) | `1,500 ms` | `20,000 ms` |

موتور در هر پوزیشن دنباله بهترین حرکت‌های پیش‌بینی‌شده تا آن عمق را در قالب **Principal Variation (PV)** برمی‌گرداند.

### ب) مدل یادگیری ماشین (`piran-gbdt-classifier`)
مدل GBDT خودِ پیران درخت جستجو (Tree Search) ندارد؛ بلکه یک **مدل طبقه‌بندی تک‌حرکته** است که با تکیه بر ویژگی‌های استخراج‌شده از پوزیشن و جستجوی Stockfish (مثل عمق جستجو، اختلاف ارزیابی بین حرکت اول و دوم، تغییر متریال و افت شانس برد)، کیفیت حرکت انجام‌شده را در ۹ کلاس پیش‌بینی می‌کند.

در بخش **آرنای زنده** (`POST /api/v1/arena/step` در [api.rs](file:///home/yasin/Desktop/piran/backend/src/api.rs))، هنگامی که نوبت `piran_model` است، سیستم حرکات کاندید را به `MoveClassifierModel::predict` می‌دهد و حرکتی را بازی می‌کند که بیشترین امتیاز ترکیبی زیر را بگیرد:

$$\text{Arena Score} = P(\text{Best}) + P(\text{Brilliant}) + P(\text{Great}) + 0.5 \cdot P(\text{Excellent})$$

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

**نکته مهم جلوگیری از نویز عمق:** اگر حرکت انجام‌شده دقیقاً بهترین حرکت پیشنهادی موتور باشد (`ply.uci == best_move_uci`)، مقدار `CPL` و `Expected Points Loss` به‌طور قطعی برابر **`0`** ثبت می‌شود تا نوسان جزئی عمق بین دو فراخوانی Stockfish باعث جریمه مصنوعی نشود.

### ۳.۳. تبدیل ارزیابی به شانس برد مورد انتظار (`Expected Points`)
چون افت ۲۰۰ سانتی‌پاونی در پوزیشن مساوی (`0.00 -> -2.00`) فاجعه است، اما در پوزیشن کاملاً برنده (`+8.00 -> +6.00`) تقریباً هیچ تاثیری روی نتیجه ندارد، پیران در [analysis.rs](file:///home/yasin/Desktop/piran/backend/src/analysis.rs) ارزیابی را با تابع لجستیک به احتمال امتیاز مورد انتظار سفید در بازه `[0, 1]` تبدیل می‌کند:

$$\text{EP}_{\text{white}} = \frac{1}{1 + e^{-0.00368208 \times \text{cp}_{\text{white}}}}$$

- مات به نفع سفید: $\text{EP}_{\text{white}} = 1.0$
- مات به نفع سیاه: $\text{EP}_{\text{white}} = 0.0$
- برای بازیکن سیاه: $\text{EP}_{\text{black}} = 1 - \text{EP}_{\text{white}}$

و افت شانس برد در هر حرکت:

$$\text{EP Loss} = \max\left(0,\ \text{EP}_{\text{before}}(p) - \text{EP}_{\text{after}}(p)\right)$$

### ۳.۴. فرمول محاسبه درصد دقت (`Accuracy`)
برای هر بازیکن (سفید و سیاه جداگانه)، میانگین افت شانس برد ($\overline{\text{EP Loss}}$) روی کل نیم‌حرکت‌های آن بازیکن محاسبه شده و با منحنی نمایی به درصد `[0, 100]` تبدیل می‌شود:

$$\text{Accuracy} = \text{clamp}\left(103.1668 \cdot e^{-4.354 \cdot \overline{\text{EP Loss}}} - 3.1669,\ 0,\ 100\right)$$

- اگر میانگین افت شانس برد `0` باشد، دقت دقیقاً **`100%`** می‌شود.
- هر چه حرکت‌های بازیکن افت شانس برد بیشتری داشته باشند، دقت به‌صورت نرم و پیوسته کاهش می‌یابد.

---

## ۴. چگونه تشخیص داده می‌شود حرکت خوب است یا بد؟

### ۴.۱. قوانین پایه مبتنی بر `Expected Points Loss` ([ml_client.rs](file:///home/yasin/Desktop/piran/backend/src/ml_client.rs))
در `HybridClassifier`، آستانه‌های دسته‌بندی بر اساس افت شانس برد (`EP Loss`) تعریف شده‌اند:

| شرط | دسته‌بندی (`MoveClassification`) |
|---|---|
| حرکت اول موتور یا `EP Loss <= 0.005` | `Best` (بهترین) |
| `0.005 < EP Loss <= 0.02` | `Excellent` (عالی) |
| `0.02 < EP Loss <= 0.05` | `Good` (خوب) |
| `0.05 < EP Loss <= 0.10` | `Inaccuracy` (نادقیق) |
| `0.10 < EP Loss <= 0.20` | `Mistake` (اشتباه) |
| `EP Loss > 0.20` | `Blunder` (اشتباه فاحش) |

### ۴.۲. تشخیص `Brilliant`، `Great` و `Miss` در تولید دیتاست ([collect.py](file:///home/yasin/Desktop/piran/ml/piran_ml/collect.py))
برای ساخت دیتاست آموزشی تقطیرشده از Stockfish (`MultiPV=3`)، سه شرط تاکتیکی دقیق بررسی می‌شوند:

1. **`Brilliant` (شاهکار):**
   - مهره حرکت‌داده‌شده غیر از پیاده و شاه باشد (ارزش `>= 3`).
   - پس از حرکت، مهره در خانه مقصد توسط حریف تهدید شود (`en prise`) و یا بی‌دفاع باشد، یا توسط مهره کم‌ارزش‌تر تهدید شود، یا بهترین پاسخ موتور حریف آن مهره را بزند (`is_piece_sacrifice`).
   - در عین حال حرکت بسیار دقیق باشد (`EP Loss <= 0.025`) و پوزیشن برای بازیکن بازنده نباشد (`eval_after >= -50cp`).
2. **`Great` (درخشانِ مهم / تنها حرکت خوب):**
   - بازیکن بهترین حرکت موتور را بازی کرده باشد و اختلاف ارزیابی حرکت اول با حرکت دوم کاندید (`candidate_eval_gap_player_cp`) حداقل **`150 cp`** باشد.
3. **`Miss` (فرصت ازدست‌رفته):**
   - بازیکن بهترین حرکت را بازی نکرده باشد، در حالی که حرکت اول موتور حداقل **`200 cp`** از حرکت دوم بهتر بوده و حرکت انجام‌شده باعث `EP Loss >= 0.12` شده باشد.

---

## ۵. آموزش مدل یادگیری ماشین (`piran_ml`)

### ۵.۱. ۱۸ ویژگی ورودی مدل (`FeatureVector v1`)
هر نیم‌حرکت در [schema.py](file:///home/yasin/Desktop/piran/ml/piran_ml/schema.py) و [features.rs](file:///home/yasin/Desktop/piran/backend/src/features.rs) به بردار ۱۸ عددی زیر تبدیل می‌شود:

1. `material_balance_white`: موازنه متریال صفحه از دید سفید
2. `white_piece_count`: تعداد مهره‌های سفید
3. `black_piece_count`: تعداد مهره‌های سیاه
4. `is_check`: آیا حرکت کیش است (`0/1`)
5. `is_checkmate`: آیا حرکت مات است (`0/1`)
6. `is_stalemate`: آیا پات رخ داده (`0/1`)
7. `position_phase`: فاز بازی (`opening=0`، `middlegame=1`، `endgame=2`)
8. `is_capture`: آیا حرکت زدن مهره است (`0/1`)
9. `is_promotion`: آیا ارتقای پیاده است (`0/1`)
10. `is_castle`: آیا قلعه‌رفتن است (`0/1`)
11. `is_best_move`: آیا با بهترین حرکت موتور یکی است (`0/1`)
12. `best_move_rank`: رتبه حرکت در `MultiPV` (یا `99` اگر جزو ۳ حرکت برتر نباشد)
13. `centipawn_loss`: افت سانتی‌پاون
14. `expected_points_loss`: افت شانس برد
15. `evaluation_before_white_cp`: ارزیابی قبل از حرکت (دید سفید)
16. `evaluation_after_white_cp`: ارزیابی بعد از حرکت (دید سفید)
17. `search_depth`: عمق جستجوی Stockfish
18. `candidate_eval_gap_player_cp`: اختلاف ارزیابی بین گزینه ۱ و ۲ موتور (دید بازیکن)

### ۵.۲. جلوگیری از Data Leakage و نحوه تقسیم داده‌ها ([dataset.py](file:///home/yasin/Desktop/piran/ml/piran_ml/dataset.py))
- داده‌ها قبل از آموزش بر اساس کلید `(game_id, ply_index)` یکتاسازی می‌شوند.
- تقسیم به مجموعه‌های آموزش (`70%`)، اعتبارسنجی (`15%`) و تست (`15%`) **منحصراً بر اساس `game_id`** انجام می‌شود (`split_by_game`). بنابراین هیچ‌گاه دو حرکت از یک بازی هم‌زمان در Train و Test قرار نمی‌گیرند.

### ۵.۳. الگوریتم و هایپرپارامترها ([train.py](file:///home/yasin/Desktop/piran/ml/piran_ml/train.py))
- مدل: **`HistGradientBoostingClassifier`** (درخت‌های تصمیم تقویت‌شده با گرادیان)
- پارامترها: `max_iter=150`، `learning_rate=0.08`، `max_depth=6`، `class_weight="balanced"` (برای وزن‌دهی خودکار به کلاس‌های نادر مثل `brilliant` و `miss`)، `random_state=42`.
- خروجی مدل یک توزیع احتمال روی تمام ۹ کلاس است و سرویس Inference با `FastAPI` روی پورت `8001` (`POST /predict`) اجرا می‌شود.

---

## ۶. نتایج ارزیابی و ریتینگ (`Benchmark` و `Elo`)

### ۶.۱. تفاوت «ریتیگ هم‌ترازی مدل بررسی» با «ریتینگ بازی بات‌ها»
- **تخمین ریتینگ هم‌ترازی با Stockfish (`Estimated Review Elo`):**
  این عدد میزان نزدیکی برچسب‌های مدل طبقه‌بندی پیران به برچسب‌های مرجع Stockfish را بر اساس `Accuracy` و `Macro F1` روی مجموعه تست مستقل اندازه می‌گیرد:

  $$\text{Estimated Review Elo} = \text{round}\left(1000 + (0.6 \times \text{Accuracy} + 0.4 \times \text{Macro F1}) \times 1600\right)$$

  در آخرین آموزش روی **۷٬۱۲۳ نیم‌حرکت** (۸ بازیکن مختلف) و ارزیابی روی **۱٬۲۱۷ نیم‌حرکت تست مستقل**:
  - **Accuracy:** `95.97%`
  - **Macro F1:** `0.914`
  - **Weighted F1:** `0.954`
  - **Estimated Review Elo:** **`2506`**

- **ریتینگ بازی استادها / ربات‌ها (`800` تا `1900 Elo`):**
  در حالت **بازی با استادها** ([PlayPage.tsx](file:///home/yasin/Desktop/piran/frontend/src/pages/PlayPage.tsx))، موتور Stockfish از طریق پارامترهای رسمی UCI (`Skill Level` برای زیر `1320` و `UCI_LimitStrength=true` + `UCI_Elo` برای `1320` به بالا) دقیقاً در سطح Elo هر استاد کالیبره می‌شود:
  - سوزی جونیور (`800`)، سیبیل (`1000`)، سوزی (`1200`)، موجی (`1350`)، ماب سی ار (`1450`)، بوبر (`1650`) و متین خان (`1900`).

---

## ۷. اجرای کامل پروژه و بازآموزش
- اجرای کل سیستم (ML Inference + Rust Backend + React Frontend):
  ```bash
  ./scripts/dev.sh
  ```
- جمع‌آوری بازی‌های یک یا چند کاربر جدید و بازآموزش مدل:
  ```bash
  ./scripts/train_ml.sh username1 username2
  ```
- اجرای تمام تست‌های خودکار (Rust + TypeScript + Python):
  ```bash
  make test
  ```
