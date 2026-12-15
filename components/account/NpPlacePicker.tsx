"use client";

import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Spinner } from "@/components/ui/Spinner";

export interface NpPlace {
  cityRef: string;
  cityName: string;
  cityShort?: string;
  cityArea?: string;
  warehouseRef?: string;
  warehouseName?: string;
}

interface Settlement {
  Ref: string;
  Description: string;
  AreaDescription: string;
  SettlementTypeDescription: string;
  DeliveryCity: string;
  MainDescription: string;
}

interface Warehouse {
  Ref: string;
  Description: string;
  Number: string;
}

/** Місто і (для доставки у відділення) відділення/поштомат Нової Пошти. */
export function NpPlacePicker({
  value, onChange, needWarehouse, errors,
}: {
  value: NpPlace | null;
  onChange: (place: NpPlace | null) => void;
  needWarehouse: boolean;
  errors?: { city?: string; warehouse?: string };
}) {
  const [cityQuery, setCityQuery] = useState(value?.cityShort || value?.cityName || "");
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [showCities, setShowCities] = useState(false);
  const [cityLoading, setCityLoading] = useState(false);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseQuery, setWarehouseQuery] = useState(value?.warehouseName || "");
  const [showWarehouses, setShowWarehouses] = useState(false);
  const [loadedCityRef, setLoadedCityRef] = useState("");
  const [npError, setNpError] = useState("");

  const cityRef = value?.cityRef || "";
  const warehouseLoading = needWarehouse && !!cityRef && loadedCityRef !== cityRef;

  // Пошук міста з затримкою
  useEffect(() => {
    if (cityQuery.length < 2 || (value && cityQuery === (value.cityShort || value.cityName))) return;
    const timer = setTimeout(async () => {
      setCityLoading(true);
      setNpError("");
      try {
        const res = await fetch(`/api/novaposhta/settlements?query=${encodeURIComponent(cityQuery)}`);
        const data = await res.json();
        if (!data.success && data.error?.message) setNpError(data.error.message);
        setSettlements(data.data || []);
        setShowCities(true);
      } catch {
        setNpError("Не вдалося з'єднатися з Новою Поштою");
      } finally {
        setCityLoading(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [cityQuery, value]);

  // Відділення обраного міста
  useEffect(() => {
    if (!cityRef || !needWarehouse) return;
    let cancelled = false;
    fetch(`/api/novaposhta/warehouses?cityRef=${encodeURIComponent(cityRef)}&type=all`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        if (!data.success && data.error?.message) setNpError(data.error.message);
        setWarehouses(data.data || []);
      })
      .catch(() => !cancelled && setNpError("Не вдалося завантажити відділення"))
      .finally(() => !cancelled && setLoadedCityRef(cityRef));
    return () => { cancelled = true; };
  }, [cityRef, needWarehouse]);

  const selectCity = (s: Settlement) => {
    setCityQuery(s.MainDescription || s.Description);
    setShowCities(false);
    setWarehouseQuery("");
    onChange({
      cityRef: s.DeliveryCity || s.Ref,
      cityName: s.Description,
      cityShort: s.MainDescription || s.Description,
      cityArea: s.AreaDescription,
    });
  };

  const selectWarehouse = (w: Warehouse) => {
    if (!value) return;
    setWarehouseQuery(w.Description);
    setShowWarehouses(false);
    onChange({ ...value, warehouseRef: w.Ref, warehouseName: w.Description });
  };

  const filtered = warehouses.filter((w) =>
    warehouseQuery.length < 2 || w.Description.toLowerCase().includes(warehouseQuery.toLowerCase()) || w.Number === warehouseQuery
  );

  return (
    <div className="space-y-3">
      <div className="relative">
        <label className="block text-sm font-medium text-gray-700 mb-1">Місто *</label>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={cityQuery}
            onChange={(e) => { setCityQuery(e.target.value); onChange(null); }}
            onFocus={() => settlements.length > 0 && setShowCities(true)}
            placeholder="Пошук міста або села..."
            className={`w-full pl-10 pr-3 py-2 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-green-200 ${errors?.city ? "border-red-300" : "border-gray-300"}`}
          />
          {cityLoading && <Spinner className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4" />}
        </div>
        {errors?.city && <p className="mt-1 text-xs text-red-600">{errors.city}</p>}
        {showCities && !cityLoading && (
          <div className="absolute z-20 mt-1 w-full bg-white border rounded-lg shadow-lg max-h-60 overflow-y-auto">
            {settlements.length > 0 ? settlements.map((s) => (
              <button key={s.Ref} type="button" onClick={() => selectCity(s)} className="w-full text-left px-3 py-2 hover:bg-green-50 text-sm border-b last:border-0">
                <span className="font-medium">{s.MainDescription || s.Description}</span>
                <span className="text-gray-400 text-xs ml-2">{s.SettlementTypeDescription}, {s.AreaDescription} обл.</span>
              </button>
            )) : <div className="px-3 py-3 text-sm text-gray-500 text-center">Нічого не знайдено</div>}
          </div>
        )}
      </div>

      {needWarehouse && value && (
        <div className="relative">
          <label className="block text-sm font-medium text-gray-700 mb-1">Відділення або поштомат *</label>
          <input
            type="text"
            value={warehouseQuery}
            onChange={(e) => { setWarehouseQuery(e.target.value); setShowWarehouses(true); onChange({ ...value, warehouseRef: undefined, warehouseName: undefined }); }}
            onFocus={() => setShowWarehouses(true)}
            placeholder={warehouseLoading ? "Завантаження..." : "Номер або адреса відділення..."}
            className={`w-full px-3 py-2 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-green-200 ${errors?.warehouse ? "border-red-300" : "border-gray-300"}`}
          />
          {errors?.warehouse && <p className="mt-1 text-xs text-red-600">{errors.warehouse}</p>}
          {showWarehouses && !warehouseLoading && filtered.length > 0 && (
            <div className="absolute z-20 mt-1 w-full bg-white border rounded-lg shadow-lg max-h-60 overflow-y-auto">
              {filtered.slice(0, 50).map((w) => (
                <button key={w.Ref} type="button" onClick={() => selectWarehouse(w)} className="w-full text-left px-3 py-2 hover:bg-green-50 text-sm border-b last:border-0">{w.Description}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {npError && <p className="text-xs text-orange-600">{npError}</p>}
    </div>
  );
}
