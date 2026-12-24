"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";

/** Запасний спосіб для вбудованих браузерів (Viber тощо), де clipboard API недоступний. */
function copyWithSelection(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);
  const ok = document.execCommand("copy");
  area.remove();
  return ok;
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  const handleCopy = async () => {
    let ok = false;
    try {
      await navigator.clipboard.writeText(value);
      ok = true;
    } catch {
      ok = copyWithSelection(value);
    }
    setStatus(ok ? "copied" : "failed");
    setTimeout(() => setStatus("idle"), 3000);
  };

  return (
    <div className="p-4">
      <div className="text-base text-gray-600">{label}</div>
      <div className="font-semibold break-all select-all mb-2">{value}</div>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={`Скопіювати: ${label}`}
        className="flex items-center justify-center gap-2 w-full min-h-14 rounded-xl bg-gray-100 hover:bg-gray-200 font-semibold"
      >
        {status === "copied" ? <Check className="h-5 w-5 text-green-600" /> : <Copy className="h-5 w-5" />}
        <span aria-live="polite">
          {status === "copied" ? "Скопійовано" : status === "failed" ? "Утримуйте текст, щоб скопіювати" : "Скопіювати"}
        </span>
      </button>
    </div>
  );
}
