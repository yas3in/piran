# Piran (پیران) — Chess Analysis Platform
## سند جامع نیازمندی‌ها، معماری و طراحی فنی

- **نام محصول:** پیران (Piran)
- **نسخه:** 2.0
- **نوع محصول:** سرویس تحت وب تحلیل شطرنج
- **زبان Backend:** Rust
- **زبان Frontend:** TypeScript
- **Frontend Framework:** React
- **Chess Engine:** Stockfish
- **Machine Learning:** مدل اختصاصی طبقه‌بندی حرکت‌ها
- **مرجع تحلیل و طبقه‌بندی:** Chess.com Game Review
- **وابستگی معماری:** ماژولار و قابل توسعه

---

# 1. معرفی محصول

## 1.1. هدف پروژه

هدف، توسعه یک پلتفرم مستقل تحت وب برای تحلیل بازی‌های شطرنج است که بتواند بازی‌های کاربران را دریافت و با استفاده از موتورهای شطرنج و مدل‌های یادگیری ماشین تحلیل کند. این پلتفرم باید تجربه‌ای مشابه Game Review در Chess.com ارائه دهد.

کاربر باید بتواند:

- بازی شطرنج خود را وارد سیستم کند و داده PGN بارگذاری کند.
- تمام حرکت‌های بازی را تحلیل کند و کیفیت هر حرکت را مشاهده کند.
- بهترین حرکت ممکن را برای هر موقعیت ببیند.
- تمام ۹ دسته Move Classification (`Best`، `Excellent`، `Good`، `Inaccuracy`، `Mistake`، `Blunder`، `Great`، `Brilliant`، `Miss`) را تشخیص دهد.
- دلیل دسته‌بندی حرکت‌ها را بررسی کند.
- Accuracy هر بازیکن و نمودار تغییر ارزیابی بازی را بررسی کند.
- بازی را روی یک صفحه شطرنج تعاملی مرور کند.

## 1.2. هدف اختصاصی یادگیری ماشین

توسعه یک مدل اختصاصی Machine Learning برای پیش‌بینی دسته‌بندی حرکت‌های شطرنج با استفاده از داده‌های واقعی و مجاز بازی‌های تحلیل‌شده در Game Review (شامل موقعیت قبل/بعد، حرکت، ارزیابی موتور، بهترین حرکت، اختلاف ارزیابی، اطلاعات تاکتیکی و برچسب). هدف، سیستمی ترکیبی (Hybrid) از تحلیل موتور و یادگیری ماشین است، نه صرفاً آستانه‌های ثابت Centipawn Loss.

---

# 2. تکنولوژی‌های پروژه

| بخش | تکنولوژی |
|---|---|
| Backend | Rust (`axum`, `sqlx`) |
| Frontend | TypeScript + React (`vite`, Tailwind CSS, Zustand, TanStack Query, Recharts) |
| Chess Engine | Stockfish (از طریق UCI) |
| Machine Learning | مدل اختصاصی (آموزش در Python با LightGBM/XGBoost → خروجی ONNX / سرویس مستقل Inference) |
| API | REST + SSE / WebSocket |
| Main Database | PostgreSQL |
| Cache / Queue | Redis |
| Deployment | Docker / Docker Compose |

مدل یادگیری ماشین نباید به Rust یا TypeScript وابسته باشد و باید از طریق یک Interface مستقل (`MoveClassifierModel`) قابل استفاده و تعویض باشد.

---

# 3. معماری کلی سیستم و استقلال ماژول‌ها

اجزای اصلی: Web Frontend، Backend API، Chess Analysis Service، Chess Engine Adapter، Machine Learning Service، Classification Engine، Analysis Worker، Job Queue، Database، Cache.

اصول استقلال:

- Backend نباید مستقیماً به پیاده‌سازی داخلی مدل ML وابسته باشد.
- موتور شطرنج باید از طریق UCI (`EngineAnalyzer`) قابل جایگزینی باشد و هیچ منطق طبقه‌بندی داخل Adapter قرار نگیرد.
- Classification Engine باید از موتور تحلیل مستقل باشد و نتایج خام موتور حفظ شوند.
- Training و Inference باید کاملاً مستقل باشند.
- Frontend نباید به ساختار داخلی Backend وابسته باشد.

---

# 4. رابط کاربری (UI/UX)

- **Dashboard**: معرفی سرویس، آپلود/ورود متن PGN، بازی‌های اخیر، تعداد بازی‌های تحلیل‌شده، میانگین Accuracy، دسترسی به گزارش‌های قبلی.
- **Game Review**:
  1. **Chess Board**: نمایش صفحه و مهره‌ها، حرکت بین موقعیت‌ها، آخرین حرکت، حرکت پیشنهادی و فلش آن، چرخش صفحه، نمایش Principal Variation (PV)، حرکت جایگزین.
  2. **Move List**: شماره حرکت، سفید و سیاه، Classification و نشانگر رنگی.
  3. **Engine Analysis**: Evaluation، Best Move، Principal Variation، CPL، Expected Points Loss، Search Depth، اطلاعات موتور.
  4. **Game Statistics**: Accuracy سفید و سیاه، شمارش دسته‌بندی‌ها (`Best`، `Excellent`، `Good`، `Inaccuracy`، `Mistake`، `Blunder`، `Great`، `Brilliant`، `Miss`)، نمودار ارزیابی بازی.
- **واکنش‌گرا** (Desktop/Tablet/Mobile)، **Dark/Light Mode**، **دوزبانه (انگلیسی و فارسی)** با پشتیبانی کامل از LTR و RTL (`dir="ltr"` / `dir="rtl"`).

---

# 5. دریافت و مدیریت بازی‌ها (PGN)

استخراج Header، حرکت‌ها، نتیجه بازی، موقعیت شروع (شامل FEN سفارشی) و مدیریت Variationها. اعتبارسنجی: معتبر بودن PGN، قانونی بودن حرکت‌ها، معتبر بودن موقعیت شروع، محدودیت حجم فایل و تعداد حرکت‌ها، صحت نتیجه بازی.

---

# 6. Chess Analysis Engine (Stockfish via UCI)

سطوح تحلیل: `Quick`، `Normal`، `Deep` (با عمق و زمان قابل تنظیم).

وظایف Adapter: اجرای Process مستقل، ارسال دستورات UCI، دریافت خروجی (ارزیابی، بهترین حرکت، PV، مات، Depth، Nodes)، مدیریت Timeout، توقف موتور، مدیریت چند Instance و آزادسازی منابع.

---

# 7. استخراج ویژگی‌ها (Feature Engineering)

تولید Feature Vector عددی و ساختاری برای هر حرکت شامل:
- ویژگی‌های موقعیت (FEN، تعداد مهره‌ها، Material Balance، وضعیت شاه و قلعه، Check/Checkmate/Stalemate، مهره‌های در معرض حمله).
- ویژگی‌های حرکت (حرکت واقعی، بهترین حرکت، رتبه حرکت، CPL، Expected Points Loss، Capture، Check، Promotion، Castle، Tactical، Sacrifice).
- ویژگی‌های موتور (Evaluation Before/After، Best Move Evaluation، PV، Depth، Time، Nodes، اختلاف ارزیابی بین حرکات کاندید).

---

# 8. سیستم یادگیری ماشین و 9. Hybrid Classification Engine

- کلاس‌ها: `best`, `excellent`, `good`, `inaccuracy`, `mistake`, `blunder`, `great`, `brilliant`, `miss`.
- تقسیم Dataset بر اساس **بازی** (نه حرکت) برای جلوگیری از Data Leakage.
- مدل اولیه: GBDT (XGBoost / LightGBM / CatBoost) با مدیریت Class Imbalance و کالیبراسیون احتمالات؛ ارزیابی با Macro F1، Per-Class Precision/Recall، Confusion Matrix و Calibration Error.
- تصمیم‌گیری Hybrid: ترکیب قوانین قطعی موتور/تاکتیک (مانند بررسی قربانی برای Brilliant، حرکت اجباری برای Great، فرصت ازدست‌رفته برای Miss) با پیش‌بینی کالیبره‌شده ML، همراه با ذخیره دلایل قابل توضیح (`classification_reasons`).

---

# 10–12. معیارهای ارزیابی

- `CPL = max(0, EvaluationBefore - EvaluationAfter)` از دید بازیکن حرکت‌کننده (آستانه‌های نمونه اولیه: 0–10 Best، 11–30 Excellent، 31–60 Good، 61–100 Inaccuracy، 101–200 Mistake، >200 Blunder).
- `Expected Points = P(Win) + 0.5 * P(Draw)` در بازه `[0, 1]` و `Expected Points Loss = EP_before - EP_after`.
- `Accuracy`: ماژول مستقل محاسبه دقت (0 تا 100).

---

# 13–15. Job Processing, REST API, Database

- وضعیت‌های Job: `pending`, `queued`, `running`, `completed`, `failed`, `cancelled` با درصد پیشرفت، توقف و تلاش مجدد.
- Endpointهای اصلی REST (`/api/v1`):
  - `POST /api/v1/games`
  - `GET /api/v1/games/{game_id}`
  - `POST /api/v1/games/{game_id}/analysis`
  - `GET /api/v1/analysis/{job_id}`
  - `GET /api/v1/games/{game_id}/analysis`
  - `GET /api/v1/games/{game_id}/plies/{ply_index}` (یا دریافت بر اساس شماره Ply)
  - `GET /api/v1/models/current`
- جداول اصلی دیتابیس: `users`, `games`, `analysis_jobs`, `move_analyses`, `game_reports`, `ml_models`, `training_datasets`.

---

# 16–24. نقشه راه (Phases 1–8) و معیارهای پذیرش

- **Phase 1 — Infrastructure**: Rust Backend، React Frontend، API، Database، Stockfish UCI Adapter، Queue.
- **Phase 2 — Chess Analysis**: PGN، بازسازی موقعیت‌ها، تحلیل حرکت‌ها، بهترین حرکت، CPL، ذخیره نتایج.
- **Phase 3 — Basic Classification**: Best، Excellent، Good، Inaccuracy، Mistake، Blunder.
- **Phase 4 — Dataset Collection**: جمع‌آوری مجاز، اعتبارسنجی، نسخه‌بندی Dataset.
- **Phase 5 — Machine Learning**: Feature Engineering، Training/Validation/Test، Evaluation، Model Versioning، Inference API.
- **Phase 6 — Advanced Classification**: Brilliant، Great، Miss، Sacrifice، Hybrid Classification، Confidence Scoring.
- **Phase 7 — Frontend**: Dashboard، Chessboard، Move List، Engine Panel، Statistics، Evaluation Chart، Game Review، Responsive.
- **Phase 8 — Optimization**: Cache، Scaling، ML Optimization، Monitoring، Security، Load Testing.

**معیارهای پذیرش نسخه اولیه:**
بارگذاری و بازسازی PGN، تحلیل کامل موقعیت‌ها با Stockfish، محاسبه CPL و Expected Points Loss، طبقه‌بندی حرکت‌ها (قانون‌مند و Hybrid ML)، نمایش تعاملی Game Review در UI (دوزبانه EN/FA، واکنش‌گرا، نمودار ارزیابی و Accuracy)، اجرای غیرهم‌زمان Jobها و ثبت نسخه موتور و مدل در گزارش.
