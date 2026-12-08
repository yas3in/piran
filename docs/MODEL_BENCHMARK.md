# Piran ML Model Benchmark & Stockfish Comparison

این مستند مشخصات، پارامترها، نتایج بنچمارک و نحوه مقایسه مدل اختصاصی طبقه‌بندی حرکت‌های **پیران** (`piran-gbdt-classifier`) را در برابر مرجع **Stockfish (UCI)** ثبت می‌کند.

---

## ۱. مشخصات و پارامترهای مدل

- **مدل:** `piran-gbdt-classifier` (`HistGradientBoostingClassifier`)
- **اسکیما ویژگی‌ها:** `v1` (۱۸ ویژگی عددی/ساختاری از پوزیشن، حرکت و تحلیل Stockfish)
- **هایپرپارامترها:**
  - `max_iter`: `150`
  - `learning_rate`: `0.08`
  - `max_depth`: `6`
  - `class_weight`: `"balanced"` (برای جبران عدم تعادل کلاس‌های نادر مانند `brilliant` و `miss`)
  - `random_state`: `42`

---

## ۲. دیتاست و روش تقسیم‌بندی (Zero Data Leakage)

- **منبع داده:** بازی‌های واقعی ۷ حساب کاربری Chess.com (`yas3in_official`، `cloud-21`، `mamahoos`، `LilMadow`، `Flawlleessss`، `ahmaddosh`، `SmurfLilmadow`)، تحلیل‌شده با Stockfish (`MultiPV=3`).
- **حجم کل:** `6,279` نیم‌حرکت (Ply)
- **تقسیم‌بندی بر اساس `game_id`:** نیم‌حرکت‌های یک بازی هرگز هم‌زمان در مجموعه آموزش و تست قرار نمی‌گیرند.
- **توزیع کلاس‌ها:**
  `best: 2202` | `good: 1061` | `excellent: 864` | `inaccuracy: 685` | `mistake: 431` | `great: 427` | `brilliant: 258` | `blunder: 254` | `miss: 97`

---

## ۳. نتایج بنچمارک در برابر Stockfish (روی `844` نمونه تست مستقل)

| معیار | مقدار مشاهده‌شده |
|---|---|
| **تطابق دقیق با مرجع Stockfish (Accuracy)** | **95.14%** |
| **Macro F1** | **0.911** |
| **Weighted F1** | **0.948** |
| **Estimated Review Elo (تخمین هم‌ترازی با Stockfish)** | **2497** |

> **نکته شفاف:** شاخص `Estimated Review Elo` میزان هم‌ترازی برچسب‌های مدل با تحلیل مرجع Stockfish را می‌سنجد (`1000 + (0.6 * accuracy + 0.4 * macro_f1) * 1600`) و به معنای قدرت بازی مستقل موتور نیست؛ برای بازی کردن مقابل کاربر، موتور Stockfish به‌صورت مستقیم با `UCI_LimitStrength` / `Skill Level` روی Elo هدف (`800` تا `1900`) کالیبره می‌شود.

### عملکرد به تفکیک کلاس (F1-Score)

- `blunder`: `1.000` (`n=28`)
- `miss`: `1.000` (`n=9`)
- `mistake`: `0.991` (`n=54`)
- `inaccuracy`: `0.990` (`n=98`)
- `excellent`: `0.987` (`n=115`)
- `good`: `0.987` (`n=150`)
- `best`: `0.969` (`n=294`)
- `great`: `0.871` (`n=59`)
- `brilliant`: `0.406` (`n=37`) — *محدودیت شناخته‌شده در `v1`: ویژگی `is_sacrifice` هنوز در `FeatureVector v1` نیست و در `v2` اضافه خواهد شد.*

---

## ۴. مشاهده زنده و بازتولید

- در رابط کاربری، تب **ادمین و بنچمارک (`Admin & Benchmark`)** اطلاعات زنده `GET /api/v1/admin/benchmark` را نمایش می‌دهد.
- برای بازآموزش مدل روی بازی‌های جدید:
  ```bash
  ./scripts/train_ml.sh <chesscom_username>
  ```
