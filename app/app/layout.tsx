import type { Metadata } from "next";
import "./globals.css";
import { WalletProvider } from "@/components/wallet-context";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: "Private Inbox",
  description: "Get paid in USDC on Stellar without putting your balance on display.",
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
