"use client";

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Store,
  Download,
  Upload,
  Calculator,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Save,
} from "lucide-react";
import { db, CURRENCIES, initDefaultSettings } from "@/db/schema";

export default function SettingsPage() {
  const fileInputRef = useRef(null);

  const settings = useLiveQuery(() => db.storeSettings.get("default"), [], null);

  const [form, setForm] = useState({
    storeName: "بقالة البركة",
    storePhone: "",
    activeCurrencies: ["YER_NEW", "SAR"],
    staleDaysThreshold: 30,
  });

  // حاسبة هامش الربح السريعة (مثال: كرتون فيه 24 حبة)
  const [calc, setCalc] = useState({
    packCost: "",
    unitsPerPack: "24",
    marginPercent: "15",
  });

  const [statusMessage, setStatusMessage] = useState(null); // { type: "success" | "error", text: string }
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    initDefaultSettings();
  }, []);

  useEffect(() => {
    if (settings) {
      setForm({
        storeName: settings.storeName || "بقالة البركة",
        storePhone: settings.storePhone || "",
        activeCurrencies: Array.isArray(settings.activeCurrencies) && settings.activeCurrencies.length > 0
          ? settings.activeCurrencies
          : ["YER_NEW", "SAR"],
        staleDaysThreshold: Number(settings.staleDaysThreshold) || 30,
      });
    }
  }, [settings]);

  function toggleCurrency(code) {
    setForm((prev) => {
      const exists = prev.activeCurrencies.includes(code);
      if (exists && prev.activeCurrencies.length === 1) {
        return prev; // إبقاء عملة واحدة نشطة على الأقل
      }
      const next = exists
        ? prev.activeCurrencies.filter((c) => c !== code)
        : [...prev.activeCurrencies, code];
      return { ...prev, activeCurrencies: next };
    });
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    if (!form.storeName.trim()) return;

    setIsBusy(true);
    setStatusMessage(null);
    try {
      await db.storeSettings.put({
        ...(settings || { id: "default" }),
        id: "default",
        storeName: form.storeName.trim(),
        storePhone: form.storePhone.trim(),
        activeCurrencies: form.activeCurrencies,
        staleDaysThreshold: Math.max(1, Number(form.staleDaysThreshold) || 30),
      });
      setStatusMessage({ type: "success", text: "تم حفظ إعدادات البقالة بنجاح." });
    } catch (err) {
      setStatusMessage({ type: "error", text: "تعذر حفظ الإعدادات: " + err.message });
    } finally {
      setIsBusy(false);
    }
  }

  // تصدير نسخة احتياطية كاملة بصيغة JSON
  async function handleExportBackup() {
    setIsBusy(true);
    setStatusMessage(null);
    try {
      const [
        customers,
        transactions,
        shortages,
        expiryItems,
        suppliersDebts,
        storeSettings,
      ] = await Promise.all([
        db.customers.toArray(),
        db.transactions.toArray(),
        db.shortages.toArray(),
        db.expiryItems.toArray(),
        db.suppliersDebts.toArray(),
        db.storeSettings.toArray(),
      ]);

      const payload = {
        app: "BaqalaSmartLedgerDB",
        version: 1,
        exportedAt: new Date().toISOString(),
        data: {
          customers,
          transactions,
          shortages,
          expiryItems,
          suppliersDebts,
          storeSettings,
        },
      };

      const jsonStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonStr], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);

      const datePart = new Date().toISOString().slice(0, 10);
      const safeStore = (form.storeName || "baqala").replace(/[^\w\u0600-\u06FF-]+/g, "_");
      const filename = `backup-${safeStore}-${datePart}.json`;

      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);

      const nowIso = new Date().toISOString();
      await db.storeSettings.update("default", { lastBackupAt: nowIso });

      setStatusMessage({
        type: "success",
        text: `تم تحميل النسخة الاحتياطية (${filename}). احتفظ بها في مكان آمن أو أرسلها لواتساب/تيليجرام.`,
      });
    } catch (err) {
      setStatusMessage({ type: "error", text: "فشل تصدير النسخة الاحتياطية: " + err.message });
    } finally {
      setIsBusy(false);
    }
  }

  // استعادة نسخة احتياطية من ملف JSON
  async function handleImportBackup(e) {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsBusy(true);
    setStatusMessage(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const data = parsed?.data || parsed;

      if (!data || !Array.isArray(data.customers) || !Array.isArray(data.transactions)) {
        throw new Error("ملف النسخة الاحتياطية غير صالح أو ناقص.");
      }

      await db.transaction(
        "rw",
        [
          db.customers,
          db.transactions,
          db.shortages,
          db.expiryItems,
          db.suppliersDebts,
          db.storeSettings,
        ],
        async () => {
          await Promise.all([
            db.customers.clear(),
            db.transactions.clear(),
            db.shortages.clear(),
            db.expiryItems.clear(),
            db.suppliersDebts.clear(),
            db.storeSettings.clear(),
          ]);

          if (data.customers.length) await db.customers.bulkAdd(data.customers);
          if (data.transactions.length) await db.transactions.bulkAdd(data.transactions);
          if (Array.isArray(data.shortages) && data.shortages.length) {
            await db.shortages.bulkAdd(data.shortages);
          }
          if (Array.isArray(data.expiryItems) && data.expiryItems.length) {
            await db.expiryItems.bulkAdd(data.expiryItems);
          }
          if (Array.isArray(data.suppliersDebts) && data.suppliersDebts.length) {
            await db.suppliersDebts.bulkAdd(data.suppliersDebts);
          }
          if (Array.isArray(data.storeSettings) && data.storeSettings.length) {
            await db.storeSettings.bulkPut(data.storeSettings[0]);
          } else {
            await initDefaultSettings();
          }
        }
      );

      setStatusMessage({
        type: "success",
        text: "تمت استعادة البيانات بنجاح وتحديث السجلات المحلية.",
      });
    } catch (err) {
      setStatusMessage({ type: "error", text: "تعذر استعادة النسخة: " + err.message });
    } finally {
      setIsBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // حساب تكلفة الحبة وسعر البيع المقترح
  const packCostNum = Number(calc.packCost) || 0;
  const unitsNum = Math.max(1, Number(calc.unitsPerPack) || 1);
  const marginNum = Math.max(0, Number(calc.marginPercent) || 0);
  const unitCost = packCostNum > 0 ? packCostNum / unitsNum : 0;
  const suggestedSellPrice = unitCost * (1 + marginNum / 100);

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 space-y-6">
      {/* الرأس */}
      <header className="flex flex-wrap items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">
              الإعدادات، النسخ الاحتياطي، وحاسبة الربح
            </h1>
            <p className="text-xs text-slate-500">
              حماية بيانات البقالة وتخصيص العملات والتنبيهات
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/shortages"
            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-bold transition"
          >
            النواقص والصلاحية
          </Link>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition"
          >
            <ArrowRight className="w-4 h-4" />
            الرئيسية
          </Link>
        </div>
      </header>

      {/* رسالة الحالة */}
      {statusMessage && (
        <div
          className={`flex items-center gap-2.5 p-4 rounded-2xl border text-sm font-bold ${
            statusMessage.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          {statusMessage.type === "success" ? (
            <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 1. إعدادات البقالة */}
        <form
          onSubmit={handleSaveSettings}
          className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4"
        >
          <h2 className="text-base font-extrabold text-slate-900">
            بيانات البقالة والعملات
          </h2>

          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-600">اسم البقالة *</label>
            <input
              type="text"
              required
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-600">رقم التواصل (اختياري)</label>
            <input
              type="tel"
              value={form.storePhone}
              onChange={(e) => setForm({ ...form, storePhone: e.target.value })}
              placeholder="مثال: 771234567"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold text-slate-600">
              تنبيه الدين الراكد بعد (أيام بدون سداد)
            </label>
            <input
              type="number"
              min="1"
              max="365"
              value={form.staleDaysThreshold}
              onChange={(e) =>
                setForm({ ...form, staleDaysThreshold: e.target.value })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-600">
              العملات المفعّلة في البقالة
            </span>
            <div className="flex flex-wrap gap-2">
              {Object.values(CURRENCIES).map((curr) => {
                const active = form.activeCurrencies.includes(curr.code);
                return (
                  <button
                    key={curr.code}
                    type="button"
                    onClick={() => toggleCurrency(curr.code)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      active
                        ? "bg-emerald-600 text-white border-emerald-600"
                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                    }`}
                  >
                    {curr.label}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={isBusy}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-bold transition cursor-pointer"
          >
            <Save className="w-4 h-4" />
            حفظ الإعدادات
          </button>
        </form>

        {/* العمود الثاني: النسخ الاحتياطي + حاسبة الربح */}
        <div className="space-y-6">
          {/* 2. النسخ الاحتياطي والاستعادة */}
          <section className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                النسخ الاحتياطي والاستعادة
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                احفظ نسخة كاملة من العملاء والديون والنواقص كملف JSON، واستعدها في أي وقت.
              </p>
            </div>

            {settings?.lastBackupAt && (
              <p className="text-xs text-emerald-700 font-bold bg-emerald-50 px-3 py-2 rounded-xl">
                آخر تصدير للنسخة الاحتياطية:{" "}
                {new Date(settings.lastBackupAt).toLocaleString("ar-EG")}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                disabled={isBusy}
                onClick={handleExportBackup}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold transition cursor-pointer"
              >
                <Download className="w-4 h-4" />
                تصدير نسخة JSON
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-sm font-bold transition cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                استعادة نسخة
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportBackup}
                className="hidden"
              />
            </div>
          </section>

          {/* 3. حاسبة هامش الربح السريعة */}
          <section className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-2">
              <Calculator className="w-5 h-5 text-emerald-600" />
              <h2 className="text-base font-extrabold text-slate-900">
                حاسبة هامش الربح السريعة
              </h2>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600">سعر الكرتون</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={calc.packCost}
                  onChange={(e) => setCalc({ ...calc, packCost: e.target.value })}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600">عدد الحبات</label>
                <input
                  type="number"
                  min="1"
                  value={calc.unitsPerPack}
                  onChange={(e) => setCalc({ ...calc, unitsPerPack: e.target.value })}
                  placeholder="24"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600">نسبة الربح %</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={calc.marginPercent}
                  onChange={(e) => setCalc({ ...calc, marginPercent: e.target.value })}
                  placeholder="15"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <span className="block text-xs text-slate-500">تكلفة الحبة الواحدة</span>
                <span className="text-base font-extrabold text-slate-900">
                  {unitCost > 0 ? unitCost.toFixed(2) : "0"}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="block text-xs text-emerald-700">سعر البيع المقترح</span>
                <span className="text-base font-extrabold text-emerald-800">
                  {suggestedSellPrice > 0 ? suggestedSellPrice.toFixed(2) : "0"}
                </span>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}