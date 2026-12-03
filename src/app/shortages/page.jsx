"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  PackageX,
  ClockAlert,
  Truck,
  Plus,
  Send,
  Trash2,
  CheckCircle2,
  ArrowRight,
  Store,
} from "lucide-react";
import { db, CURRENCIES } from "@/db/schema";
import { formatNumber } from "@/utils/whatsapp";

const SHORTAGE_STATUS = {
  urgent: {
    label: "منتهي / عاجل",
    badge: "bg-rose-100 text-rose-800 border-rose-200",
    card: "bg-rose-50/50 border-rose-200",
  },
  low: {
    label: "قليل",
    badge: "bg-amber-100 text-amber-800 border-amber-200",
    card: "bg-amber-50/40 border-amber-200",
  },
  ordered: {
    label: "تم الطلب",
    badge: "bg-emerald-100 text-emerald-800 border-emerald-200",
    card: "bg-emerald-50/40 border-emerald-200",
  },
};

function getDaysRemaining(expiryDateStr) {
  if (!expiryDateStr) return null;
  const target = new Date(expiryDateStr);
  target.setHours(23, 59, 59, 999);
  const diffMs = target.getTime() - Date.now();
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export default function ShortagesPage() {
  const [activeTab, setActiveTab] = useState("shortages"); // "shortages" | "expiry" | "suppliers"

  // نموذج إضافة صنف ناقص
  const [shortageForm, setShortageForm] = useState({
    productName: "",
    suggestedQty: "",
    supplierName: "",
    status: "urgent",
  });

  // نموذج إضافة صنف لمتابعة الصلاحية
  const [expiryForm, setExpiryForm] = useState({
    productName: "",
    quantity: "1",
    expiryDate: "",
    alertDaysBefore: "14",
  });

  // نموذج إضافة التزام لمورد
  const [supplierForm, setSupplierForm] = useState({
    supplierName: "",
    currency: "YER_NEW",
    totalAmount: "",
    dueDate: "",
  });

  const settings = useLiveQuery(() => db.storeSettings.get("default"), [], {
    storeName: "بقالة البركة",
    activeCurrencies: ["YER_NEW", "SAR"],
  });

  const shortages = useLiveQuery(
    () => db.shortages.orderBy("createdAt").reverse().toArray(),
    [],
    []
  );

  const expiryItems = useLiveQuery(
    () => db.expiryItems.orderBy("expiryDate").toArray(),
    [],
    []
  );

  const suppliersDebts = useLiveQuery(
    () => db.suppliersDebts.orderBy("dueDate").toArray(),
    [],
    []
  );

  // إحصائيات سريعة للأقسام الثلاثة
  const stats = useMemo(() => {
    const urgentShortages = shortages.filter((s) => s.status !== "ordered").length;

    const expiringSoonCount = expiryItems.filter((item) => {
      if (item.status !== "active") return false;
      const days = getDaysRemaining(item.expiryDate);
      const threshold = Number(item.alertDaysBefore) || 14;
      return days !== null && days <= threshold;
    }).length;

    const openSupplierDebts = suppliersDebts.filter(
      (d) => d.status !== "paid"
    ).length;

    return { urgentShortages, expiringSoonCount, openSupplierDebts };
  }, [shortages, expiryItems, suppliersDebts]);

  // إضافة صنف ناقص
  async function handleAddShortage(e) {
    e.preventDefault();
    if (!shortageForm.productName.trim()) return;

    await db.shortages.add({
      productName: shortageForm.productName.trim(),
      suggestedQty: shortageForm.suggestedQty.trim(),
      supplierName: shortageForm.supplierName.trim(),
      status: shortageForm.status,
      createdAt: new Date().toISOString(),
    });

    setShortageForm({
      productName: "",
      suggestedQty: "",
      supplierName: "",
      status: "urgent",
    });
  }

  async function handleChangeShortageStatus(id, status) {
    await db.shortages.update(id, { status });
  }

  async function handleDeleteShortage(id) {
    await db.shortages.delete(id);
  }

  // مشاركة قائمة النواقص عبر واتساب
  function handleShareShortagesWhatsapp() {
    const pendingItems = shortages.filter((s) => s.status !== "ordered");
    if (pendingItems.length === 0) return;

    const lines = [
      `قائمة نواقص وطلبات *${settings?.storeName || "البقالة"}*:`,
      "",
    ];

    pendingItems.forEach((item, idx) => {
      const qtyText = item.suggestedQty ? ` (${item.suggestedQty})` : "";
      const tag = item.status === "urgent" ? " [عاجل]" : "";
      lines.push(`${idx + 1}. ${item.productName}${qtyText}${tag}`);
    });

    const url = `https://wa.me/?text=${encodeURIComponent(lines.join("\n"))}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  // إضافة صنف لمتابعة الصلاحية
  async function handleAddExpiryItem(e) {
    e.preventDefault();
    if (!expiryForm.productName.trim() || !expiryForm.expiryDate) return;

    await db.expiryItems.add({
      productName: expiryForm.productName.trim(),
      quantity: expiryForm.quantity.trim() || "1",
      expiryDate: expiryForm.expiryDate,
      alertDaysBefore: Number(expiryForm.alertDaysBefore) || 14,
      status: "active",
    });

    setExpiryForm({
      productName: "",
      quantity: "1",
      expiryDate: "",
      alertDaysBefore: "14",
    });
  }

  async function handleResolveExpiry(id, status = "resolved") {
    await db.expiryItems.update(id, { status });
  }

  // إضافة التزام لمورد
  async function handleAddSupplierDebt(e) {
    e.preventDefault();
    const total = Number(supplierForm.totalAmount);
    if (!supplierForm.supplierName.trim() || !total || total <= 0) return;

    await db.suppliersDebts.add({
      supplierName: supplierForm.supplierName.trim(),
      currency: supplierForm.currency,
      totalAmount: total,
      paidAmount: 0,
      dueDate: supplierForm.dueDate || "",
      status: "open",
    });

    setSupplierForm({
      supplierName: "",
      currency: settings?.activeCurrencies?.[0] || "YER_NEW",
      totalAmount: "",
      dueDate: "",
    });
  }

  async function handleMarkSupplierPaid(debt) {
    await db.suppliersDebts.update(debt.id, {
      paidAmount: debt.totalAmount,
      status: "paid",
    });
  }

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-6 space-y-5">
      {/* الرأس والعودة للرئيسية */}
      <header className="flex flex-wrap items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">
              النواقص، الصلاحية، والموردون
            </h1>
            <p className="text-xs text-slate-500">
              {settings?.storeName || "بقالة البركة"} • تنظيم المخزون والالتزامات
            </p>
          </div>
        </div>

        <Link
          href="/"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-bold transition"
        >
          <ArrowRight className="w-4 h-4" />
          لوحة الديون والعملاء
        </Link>
      </header>

      {/* مربعات الأقسام الثلاثة */}
      <nav
        aria-label="أقسام المخزون والموردين"
        className="grid grid-cols-3 gap-3"
      >
        <button
          type="button"
          onClick={() => setActiveTab("shortages")}
          className={`rounded-2xl p-3.5 sm:p-4 border-2 flex flex-col items-center justify-center text-center gap-1.5 transition cursor-pointer shadow-xs ${
            activeTab === "shortages"
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <PackageX className="w-5 h-5" />
          <span className="text-xs sm:text-sm font-extrabold">النواقص</span>
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
              activeTab === "shortages"
                ? "bg-rose-500 text-white"
                : "bg-rose-50 text-rose-700"
            }`}
          >
            {stats.urgentShortages}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("expiry")}
          className={`rounded-2xl p-3.5 sm:p-4 border-2 flex flex-col items-center justify-center text-center gap-1.5 transition cursor-pointer shadow-xs ${
            activeTab === "expiry"
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <ClockAlert className="w-5 h-5" />
          <span className="text-xs sm:text-sm font-extrabold">الصلاحية</span>
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
              activeTab === "expiry"
                ? "bg-amber-500 text-white"
                : "bg-amber-50 text-amber-800"
            }`}
          >
            {stats.expiringSoonCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("suppliers")}
          className={`rounded-2xl p-3.5 sm:p-4 border-2 flex flex-col items-center justify-center text-center gap-1.5 transition cursor-pointer shadow-xs ${
            activeTab === "suppliers"
              ? "bg-slate-900 text-white border-slate-900"
              : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
          }`}
        >
          <Truck className="w-5 h-5" />
          <span className="text-xs sm:text-sm font-extrabold">الموردون</span>
          <span
            className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
              activeTab === "suppliers"
                ? "bg-sky-500 text-white"
                : "bg-sky-50 text-sky-700"
            }`}
          >
            {stats.openSupplierDebts}
          </span>
        </button>
      </nav>

      {/* القسم 1: النواقص والمشتريات */}
      {activeTab === "shortages" && (
        <section className="space-y-4">
          <form
            onSubmit={handleAddShortage}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-4 gap-3"
          >
            <input
              type="text"
              required
              value={shortageForm.productName}
              onChange={(e) =>
                setShortageForm({ ...shortageForm, productName: e.target.value })
              }
              placeholder="اسم الصنف الناقص (مثال: زيت طبخ)"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm sm:col-span-2"
            />
            <input
              type="text"
              value={shortageForm.suggestedQty}
              onChange={(e) =>
                setShortageForm({ ...shortageForm, suggestedQty: e.target.value })
              }
              placeholder="الكمية (مثال: 3 كراتين)"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              إضافة للقائمة
            </button>
          </form>

          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-slate-900">
                قائمة النواقص ({shortages.length})
              </h2>
              {shortages.some((s) => s.status !== "ordered") && (
                <button
                  type="button"
                  onClick={handleShareShortagesWhatsapp}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  إرسال النواقص واتساب
                </button>
              )}
            </div>

            {shortages.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">
                لا توجد نواقص مسجلة حالياً.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                {shortages.map((item) => {
                  const st =
                    SHORTAGE_STATUS[item.status] || SHORTAGE_STATUS.low;
                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border-2 p-4 flex flex-col justify-between gap-3 shadow-xs transition ${st.card}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-[11px] px-2.5 py-0.5 rounded-full border font-bold ${st.badge}`}
                          >
                            {st.label}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDeleteShortage(item.id)}
                            className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="حذف الصنف"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <p className="text-base font-extrabold text-slate-900">
                          {item.productName}
                        </p>

                        {item.suggestedQty && (
                          <p className="text-xs font-medium text-slate-600">
                            الكمية: {item.suggestedQty}
                          </p>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-200/70">
                        <select
                          value={item.status}
                          onChange={(e) =>
                            handleChangeShortageStatus(item.id, e.target.value)
                          }
                          className="w-full text-xs px-2.5 py-2 rounded-xl border border-slate-200 bg-white font-bold cursor-pointer"
                        >
                          <option value="urgent">منتهي / عاجل</option>
                          <option value="low">قليل</option>
                          <option value="ordered">تم الطلب</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* القسم 2: تنبيهات انتهاء الصلاحية */}
      {activeTab === "expiry" && (
        <section className="space-y-4">
          <form
            onSubmit={handleAddExpiryItem}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-4 gap-3"
          >
            <input
              type="text"
              required
              value={expiryForm.productName}
              onChange={(e) =>
                setExpiryForm({ ...expiryForm, productName: e.target.value })
              }
              placeholder="اسم الصنف (مثال: حليب أطفال / عصائر)"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <input
              type="text"
              value={expiryForm.quantity}
              onChange={(e) =>
                setExpiryForm({ ...expiryForm, quantity: e.target.value })
              }
              placeholder="الكمية (مثال: 6 حبات)"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <input
              type="date"
              required
              value={expiryForm.expiryDate}
              onChange={(e) =>
                setExpiryForm({ ...expiryForm, expiryDate: e.target.value })
              }
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              تسجيل تنبيه
            </button>
          </form>

          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">
              متابعة تواريخ الصلاحية
            </h2>

            {expiryItems.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">
                لا توجد أصناف مسجلة لمتابعة الصلاحية.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                {expiryItems.map((item) => {
                  const daysLeft = getDaysRemaining(item.expiryDate);
                  const isExpired = daysLeft !== null && daysLeft < 0;
                  const isNear =
                    daysLeft !== null &&
                    daysLeft >= 0 &&
                    daysLeft <= (item.alertDaysBefore || 14);

                  const cardTone =
                    item.status === "resolved"
                      ? "bg-emerald-50/40 border-emerald-200"
                      : isExpired
                        ? "bg-rose-50/50 border-rose-200"
                        : isNear
                          ? "bg-amber-50/50 border-amber-200"
                          : "bg-slate-50/50 border-slate-200";

                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border-2 p-4 flex flex-col justify-between gap-3 shadow-xs transition ${cardTone}`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-base font-extrabold text-slate-900">
                            {item.productName}
                          </span>
                          {item.status === "resolved" ? (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                              تمت المعالجة
                            </span>
                          ) : isExpired ? (
                            <span className="text-[11px] px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold">
                              منتهي!
                            </span>
                          ) : (
                            <span
                              className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                                isNear
                                  ? "bg-amber-100 text-amber-800"
                                  : "bg-slate-200/70 text-slate-700"
                              }`}
                            >
                              {daysLeft} يوم
                            </span>
                          )}
                        </div>

                        <p className="text-xs text-slate-600">
                          الكمية: {item.quantity}
                        </p>
                        <p className="text-xs text-slate-500">
                          الانتهاء: {item.expiryDate}
                        </p>
                      </div>

                      {item.status !== "resolved" && (
                        <div className="pt-2 border-t border-slate-200/70">
                          <button
                            type="button"
                            onClick={() =>
                              handleResolveExpiry(item.id, "resolved")
                            }
                            className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            تم التصرف / الإرجاع
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* القسم 3: التزامات الموردين والشركات */}
      {activeTab === "suppliers" && (
        <section className="space-y-4">
          <form
            onSubmit={handleAddSupplierDebt}
            className="bg-white p-4 rounded-2xl border border-slate-200 shadow-xs grid grid-cols-1 sm:grid-cols-5 gap-3"
          >
            <input
              type="text"
              required
              value={supplierForm.supplierName}
              onChange={(e) =>
                setSupplierForm({
                  ...supplierForm,
                  supplierName: e.target.value,
                })
              }
              placeholder="اسم الشركة أو الموزع"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm sm:col-span-2"
            />
            <select
              value={supplierForm.currency}
              onChange={(e) =>
                setSupplierForm({ ...supplierForm, currency: e.target.value })
              }
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
            >
              {Object.values(CURRENCIES).map((curr) => (
                <option key={curr.code} value={curr.code}>
                  {curr.short}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="any"
              min="0.01"
              required
              value={supplierForm.totalAmount}
              onChange={(e) =>
                setSupplierForm({ ...supplierForm, totalAmount: e.target.value })
              }
              placeholder="المبلغ المستحق"
              className="px-3 py-2 rounded-xl border border-slate-200 text-sm"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              إضافة فاتورة
            </button>
          </form>

          <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
            <h2 className="text-base font-extrabold text-slate-900">
              فواتير الموردين المستحقة
            </h2>

            {suppliersDebts.length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">
                لا توجد التزامات مسجلة للموردين حالياً.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5">
                {suppliersDebts.map((debt) => {
                  const remaining =
                    Number(debt.totalAmount || 0) - Number(debt.paidAmount || 0);
                  const isPaid = debt.status === "paid";

                  return (
                    <div
                      key={debt.id}
                      className={`rounded-2xl border-2 p-4 flex flex-col justify-between gap-3 shadow-xs transition ${
                        isPaid
                          ? "bg-emerald-50/40 border-emerald-200"
                          : "bg-white border-slate-200"
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-base font-extrabold text-slate-900">
                            {debt.supplierName}
                          </p>
                          <span
                            className={`text-[11px] px-2 py-0.5 rounded-full font-bold ${
                              isPaid
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-rose-100 text-rose-700"
                            }`}
                          >
                            {isPaid ? "مسددة" : "مستحقة"}
                          </span>
                        </div>

                        <p className="text-sm font-extrabold text-rose-600">
                          المتبقي: {formatNumber(remaining)}{" "}
                          <span className="text-xs">
                            {CURRENCIES[debt.currency]?.short}
                          </span>
                        </p>
                      </div>

                      {!isPaid && (
                        <div className="pt-2 border-t border-slate-200/70">
                          <button
                            type="button"
                            onClick={() => handleMarkSupplierPaid(debt)}
                            className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition cursor-pointer"
                          >
                            تأكيد السداد بالكامل
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  );
}