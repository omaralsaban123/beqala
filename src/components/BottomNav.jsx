"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wallet, PackageX, Settings } from "lucide-react";

const NAV_ITEMS = [
  {
    href: "/",
    label: "الديون والعملاء",
    icon: Wallet,
  },
  {
    href: "/shortages",
    label: "النواقص والصلاحية",
    icon: PackageX,
  },
  {
    href: "/settings",
    label: "الإعدادات والنسخ",
    icon: Settings,
  },
];

export default function BottomNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="التنقل الرئيسي"
      className="fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-lg"
    >
      <div className="max-w-5xl mx-auto px-2 py-1.5 grid grid-cols-3 gap-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.href === "/"
              ? pathname === "/"
              : pathname.startsWith(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center py-2 px-2 rounded-xl text-xs font-extrabold transition ${
                isActive
                  ? "bg-emerald-50 text-emerald-700"
                  : "text-slate-500 hover:text-slate-800 hover:bg-slate-50"
              }`}
            >
              <Icon
                className={`w-5 h-5 mb-1 ${
                  isActive ? "text-emerald-600" : "text-slate-400"
                }`}
              />
              <span className="truncate max-w-full">{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}