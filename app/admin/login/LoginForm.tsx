"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

const LOGIN_TIMEOUT_MS = 20000;

type Status = "idle" | "loading" | "success";

export function LoginForm({ expired }: { expired: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState<Status>("idle");

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (status !== "idle") return;

    // Автозаповнення на телефоні може не оновити стан React — беремо значення прямо з форми
    const form = new FormData(e.currentTarget);
    const emailValue = String(form.get("email") ?? email).trim();
    const passwordValue = String(form.get("password") ?? password);
    if (!emailValue || !passwordValue) {
      setError("Введіть email і пароль.");
      return;
    }

    setStatus("loading");
    setError("");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), LOGIN_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch("/api/admin/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: emailValue, password: passwordValue }),
        credentials: "same-origin",
        cache: "no-store",
        signal: controller.signal,
      });
    } catch {
      setStatus("idle");
      setError(controller.signal.aborted
        ? "Сервер не відповідає. Перевірте інтернет і спробуйте ще раз."
        : "Немає з'єднання з сервером. Перевірте інтернет і спробуйте ще раз.");
      return;
    } finally {
      clearTimeout(timer);
    }

    const data = await res.json().catch(() => null);

    if (res.ok && data?.success) {
      setStatus("success");
      // Повне завантаження сторінки, а не router.push + router.refresh: refresh перезавантажував
      // сторінку входу і міг перебити перехід — форма лишалась на екрані після успішного входу.
      window.location.replace(data.data?.role === "manager" ? "/admin/orders" : "/admin");
      return;
    }

    setStatus("idle");
    if (res.status === 401) setError("Невірний email або пароль.");
    else if (res.status === 400) setError(data?.error?.message || "Введіть email і пароль.");
    else setError(`Не вдалося увійти: помилка сервера (${res.status}). Спробуйте ще раз за хвилину.`);
  };

  const busy = status !== "idle";

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 px-4">
      <div className="w-full max-w-sm">
        <h1 className="text-2xl font-bold text-center mb-6">Адмін-панель</h1>
        <form onSubmit={handleSubmit} className="bg-white rounded-xl shadow-sm border p-6 space-y-4" noValidate>
          {expired && !error && status === "idle" && (
            <div className="text-sm text-yellow-700 bg-yellow-50 border border-yellow-200 p-3 rounded-lg">
              Сесія закінчилась. Будь ласка, увійдіть знову.
            </div>
          )}
          {error && (
            <div role="alert" className="text-sm text-red-600 bg-red-50 border border-red-200 p-3 rounded-lg">{error}</div>
          )}
          {status === "success" && (
            <div role="status" className="text-sm text-green-700 bg-green-50 border border-green-200 p-3 rounded-lg">
              Вхід виконано. Відкриваємо адмінку…
            </div>
          )}
          <Input
            id="email"
            name="email"
            label="Email"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => { setEmail(e.target.value); setError(""); }}
            disabled={busy}
          />
          <Input
            id="password"
            name="password"
            label="Пароль"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => { setPassword(e.target.value); setError(""); }}
            disabled={busy}
          />
          <Button type="submit" loading={busy} className="w-full">
            {status === "loading" ? "Вхід…" : status === "success" ? "Відкриваємо адмінку…" : "Увійти"}
          </Button>
        </form>
      </div>
    </div>
  );
}
