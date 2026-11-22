import { db } from "./schema";

/**
 * حساب رصيد عميل واحد مفصلاً حسب كل عملة
 * يرجع كائناً مثل: { YER_NEW: 15000, SAR: 50 }
 */
export async function getCustomerBalancesByCurrency(customerId) {
  const txList = await db.transactions
    .where("customerId")
    .equals(Number(customerId))
    .toArray();

  const balances = {};

  for (const tx of txList) {
    const curr = tx.currency;
    if (!balances[curr]) balances[curr] = 0;

    if (tx.type === "credit") {
      balances[curr] += Number(tx.amount) || 0;
    } else if (tx.type === "payment") {
      balances[curr] -= Number(tx.amount) || 0;
    }
  }

  return balances;
}

/**
 * حساب إجمالي الديون المستحقة في البقالة لكل عملة + تحصيلات اليوم
 */
export async function getStoreOverview(staleDays = 30) {
  const [customers, transactions] = await Promise.all([
    db.customers.toArray(),
    db.transactions.toArray(),
  ]);

  const totalDebtByCurrency = {};
  const todayCollectedByCurrency = {};
  const customerMap = new Map();

  // تجهيز خريطة العملاء
  for (const c of customers) {
    customerMap.set(c.id, {
      ...c,
      balances: {},
      hasAnyDebt: false,
    });
  }

  // بداية اليوم الحالي (00:00:00)
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayTimestamp = startOfToday.getTime();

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

    // تحصيلات اليوم
    const txTime = new Date(tx.createdAt).getTime();
    if (tx.type === "payment" && txTime >= todayTimestamp) {
      todayCollectedByCurrency[curr] = (todayCollectedByCurrency[curr] || 0) + amount;
    }
  }

  // حساب إجمالي الديون والعملاء المتأخرين عن السداد
  const now = Date.now();
  const staleMs = staleDays * 24 * 60 * 60 * 1000;
  const staleCustomers = [];

  for (const customer of customerMap.values()) {
    let customerTotalPositive = 0;

    for (const [curr, bal] of Object.entries(customer.balances)) {
      if (bal > 0) {
        totalDebtByCurrency[curr] = (totalDebtByCurrency[curr] || 0) + bal;
        customerTotalPositive += bal;
      }
    }

    customer.hasAnyDebt = customerTotalPositive > 0;

    // عميل عليه دين ومرّ على آخر سداد أو إنشاء أكثر من المدة المحددة
    const referenceDate = customer.lastPaymentDate
      ? new Date(customer.lastPaymentDate).getTime()
      : new Date(customer.createdAt).getTime();

    if (customer.hasAnyDebt && now - referenceDate >= staleMs) {
      staleCustomers.push(customer);
    }
  }

  return {
    totalDebtByCurrency,
    todayCollectedByCurrency,
    staleCustomers,
    customersWithBalances: Array.from(customerMap.values()),
  };
}