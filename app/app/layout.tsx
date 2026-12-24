import type { Metadata } from "next";
import "./globals.css";
import { WalletProvider } from "@/components/wallet-context";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: "Hushfold: private payments and balances on Stellar",
  description: "Hushfold is a confidential wallet for Stellar: it hides your balances and payment amounts from everyone except you and your accountant.",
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
