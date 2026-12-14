"use client";

import { useState, useEffect } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { KeyRound, Trash2 } from "lucide-react";

interface AdminUserRow {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: string;
}

const ROLE_LABELS: Record<string, string> = {
  admin: "Адміністратор",
  manager: "Менеджер (лише замовлення)",
};

export default function AdminUsersPage() {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("manager");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = () => {
    fetch("/api/admin/users")
      .then((r) => r.json())
      .then((d) => { if (d.success) setUsers(d.data); })
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const addUser = async () => {
    setError("");
    setMessage("");
    if (!email || !name || !password) { setError("Заповніть email, ім'я і пароль"); return; }

    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, name, password, role }),
    });
    const d = await res.json();
    if (d.success) {
      setMessage(`Користувача ${d.data.email} додано. Вхід: /admin/login`);
      setEmail(""); setName(""); setPassword(""); setRole("manager");
      load();
    } else {
      setError(d.error?.message || "Помилка");
    }
  };

  const changePassword = async (user: AdminUserRow) => {
    const newPassword = window.prompt(`Новий пароль для ${user.email} (щонайменше 8 символів)`);
    if (!newPassword) return;
    setError(""); setMessage("");
    const res = await fetch(`/api/admin/users/${user.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: newPassword }),
    });
    const d = await res.json();
    if (d.success) setMessage(`Пароль для ${user.email} змінено`);
    else setError(d.error?.message || "Помилка");
  };

  const deleteUser = async (user: AdminUserRow) => {
    if (!window.confirm(`Видалити ${user.email}? Доступ буде закрито одразу.`)) return;
    setError(""); setMessage("");
    const res = await fetch(`/api/admin/users/${user.id}`, { method: "DELETE" });
    const d = await res.json();
    if (d.success) { setMessage(`${user.email} видалено`); load(); }
    else setError(d.error?.message || "Помилка");
  };

  if (loading) return <div className="p-8 text-center text-gray-500">Завантаження...</div>;

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Користувачі</h1>

      {error && <div className="mb-4 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>}
      {message && <div className="mb-4 bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-700">{message}</div>}

      <div className="bg-white rounded-xl border p-4 mb-6">
        <h2 className="font-semibold mb-3">Додати користувача</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <Input id="userEmail" label="Email (логін) *" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="off" />
          <Input id="userName" label="Ім'я *" value={name} onChange={(e) => setName(e.target.value)} placeholder="Марина" />
          <Input id="userPassword" label="Пароль * (щонайменше 8 символів)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
          <div>
            <label htmlFor="userRole" className="block text-sm font-medium text-gray-700 mb-1">Роль</label>
            <select id="userRole" value={role} onChange={(e) => setRole(e.target.value)} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm">
              <option value="manager">{ROLE_LABELS.manager}</option>
              <option value="admin">{ROLE_LABELS.admin}</option>
            </select>
          </div>
        </div>
        <p className="mt-3 text-xs text-gray-500">
          Менеджер бачить лише замовлення: список, пошук, статус синхронізації з KeyCRM і повторну відправку.
          Товари, ціни, налаштування й інтеграції йому недоступні.
        </p>
        <Button className="mt-3" onClick={addUser}>Додати</Button>
      </div>

      <div className="bg-white rounded-xl border overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-gray-500">Email</th>
              <th className="text-left px-4 py-3 font-medium text-gray-500">Ім&apos;я</th>
              <th className="text-left px-4 py-3 font-medium text-gray-500">Роль</th>
              <th className="px-4 py-3 w-24"></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-gray-50">
                <td className="px-4 py-3">{u.email}</td>
                <td className="px-4 py-3">{u.name}</td>
                <td className="px-4 py-3">{ROLE_LABELS[u.role] || u.role}</td>
                <td className="px-4 py-3">
                  <div className="flex gap-3 justify-end">
                    <button onClick={() => changePassword(u)} title="Змінити пароль" className="text-gray-400 hover:text-gray-700">
                      <KeyRound className="h-4 w-4" />
                    </button>
                    <button onClick={() => deleteUser(u)} title="Видалити" className="text-red-400 hover:text-red-600">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {users.length === 0 && <div className="p-8 text-center text-gray-500">Користувачів немає</div>}
      </div>
    </div>
  );
}
