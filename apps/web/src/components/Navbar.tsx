"use client";

import Link from "next/link";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";

export function Navbar() {
  return (
    <nav className="border-b border-jam-border bg-jam-surface/80 backdrop-blur sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 h-14 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <Link href="/" className="font-bold text-xl text-jam-primary tracking-tight">
            jam.fun
          </Link>
          <div className="hidden md:flex items-center gap-4 text-sm text-jam-muted">
            <Link href="/" className="hover:text-jam-text transition-colors">
              Explore
            </Link>
            <Link href="/create" className="hover:text-jam-text transition-colors">
              Create
            </Link>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Link
            href="/create"
            className="hidden md:flex btn-primary text-sm py-1.5 px-3"
          >
            + Create Token
          </Link>
          <WalletMultiButton
            style={{
              background: "#161616",
              border: "1px solid #2a2a2a",
              borderRadius: "8px",
              height: "36px",
              fontSize: "13px",
              padding: "0 12px",
            }}
          />
        </div>
      </div>
    </nav>
  );
}
