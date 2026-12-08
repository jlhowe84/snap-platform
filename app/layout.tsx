import type { Metadata } from "next";
import { Figtree, Inter } from "next/font/google";
import "./globals.css";
import { cookies } from "next/headers";
import { Toaster } from "@/components/toast";
import { THEME_COOKIE, readTheme } from "@/lib/theme";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
// Headings use Figtree, the free face closest to the SNAP! wordmark.
const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin"],
  weight: ["600", "700", "800"],
});

export const metadata: Metadata = {
  title: { default: "Photo Day Platform", template: "%s · Photo Day Platform" },
  description: "Planning and production for sports photo days.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const theme = readTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html lang="en" data-theme={theme} className={`${inter.variable} ${figtree.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        {children}
        <Toaster />
      </body>
    </html>
  );
}
