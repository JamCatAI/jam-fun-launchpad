import type { Metadata } from "next";
import { Geist_Mono } from "next/font/google";
import "./globals.css";
import { WalletProvider } from "@/providers/WalletProvider";
import { Toaster } from "sonner";
import { Navbar } from "@/components/Navbar";

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "jam.fun — Solana Token Launchpad",
  description:
    "Launch and trade Solana tokens on a bonding curve. Fair, transparent, anti-rug.",
  openGraph: {
    title: "jam.fun",
    description: "Launch and trade Solana tokens on a bonding curve.",
    siteName: "jam.fun",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={geistMono.variable}>
      <body className="bg-jam-bg text-jam-text font-mono min-h-screen antialiased">
        <WalletProvider>
          <Navbar />
          <main className="max-w-7xl mx-auto px-4 py-6">{children}</main>
          <Toaster
            theme="dark"
            position="bottom-right"
            toastOptions={{
              style: {
                background: "#161616",
                border: "1px solid #2a2a2a",
                color: "#e5e5e5",
              },
            }}
          />
        </WalletProvider>
      </body>
    </html>
  );
}
