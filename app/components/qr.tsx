"use client";

import { useEffect, useState } from "react";

/** A QR code for a link, drawn in this browser (nothing is sent anywhere). */
export function QR({ text, label, size = 176 }: { text: string; label: string; size?: number }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let live = true;
    void import("qrcode").then((q) =>
      q.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#0B0C0E", light: "#EDEAE3" } }).then((s) => live && setSvg(s)),
    );
    return () => {
      live = false;
    };
  }, [text]);
  return (
    <div
      role="img"
      aria-label={label}
      className="overflow-hidden rounded-xl bg-paper p-1"
      style={{ width: size, height: size }}
      // The SVG comes from the qrcode library, built from `text` only.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
