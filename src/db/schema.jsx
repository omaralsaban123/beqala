import Dexie from "dexie";

export const db = new Dexie("BaqalaSmartLedgerDB");

// تعريف الجداول والفهارس
db.version(1).stores({
  // العملاء: id تلقائي، فهرسة الاسم ورقم الجوال وتاريخ آخر سداد
  customers: "++id, name, phone, lastPaymentDate, createdAt",

  // حركات الديون والدفعات: type ("credit" | "payment")، currency ("YER_NEW" | "YER_OLD" | "SAR" | "USD")
  transactions: "++id, customerId, type, currency, amount, createdAt",

  // قائمة النواقص والمشتريات: status ("urgent" | "low" | "ordered")
  shortages: "++id, productName, status, createdAt",

  // تنبيهات الصلاحية: status ("active" | "discounted" | "returned" | "resolved")
  expiryItems: "++id, productName, expiryDate, status",

  // التزامات البقالة للموردين: status ("open" | "partial" | "paid")
  suppliersDebts: "++id, supplierName, currency, dueDate, status",

  // إعدادات البقالة والأمان والنسخ الاحتياطي
  storeSettings: "id",
});

// العملات المدعومة وتسمياتها العربية
export const CURRENCIES = {
  YER_NEW: { code: "YER_NEW", label: "ريال يمني (جديد)", short: "ر.ي" },
  YER_OLD: { code: "YER_OLD", label: "ريال يمني (قديم)", short: "ر.ي قديم" },
  SAR: { code: "SAR", label: "ريال سعودي", short: "ر.س" },
  USD: { code: "USD", label: "دولار أمريكي", short: "$" },
};

// تهيئة الإعدادات الافتراضية للبقالة إذا لم تكن موجودة
export async function initDefaultSettings() {
  const existing = await db.storeSettings.get("default");
  if (!existing) {
    await db.storeSettings.put({
      id: "default",
      storeName: "بقالة البركة",
      storePhone: "",
      activeCurrencies: ["YER_NEW", "SAR"],
      staleDaysThreshold: 30, // عدد الأيام لاعتبار الدين راكداً
      cashierPin: "", // رمز PIN اختياري لوضع الكاشير
      lastBackupAt: null,
    });
  }
}