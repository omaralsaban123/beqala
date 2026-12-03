"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Wallet,
  TrendingUp,
  UserPlus,
  PlusCircle,
  MinusCircle,
  Send,
  AlertTriangle,
  Search,
  Store,
  History,
  PackageCheck,
  Settings,
  X,
} from "lucide-react";
import { db, CURRENCIES, initDefaultSettings } from "@/db/schema";
import { buildWhatsappStatementLink, formatNumber } from "@/utils/whatsapp";

export default function HomePage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState("all"); // "all" | "debtors" | "stale"

  // حساب بداية اليوم والوقت الحالي داخل المتصفح لتجنب خطأ prerender في Next.js
  const [timeBounds, setTimeBounds] = useState({
    todayTimestamp: null,
    nowTimestamp: null,
  });

  // نافذة إضافة عميل جديد
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [customerForm, setCustomerForm] = useState({
    name: "",
    phone: "",
    notes: "",
  });

  // نافذة تسجيل دين أو دفعة
  const [txModal, setTxModal] = useState({
    open: false,
    type: "credit", // "credit" | "payment"
    customerId: "",
    currency: "YER_NEW",
    amount: "",
    itemsSummary: "",
  });

  // نافذة كشف حساب وسجل عميل محدد
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);

  useEffect(() => {
    initDefaultSettings();

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    setTimeBounds({
      todayTimestamp: startOfToday.getTime(),
      nowTimestamp: Date.now(),
    });
  }, []);

  // استعلامات حية من قاعدة البيانات المحلية (Dexie)
  const settings = useLiveQuery(() => db.storeSettings.get("default"), [], {
    storeName: "بقالة البركة",
    activeCurrencies: ["YER_NEW", "SAR"],
    staleDaysThreshold: 30,
  });

  const customers = useLiveQuery(() => db.customers.toArray(), [], []);
  const transactions = useLiveQuery(() => db.transactions.toArray(), [], []);

  // حساب الأرصدة حسب كل عملة، تحصيلات اليوم، والعملاء المتأخرين
  const ledgerStats = useMemo(() => {
    const totalDebtByCurrency = {};
    const todayCollectedByCurrency = {};
    const customerMap = new Map();

    for (const customer of customers) {
      customerMap.set(customer.id, {
        ...customer,
        balances: {},
        hasAnyDebt: false,
        isStale: false,
      });
    }

    for (const tx of transactions) {
      const amount = Number(tx.amount) || 0;
      const curr = tx.currency;
      const customer = customerMap.get(tx.customerId);

      if (customer) {
        if (!customer.balances[curr]) customer.balances[curr] = 0;
        if (tx.type === "credit") {
          customer.balances[curr] += amount;
        } else if (tx.type === "payment") {
          customer.balances[curr] -= amount;
        }
      }

      const txTime = new Date(tx.createdAt).getTime();
      if (
        tx.type === "payment" &&
        timeBounds.todayTimestamp !== null &&
        txTime >= timeBounds.todayTimestamp
      ) {
        todayCollectedByCurrency[curr] =
          (todayCollectedByCurrency[curr] || 0) + amount;
      }
    }

    const staleDays = settings?.staleDaysThreshold || 30;
    const staleMs = staleDays * 24 * 60 * 60 * 1000;
    const now = timeBounds.nowTimestamp;
    const staleCustomers = [];

    for (const customer of customerMap.values()) {
      let hasPositiveBalance = false;

      for (const [curr, bal] of Object.entries(customer.balances)) {
        if (bal > 0) {
          hasPositiveBalance = true;
          totalDebtByCurrency[curr] = (totalDebtByCurrency[curr] || 0) + bal;
        }
      }

      customer.hasAnyDebt = hasPositiveBalance;

      const refTime = customer.lastPaymentDate
        ? new Date(customer.lastPaymentDate).getTime()
        : new Date(customer.createdAt).getTime();

      if (hasPositiveBalance && now !== null && now - refTime >= staleMs) {
        customer.isStale = true;
        staleCustomers.push(customer);
      }
    }

    return {
      totalDebtByCurrency,
      todayCollectedByCurrency,
      staleCustomers,
      customersWithBalances: Array.from(customerMap.values()),
    };
  }, [customers, transactions, settings, timeBounds]);

  // تصفية العملاء حسب البحث والفلتر
  const filteredCustomers = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return ledgerStats.customersWithBalances.filter((customer) => {
      if (filterMode === "debtors" && !customer.hasAnyDebt) return false;
      if (filterMode === "stale" && !customer.isStale) return false;

      if (!query) return true;
      return (
        customer.name.toLowerCase().includes(query) ||
        (customer.phone && customer.phone.toLowerCase().includes(query))
      );
    });
  }, [ledgerStats.customersWithBalances, searchQuery, filterMode]);

  // تفاصيل العميل المحدد في نافذة الكشف
  const selectedCustomer = useMemo(() => {
    if (!selectedCustomerId) return null;
    const customer = ledgerStats.customersWithBalances.find(
      (c) => c.id === selectedCustomerId
    );
    if (!customer) return null;

    const customerTx = transactions
      .filter((tx) => tx.customerId === selectedCustomerId)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    return { ...customer, transactions: customerTx };
  }, [selectedCustomerId, ledgerStats.customersWithBalances, transactions]);

  // حفظ عميل جديد
  async function handleAddCustomer(e) {
    e.preventDefault();
    if (!customerForm.name.trim()) return;

    const newCustomerId = await db.customers.add({
      name: customerForm.name.trim(),
      phone: customerForm.phone.trim(),
      notes: customerForm.notes.trim(),
      lastPaymentDate: null,
      createdAt: new Date().toISOString(),
    });

    setCustomerForm({ name: "", phone: "", notes: "" });
    setShowCustomerModal(false);
    openTransactionModal("credit", newCustomerId);
  }

  // فتح نافذة تسجيل دين أو دفعة
  function openTransactionModal(type, preselectedCustomerId = "") {
    if (customers.length === 0) {
      setShowCustomerModal(true);
      return;
    }

    const defaultCurrency = settings?.activeCurrencies?.[0] || "YER_NEW";
    const fallbackCustomerId = preselectedCustomerId || customers[0]?.id || "";

    setTxModal({
      open: true,
      type,
      customerId: String(fallbackCustomerId),
      currency: defaultCurrency,
      amount: "",
      itemsSummary: "",
    });
  }

  // حفظ حركة دين أو دفعة
  async function handleSaveTransaction(e) {
    e.preventDefault();
    const numericAmount = Number(txModal.amount);
    if (!txModal.customerId || !numericAmount || numericAmount <= 0) return;

    const customerIdNum = Number(txModal.customerId);
    const nowIso = new Date().toISOString();

    await db.transactions.add({
      customerId: customerIdNum,
      type: txModal.type,
      currency: txModal.currency,
      amount: numericAmount,
      itemsSummary: txModal.itemsSummary.trim(),
      createdBy: "owner",
      createdAt: nowIso,
    });

    if (txModal.type === "payment") {
      await db.customers.update(customerIdNum, { lastPaymentDate: nowIso });
    }

    setTxModal((prev) => ({
      ...prev,
      open: false,
      amount: "",
      itemsSummary: "",
    }));
  }

  // فتح واتساب بكشف حساب العميل
  function handleSendWhatsapp(customer) {
    const recentTx = transactions
      .filter((tx) => tx.customerId === customer.id)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

    const { url } = buildWhatsappStatementLink({
      storeName: settings?.storeName || "البقالة",
      customerName: customer.name,
      phone: customer.phone,
      balances: customer.balances,
      recentTransactions: recentTx,
    });

    window.open(url, "_blank", "noopener,noreferrer");
  }

  const activeTotalDebts = Object.entries(
    ledgerStats.totalDebtByCurrency
  ).filter(([, val]) => val > 0);

  const activeTodayCollections = Object.entries(
    ledgerStats.todayCollectedByCurrency
  ).filter(([, val]) => val > 0);

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-5 space-y-5">
      {/* شريط البقالة العلوي */}
      <header className="flex items-center justify-between gap-3 bg-white px-4 py-3.5 rounded-2xl border border-slate-200 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
            <Store className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">
              {settings?.storeName || "دفتر البقالة الذكي"}
            </h1>
            <p className="text-xs text-slate-500">
              واجهة مربعات سريعة • يعمل بدون إنترنت
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCustomerModal(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold transition cursor-pointer shrink-0"
        >
          <UserPlus className="w-4 h-4" />
          عميل جديد
        </button>
      </header>

      {/* شبكة الـ 6 مربعات المنتظمة */}
      <section
        aria-label="الاختصارات والملخص الرئيسي"
        className="grid grid-cols-2 md:grid-cols-3 gap-3.5 sm:gap-4"
      >
        {/* 1. مربع تسجيل دين جديد */}
        <button
          type="button"
          onClick={() => openTransactionModal("credit")}
          className="aspect-square sm:aspect-auto sm:min-h-[165px] bg-rose-50/80 hover:bg-rose-100/80 border-2 border-rose-200 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2.5 transition cursor-pointer shadow-xs"
        >
          <div className="w-12 h-12 rounded-2xl bg-rose-600 text-white flex items-center justify-center shadow-xs">
            <PlusCircle className="w-6 h-6" />
          </div>
          <span className="text-base sm:text-lg font-extrabold text-rose-950">
            تسجيل دين جديد
          </span>
          <span className="text-xs font-medium text-rose-700">
            إضافة فاتورة آجل لزبون
          </span>
        </button>

        {/* 2. مربع تسجيل دفعة / سداد */}
        <button
          type="button"
          onClick={() => openTransactionModal("payment")}
          className="aspect-square sm:aspect-auto sm:min-h-[165px] bg-emerald-50/80 hover:bg-emerald-100/80 border-2 border-emerald-200 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2.5 transition cursor-pointer shadow-xs"
        >
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
            <MinusCircle className="w-6 h-6" />
          </div>
          <span className="text-base sm:text-lg font-extrabold text-emerald-950">
            تسجيل دفعة
          </span>
          <span className="text-xs font-medium text-emerald-800">
            تحصيل اليوم:{" "}
            {activeTodayCollections.length === 0
              ? "0"
              : activeTodayCollections
                  .map(
                    ([curr, amt]) =>
                      `${formatNumber(amt)} ${CURRENCIES[curr]?.short || curr}`
                  )
                  .join(" • ")}
          </span>
        </button>

        {/* 3. مربع إجمالي الديون والعملاء */}
        <button
          type="button"
          onClick={() =>
            setFilterMode((prev) => (prev === "debtors" ? "all" : "debtors"))
          }
          className="aspect-square sm:aspect-auto sm:min-h-[165px] bg-white hover:bg-slate-50 border-2 border-slate-200 rounded-2xl p-4 flex flex-col items-center justify-between text-center gap-2 transition cursor-pointer shadow-xs"
        >
          <div className="w-full flex items-center justify-between text-xs font-bold text-slate-600">
            <span>إجمالي الديون</span>
            <Wallet className="w-4 h-4 text-rose-600" />
          </div>

          <div className="w-full space-y-1 my-auto">
            {activeTotalDebts.length === 0 ? (
              <p className="text-sm font-extrabold text-emerald-700">
                لا توجد ديون مستحقة
              </p>
            ) : (
              activeTotalDebts.map(([curr, amount]) => (
                <div
                  key={curr}
                  className="flex items-center justify-between text-xs sm:text-sm font-extrabold text-rose-600"
                >
                  <span className="text-[11px] text-slate-500 font-bold">
                    {CURRENCIES[curr]?.short || curr}
                  </span>
                  <span>{formatNumber(amount)}</span>
                </div>
              ))
            )}
          </div>

          <span className="text-[11px] font-bold text-slate-500">
            العملاء: {customers.length}
          </span>
        </button>

        {/* 4. مربع المتأخرون عن السداد */}
        <button
          type="button"
          onClick={() =>
            setFilterMode((prev) => (prev === "stale" ? "all" : "stale"))
          }
          className={`aspect-square sm:aspect-auto sm:min-h-[165px] rounded-2xl p-4 flex flex-col items-center justify-between text-center gap-2 transition cursor-pointer shadow-xs border-2 ${
            filterMode === "stale"
              ? "bg-amber-100/80 border-amber-400"
              : "bg-white hover:bg-amber-50/40 border-slate-200"
          }`}
        >
          <div className="w-full flex items-center justify-between text-xs font-bold text-slate-600">
            <span>المتأخرون</span>
            <AlertTriangle className="w-4 h-4 text-amber-500" />
          </div>

          <div className="my-auto">
            <p className="text-2xl sm:text-3xl font-extrabold text-amber-600">
              {ledgerStats.staleCustomers.length}
            </p>
            <p className="text-[11px] font-bold text-slate-500">
              +{settings?.staleDaysThreshold || 30} يوم
            </p>
          </div>

          <span className="text-[11px] font-bold text-amber-700">
            {filterMode === "stale" ? "عرض الكل" : "تصفية المتأخرين"}
          </span>
        </button>

        {/* 5. مربع النواقص والصلاحية */}
        <Link
          href="/shortages"
          className="aspect-square sm:aspect-auto sm:min-h-[165px] bg-white hover:bg-slate-50 border-2 border-slate-200 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2.5 transition shadow-xs"
        >
          <div className="w-12 h-12 rounded-2xl bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center">
            <PackageCheck className="w-6 h-6" />
          </div>
          <span className="text-base sm:text-lg font-extrabold text-slate-900">
            النواقص والصلاحية
          </span>
          <span className="text-xs text-slate-500">
            طلبات الموردين والسلع
          </span>
        </Link>

        {/* 6. مربع النسخ الاحتياطي والإعدادات */}
        <Link
          href="/settings"
          className="aspect-square sm:aspect-auto sm:min-h-[165px] bg-white hover:bg-slate-50 border-2 border-slate-200 rounded-2xl p-4 flex flex-col items-center justify-center text-center gap-2.5 transition shadow-xs"
        >
          <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-700 border border-slate-200 flex items-center justify-center">
            <Settings className="w-6 h-6" />
          </div>
          <span className="text-base sm:text-lg font-extrabold text-slate-900">
            النسخ والإعدادات
          </span>
          <span className="text-xs text-slate-500">
            حفظ البيانات والعملات
          </span>
        </Link>
      </section>

      {/* قائمة العملاء والأرصدة */}
      <section className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900 ml-2">
              العملاء ({filteredCustomers.length})
            </h2>

            {[
              { id: "all", label: "الكل" },
              { id: "debtors", label: "عليهم رصيد" },
              { id: "stale", label: "متأخرون" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterMode(tab.id)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                  filterMode === tab.id
                    ? "bg-slate-900 text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث بالاسم أو رقم الجوال..."
              className="w-full pr-9 pl-3 py-2 text-sm rounded-xl border border-slate-200 focus:outline-none focus:border-emerald-600"
            />
          </div>
        </div>

        {filteredCustomers.length === 0 ? (
          <div className="text-center py-10 space-y-3">
            <p className="text-sm text-slate-500">
              {customers.length === 0
                ? "لا يوجد عملاء مسجلون بعد. ابدأ بإضافة أول عميل."
                : "لا توجد نتائج مطابقة للبحث أو الفلتر الحالي."}
            </p>
            {customers.length === 0 && (
              <button
                type="button"
                onClick={() => setShowCustomerModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                إضافة أول عميل
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {filteredCustomers.map((customer) => {
              const activeBalances = Object.entries(
                customer.balances || {}
              ).filter(([, val]) => Number(val) !== 0);

              return (
                <div
                  key={customer.id}
                  className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/40 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-extrabold text-slate-900">
                          {customer.name}
                        </span>
                        {customer.isStale && (
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold">
                            متأخر
                          </span>
                        )}
                      </div>
                      {customer.phone && (
                        <span className="text-xs text-slate-500" dir="ltr">
                          {customer.phone}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {activeBalances.length === 0 ? (
                        <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold">
                          الحساب مصفّى
                        </span>
                      ) : (
                        activeBalances.map(([curr, amt]) => (
                          <span
                            key={curr}
                            className={`text-xs px-2.5 py-0.5 rounded-full font-bold ${
                              amt > 0
                                ? "bg-rose-50 text-rose-700"
                                : "bg-sky-50 text-sky-700"
                            }`}
                          >
                            {CURRENCIES[curr]?.short || curr}:{" "}
                            {formatNumber(amt)}
                          </span>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-slate-200/70">
                    <button
                      type="button"
                      onClick={() => openTransactionModal("credit", customer.id)}
                      className="py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-extrabold transition cursor-pointer"
                    >
                      + دين
                    </button>
                    <button
                      type="button"
                      onClick={() => openTransactionModal("payment", customer.id)}
                      className="py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-extrabold transition cursor-pointer"
                    >
                      - دفعة
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedCustomerId(customer.id)}
                      className="inline-flex items-center justify-center gap-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5" />
                      السجل
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendWhatsapp(customer)}
                      className="inline-flex items-center justify-center gap-1 py-2 rounded-xl bg-emerald-600/10 hover:bg-emerald-600/20 text-emerald-800 text-xs font-bold transition cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5 text-emerald-600" />
                      واتساب
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* نافذة إضافة عميل جديد */}
      {showCustomerModal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleAddCustomer}
            className="bg-white w-full max-w-md rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                إضافة عميل جديد
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomerModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-600">
                اسم العميل *
              </label>
              <input
                type="text"
                required
                autoFocus
                value={customerForm.name}
                onChange={(e) =>
                  setCustomerForm({ ...customerForm, name: e.target.value })
                }
                placeholder="مثال: أبو محمد"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-600">
                رقم الجوال (لإرسال كشف واتساب)
              </label>
              <input
                type="tel"
                value={customerForm.phone}
                onChange={(e) =>
                  setCustomerForm({ ...customerForm, phone: e.target.value })
                }
                placeholder="مثال: 771234567"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-600">ملاحظة</label>
              <input
                type="text"
                value={customerForm.notes}
                onChange={(e) =>
                  setCustomerForm({ ...customerForm, notes: e.target.value })
                }
                placeholder="مثال: يسدد نهاية كل شهر"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCustomerModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-sm font-bold cursor-pointer"
              >
                حفظ العميل
              </button>
            </div>
          </form>
        </div>
      )}

      {/* نافذة تسجيل دين جديد أو دفعة */}
      {txModal.open && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveTransaction}
            className="bg-white w-full max-w-md rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">
                {txModal.type === "credit"
                  ? "تسجيل دين جديد (آجل)"
                  : "تسجيل دفعة سداد"}
              </h3>
              <button
                type="button"
                onClick={() =>
                  setTxModal((prev) => ({ ...prev, open: false }))
                }
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-600">
                العميل *
              </label>
              <select
                required
                value={txModal.customerId}
                onChange={(e) =>
                  setTxModal({ ...txModal, customerId: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600">
                  العملة *
                </label>
                <select
                  value={txModal.currency}
                  onChange={(e) =>
                    setTxModal({ ...txModal, currency: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm bg-white"
                >
                  {Object.values(CURRENCIES).map((curr) => (
                    <option key={curr.code} value={curr.code}>
                      {curr.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600">
                  المبلغ *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  required
                  autoFocus
                  value={txModal.amount}
                  onChange={(e) =>
                    setTxModal({ ...txModal, amount: e.target.value })
                  }
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-600">
                بيان / أصناف مختصرة
              </label>
              <input
                type="text"
                value={txModal.itemsSummary}
                onChange={(e) =>
                  setTxModal({ ...txModal, itemsSummary: e.target.value })
                }
                placeholder={
                  txModal.type === "credit"
                    ? "مثال: رز، زيت، حليب"
                    : "مثال: سداد نقدي جزئي"
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() =>
                  setTxModal((prev) => ({ ...prev, open: false }))
                }
                className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-sm font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className={`px-4 py-2 rounded-xl text-white text-sm font-bold cursor-pointer ${
                  txModal.type === "credit"
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-emerald-600 hover:bg-emerald-700"
                }`}
              >
                حفظ العملية
              </button>
            </div>
          </form>
        </div>
      )}

      {/* نافذة سجل العميل وكشف الحساب الموسّع مع المجاميع */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white w-full max-w-3xl rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl max-h-[90vh] flex flex-col border border-slate-200">
            {/* رأس النافذة */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-lg sm:text-xl font-extrabold text-slate-900">
                    سجل حساب: {selectedCustomer.name}
                  </h3>
                  {selectedCustomer.phone && (
                    <span
                      dir="ltr"
                      className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-600 font-bold"
                    >
                      {selectedCustomer.phone}
                    </span>
                  )}
                </div>
                {selectedCustomer.notes && (
                  <p className="text-xs text-slate-500">
                    {selectedCustomer.notes}
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSelectedCustomerId(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                title="إغلاق"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* شريط المجاميع التفصيلية لكل عملة */}
            {(() => {
              const summaryByCurr = {};

              for (const tx of selectedCustomer.transactions) {
                const curr = tx.currency || "YER_NEW";
                if (!summaryByCurr[curr]) {
                  summaryByCurr[curr] = { credit: 0, payment: 0, net: 0 };
                }
                const amt = Number(tx.amount) || 0;
                if (tx.type === "credit") {
                  summaryByCurr[curr].credit += amt;
                  summaryByCurr[curr].net += amt;
                } else {
                  summaryByCurr[curr].payment += amt;
                  summaryByCurr[curr].net -= amt;
                }
              }

              const entries = Object.entries(summaryByCurr);
              if (entries.length === 0) return null;

              return (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {entries.map(([curr, vals]) => {
                    const currInfo = CURRENCIES[curr] || {
                      label: curr,
                      short: curr,
                    };
                    return (
                      <div
                        key={curr}
                        className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-extrabold text-slate-700">
                            {currInfo.label}
                          </span>
                          <span
                            className={`text-xs px-2.5 py-0.5 rounded-full font-extrabold ${
                              vals.net > 0
                                ? "bg-rose-100 text-rose-700"
                                : vals.net < 0
                                  ? "bg-sky-100 text-sky-700"
                                  : "bg-emerald-100 text-emerald-700"
                            }`}
                          >
                            الصافي: {formatNumber(vals.net)} {currInfo.short}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/70 text-xs">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">إجمالي الديون:</span>
                            <span className="font-extrabold text-rose-600">
                              +{formatNumber(vals.credit)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500">إجمالي السداد:</span>
                            <span className="font-extrabold text-emerald-600">
                              -{formatNumber(vals.payment)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}

            {/* قائمة الحركات الزمنية */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 pr-1">
              {selectedCustomer.transactions.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">
                  لا توجد حركات مسجلة لهذا العميل بعد.
                </p>
              ) : (
                selectedCustomer.transactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <p className="text-sm sm:text-base font-bold text-slate-800">
                        {tx.itemsSummary ||
                          (tx.type === "credit" ? "فاتورة آجل" : "دفعة سداد")}
                      </p>
                      <p className="text-xs text-slate-400">
                        {new Date(tx.createdAt).toLocaleString("ar-EG")}
                      </p>
                    </div>
                    <span
                      className={`text-sm sm:text-base font-extrabold whitespace-nowrap ${
                        tx.type === "credit"
                          ? "text-rose-600"
                          : "text-emerald-600"
                      }`}
                    >
                      {tx.type === "credit" ? "+" : "-"}
                      {formatNumber(tx.amount)}{" "}
                      <span className="text-xs">
                        {CURRENCIES[tx.currency]?.short}
                      </span>
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* أزرار الإجراءات السفلية */}
            <div className="flex flex-wrap justify-between items-center gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => handleSendWhatsapp(selectedCustomer)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition cursor-pointer"
              >
                <Send className="w-4 h-4" />
                إرسال الكشف واتساب
              </button>

              <button
                type="button"
                onClick={() => setSelectedCustomerId(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold transition cursor-pointer"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}