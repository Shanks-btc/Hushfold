import type { Metadata } from "next";
import "./globals.css";
import { WalletProvider } from "@/components/wallet-context";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: "Hushfold: private payments and balances on Stellar",
  description: "Hushfold is a privacy-focused confidential wallet for Stellar: it hides your balances and payment amounts from everyone but you and the people you choose, and its private pool hides who you pay.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProvider>
          <Shell>{children}</Shell>
        </WalletProvider>
      </body>
    </html>
  );
}
