"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MapPin, Star, Pencil, Trash2, AlertTriangle, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { DELIVERY_METHODS } from "@/shared/constants";
import { formatPhoneUA } from "@/shared/phone";
import { joinFullName } from "@/shared/account-rules";
import { PhoneInput, phoneToDigits } from "./PhoneInput";
import { NpPlacePicker, type NpPlace } from "./NpPlacePicker";

export interface SavedAddress {
  id: string;
  label: string | null;
  recipientFirstName: string;
  recipientLastName: string;
  recipientPhone: string;
  deliveryMethod: string;
  cityRef: string;
  cityName: string;
  cityShort: string | null;
  cityArea: string | null;
  warehouseRef: string | null;
  warehouseName: string | null;
  courierAddress: string | null;
  isDefault: boolean;
  warehouseCheck?: "ok" | "missing" | "unknown";
}

interface Defaults { firstName: string; lastName: string; phone: string }

function AddressForm({ address, defaults, onDone, onCancel }: {
  address: SavedAddress | null;
  defaults: Defaults;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState(address?.label || "");
  const [firstName, setFirstName] = useState(address?.recipientFirstName ?? defaults.firstName);
  const [lastName, setLastName] = useState(address?.recipientLastName ?? defaults.lastName);
  const [phone, setPhone] = useState(phoneToDigits(address?.recipientPhone ?? defaults.phone));
  const [deliveryMethod, setDeliveryMethod] = useState(address?.deliveryMethod || "nova_poshta_branch");
  const [place, setPlace] = useState<NpPlace | null>(address ? {
    cityRef: address.cityRef,
    cityName: address.cityName,
    cityShort: address.cityShort || undefined,
    cityArea: address.cityArea || undefined,
    // Зникле відділення треба обрати заново
    warehouseRef: address.warehouseCheck === "missing" ? undefined : address.warehouseRef || undefined,
    warehouseName: address.warehouseCheck === "missing" ? undefined : address.warehouseName || undefined,
  } : null);
  const [courierAddress, setCourierAddress] = useState(address?.courierAddress || "");
  const [isDefault, setIsDefault] = useState(address?.isDefault || false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [generalError, setGeneralError] = useState("");

  const isBranch = deliveryMethod === "nova_poshta_branch";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!firstName.trim()) errs.firstName = "Вкажіть ім'я";
    if (!lastName.trim()) errs.lastName = "Вкажіть прізвище";
    if (phone.length !== 9) errs.phone = "Номер має містити 9 цифр після +380";
    if (!place) errs.city = "Оберіть місто";
    else if (isBranch && !place.warehouseRef) errs.warehouse = "Оберіть відділення";
    if (!isBranch && !courierAddress.trim()) errs.courierAddress = "Вкажіть адресу";
    setErrors(errs);
    if (Object.keys(errs).length > 0 || !place) return;

    setSaving(true);
    setGeneralError("");
    try {
      const res = await fetch(address ? `/api/account/addresses/${address.id}` : "/api/account/addresses", {
        method: address ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim(),
          recipientFirstName: firstName.trim(),
          recipientLastName: lastName.trim(),
          recipientPhone: `+380${phone}`,
          deliveryMethod,
          cityRef: place.cityRef,
          cityName: place.cityName,
          cityShort: place.cityShort,
          cityArea: place.cityArea,
          warehouseRef: isBranch ? place.warehouseRef : undefined,
          warehouseName: isBranch ? place.warehouseName : undefined,
          courierAddress: isBranch ? undefined : courierAddress.trim(),
          isDefault,
        }),
      });
      const data = await res.json();
      if (!data.success) {
        setGeneralError(data.error?.message || "Не вдалося зберегти адресу");
        return;
      }
      onDone();
    } catch {
      setGeneralError("Помилка з'єднання");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-xl border p-5 space-y-4">
      <h2 className="font-semibold">{address ? "Редагувати адресу" : "Нова адреса"}</h2>
      {generalError && <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{generalError}</div>}
      <Input id="addrLabel" label="Назва (необов'язково)" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Дім, Робота, Батьки..." maxLength={50} />
      <div>
        <div className="text-sm font-medium text-gray-700 mb-2">Отримувач</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input id="addrFirstName" label="Ім'я *" value={firstName} onChange={(e) => setFirstName(e.target.value)} error={errors.firstName} maxLength={50} />
          <Input id="addrLastName" label="Прізвище *" value={lastName} onChange={(e) => setLastName(e.target.value)} error={errors.lastName} maxLength={50} />
        </div>
        <div className="mt-3">
          <PhoneInput id="addrPhone" label="Телефон отримувача *" value={phone} onChange={setPhone} error={errors.phone} />
        </div>
      </div>
      <div className="space-y-2">
        {Object.entries(DELIVERY_METHODS).map(([key, text]) => (
          <label key={key} className="flex items-center gap-3 cursor-pointer">
            <input type="radio" name="addrMethod" value={key} checked={deliveryMethod === key} onChange={() => setDeliveryMethod(key)} className="text-green-600" />
            <span className="text-sm">{text}</span>
          </label>
        ))}
      </div>
      <NpPlacePicker value={place} onChange={setPlace} needWarehouse={isBranch} errors={{ city: errors.city, warehouse: errors.warehouse }} />
      {!isBranch && (
        <Input id="addrCourier" label="Адреса (вулиця, будинок, квартира) *" value={courierAddress} onChange={(e) => setCourierAddress(e.target.value)} error={errors.courierAddress} maxLength={500} />
      )}
      <label className="flex items-center gap-2 text-sm cursor-pointer">
        <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="rounded text-green-600" />
        Основна адреса (підставляється при оформленні)
      </label>
      <div className="flex gap-2">
        <Button type="submit" loading={saving}>Зберегти</Button>
        <Button type="button" variant="outline" onClick={onCancel}>Скасувати</Button>
      </div>
    </form>
  );
}

export function AddressBook({ addresses, defaults, maxAddresses }: { addresses: SavedAddress[]; defaults: Defaults; maxAddresses: number }) {
  const router = useRouter();
  const [editing, setEditing] = useState<SavedAddress | "new" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const refresh = () => { setEditing(null); router.refresh(); };

  const action = async (id: string, method: "PATCH" | "DELETE") => {
    if (method === "DELETE" && !confirm("Видалити цю адресу?")) return;
    setBusy(id);
    setError("");
    try {
      const res = await fetch(`/api/account/addresses/${id}`, { method });
      const data = await res.json();
      if (!data.success) setError(data.error?.message || "Помилка");
      else router.refresh();
    } catch {
      setError("Помилка з'єднання");
    } finally {
      setBusy(null);
    }
  };

  if (editing) {
    return <AddressForm address={editing === "new" ? null : editing} defaults={defaults} onDone={refresh} onCancel={() => setEditing(null)} />;
  }

  return (
    <div className="space-y-3">
      {error && <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>}
      {addresses.length === 0 && (
        <div className="text-center py-12 bg-white rounded-xl border">
          <MapPin className="mx-auto h-10 w-10 text-gray-300 mb-3" />
          <p className="text-gray-500 text-sm">Збережених адрес поки немає. Додайте адресу або поставте галочку «Зберегти адресу» при оформленні замовлення.</p>
        </div>
      )}
      {addresses.map((a) => (
        <div key={a.id} className={`bg-white rounded-xl border p-4 ${a.isDefault ? "border-green-300" : ""}`}>
          <div className="flex items-start justify-between gap-3">
            <div className="text-sm space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-gray-900">{a.label || (a.deliveryMethod === "nova_poshta_branch" ? "Відділення Нової Пошти" : "Кур'єр Нової Пошти")}</span>
                {a.isDefault && <span className="text-xs bg-green-50 text-green-700 px-2 py-0.5 rounded-full">Основна</span>}
              </div>
              <div className="text-gray-600">{joinFullName(a.recipientFirstName, a.recipientLastName)}, {formatPhoneUA(a.recipientPhone)}</div>
              <div className="text-gray-600">{a.cityName}</div>
              <div className="text-gray-500">{a.deliveryMethod === "nova_poshta_branch" ? a.warehouseName : a.courierAddress}</div>
              {a.warehouseCheck === "missing" && (
                <div className="flex items-center gap-1 text-orange-700 text-xs mt-1">
                  <AlertTriangle className="h-3.5 w-3.5" /> Нова Пошта більше не має цього відділення — оберіть інше
                </div>
              )}
            </div>
            <div className="flex items-center gap-1 flex-shrink-0">
              {!a.isDefault && (
                <button type="button" title="Зробити основною" disabled={busy === a.id} onClick={() => action(a.id, "PATCH")} className="p-2 text-gray-400 hover:text-green-600">
                  <Star className="h-4 w-4" />
                </button>
              )}
              <button type="button" title="Редагувати" onClick={() => setEditing(a)} className="p-2 text-gray-400 hover:text-gray-700">
                <Pencil className="h-4 w-4" />
              </button>
              <button type="button" title="Видалити" disabled={busy === a.id} onClick={() => action(a.id, "DELETE")} className="p-2 text-gray-400 hover:text-red-600">
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      ))}
      {addresses.length < maxAddresses && (
        <Button variant="outline" onClick={() => setEditing("new")} className="gap-1">
          <Plus className="h-4 w-4" /> Додати адресу
        </Button>
      )}
    </div>
  );
}
