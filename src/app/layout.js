import { Almarai } from "next/font/google";
import "./globals.css";
import BottomNav from "@/components/BottomNav";

const almarai = Almarai({
  subsets: ["arabic"],
  weight: ["400", "700", "800"],
  variable: "--font-almarai",
});

export const metadata = {
  title: "دفتر البقالة الذكي",
  description: "إدارة الديون، النواقص، الصلاحية، والموردين بدون إنترنت",
  manifest: "/manifest.json",
};

export const viewport = {
  themeColor: "#059669",
};

export default function RootLayout({ children }) {
  return (
    <html lang="ar" dir="rtl" className={`${almarai.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col font-sans bg-slate-50 text-slate-900 pb-24">
        {children}
        <BottomNav />
      </body>
    </html>
  );
}