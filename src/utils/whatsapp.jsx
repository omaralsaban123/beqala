import { CURRENCIES } from "@/db/schema";

/**
 * تنسيق الأرقام بشكل واضح
 */
export function formatNumber(num) {
  return Number(num || 0).toLocaleString("en-US");
}

/**
 * تنظيف رقم الجوال وتحويله إلى صيغة دولية مناسبة لرابط واتساب
 * مثال: إذا أدخل المستخدم 771234567 في اليمن، يضيف 967 (يمكن تعديله حسب البلد)
 */
export function normalizePhoneForWhatsapp(phone, defaultCountryCode = "967") {
  if (!phone) return "";
  let digits = String(phone).replace(/\D/g, "");

  // إزالة 00 من البداية إن وجدت
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }

  // إذا كان الرقم محلياً يبدأ بصفر واحد مثل 077...
  if (digits.length === 10 && digits.startsWith("0")) {
    digits = defaultCountryCode + digits.slice(1);
  } else if (digits.length === 9) {
    // أرقام يمنية/سعودية مكونة من 9 أرقام بدون صفر
    digits = defaultCountryCode + digits;
  }

  return digits;
}

/**
 * توليد نص رسالة كشف الحساب ورابط واتساب مباشر
 */
export function buildWhatsappStatementLink({
  storeName = "البقالة",
  customerName = "عميلنا العزيز",
  phone = "",
  balances = {},
  recentTransactions = [],
}) {
  const lines = [];
  lines.push(`السلام عليكم ورحمة الله وبركاته *${customerName}*`);
  lines.push(`كشف حساب مختصر من *${storeName}*:`);
  lines.push("");

  const activeEntries = Object.entries(balances).filter(
    ([, val]) => Number(val) !== 0
  );

  if (activeEntries.length === 0) {
    lines.push("✅ لا يوجد عليكم رصيد مستحق حالياً (الحساب مصفّى).");
  } else {
    lines.push("📌 *الأرصدة المتبقية:*");
    for (const [currCode, amount] of activeEntries) {
      const label = CURRENCIES[currCode]?.label || currCode;
      if (amount > 0) {
        lines.push(`• ${label}: *${formatNumber(amount)}*`);
      } else {
        lines.push(`• ${label}: رصيد فائض لصالحكم *${formatNumber(Math.abs(amount))}*`);
      }
    }
  }

  if (recentTransactions.length > 0) {
    lines.push("");
    lines.push("🕒 *آخر الحركات:*");
    for (const tx of recentTransactions.slice(0, 5)) {
      const sign = tx.type === "credit" ? "دين (+)" : "دفعة (-)";
      const shortCurr = CURRENCIES[tx.currency]?.short || tx.currency;
      const dateStr = new Date(tx.createdAt).toLocaleDateString("ar-EG");
      const desc = tx.itemsSummary ? ` - ${tx.itemsSummary}` : "";
      lines.push(`• [${dateStr}] ${sign}: ${formatNumber(tx.amount)} ${shortCurr}${desc}`);
    }
  }

  lines.push("");
  lines.push("شكراً لتعاملكم وثقتكم بنا 🌸");

  const message = lines.join("\n");
  const cleanPhone = normalizePhoneForWhatsapp(phone);
  const encodedText = encodeURIComponent(message);

  const url = cleanPhone
    ? `https://wa.me/${cleanPhone}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;

  return { url, message };
}