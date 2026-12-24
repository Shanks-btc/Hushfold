"use client";

import { useEffect, useState } from "react";

/** The contents list beside the docs: stays in view and marks the section you are reading. */
export function DocsNav({ items }: { items: { id: string; label: string }[] }) {
  const [active, setActive] = useState(items[0]?.id ?? "");
  useEffect(() => {
    // The current section is the last one whose heading has scrolled above a line 30% down the window.
    const onScroll = () => {
      const line = window.innerHeight * 0.3;
      let current = items[0]?.id ?? "";
      for (const i of items) {
        const el = document.getElementById(i.id);
        if (el && el.getBoundingClientRect().top <= line) current = i.id;
      }
      setActive(current);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [items]);

  return (
    <nav aria-label="Contents" className="text-sm">
      <p className="mb-3 text-mist">Contents</p>
      <ol className="space-y-0.5">
        {items.map((i) => (
          <li key={i.id}>
            <a
              href={`#${i.id}`}
              aria-current={active === i.id ? "location" : undefined}
              className={`block border-l-2 py-1.5 pl-3 transition-colors duration-200 ${active === i.id ? "border-signal text-white" : "border-transparent text-mist hover:text-fog"}`}
            >
              {i.label}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
