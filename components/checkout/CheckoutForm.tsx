"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useCartStore } from "@/hooks/useCart";
import { useCartStockSync } from "@/hooks/useCartStockSync";
import { formatPrice } from "@/shared/money";
import { extractPhoneDigitsUA, formatPhoneDigitsUA } from "@/shared/phone";
import { DELIVERY_METHODS, COD_PREPAYMENT_AMOUNT, MIN_ORDER_AMOUNT, MAX_CART_QUANTITY } from "@/shared/constants";
import { Spinner } from "@/components/ui/Spinner";
import { MapPin, Search } from "lucide-react";
import { joinFullName } from "@/shared/account-rules";
import { normalizePhoneUA } from "@/shared/phone";
import type { SavedAddress } from "@/components/account/AddressBook";
import { clearSeasonOrder, readSeasonOrder, readStoredPlan, type SeasonOrder, type StoredPlan } from "@/shared/garden/planner-state";
import { seasonDiscountPrices } from "@/shared/garden/bundle";
import { PREPS } from "@/shared/garden/data";

interface Settlement {
  Ref: string;
  Description: string;
  AreaDescription: string;
  RegionsDescription: string;
  SettlementTypeDescription: string;
  DeliveryCity: string;
  MainDescription: string;
  Present: string;
}

interface Warehouse {
  Ref: string;
  Description: string;
  ShortAddress: string;
  Number: string;
  TypeOfWarehouse: string;
  CategoryOfWarehouse: string;
}

const POPULAR_CITIES = [
  { name: "Київ", query: "Київ" },
  { name: "Львів", query: "Львів" },
  { name: "Харків", query: "Харків" },
  { name: "Одеса", query: "Одеса" },
  { name: "Дніпро", query: "Дніпро" },
  { name: "Бровари", query: "Бровари" },
];

interface PaymentMethodOption {
  key: string;
  title: string;
  description: string | null;
  checkoutButtonLabel: string | null;
  requiresOnlinePayment: boolean;
}

/** Ключ ідемпотентності: повторне натискання не створить друге замовлення. */
function newIdempotencyKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function goTo(url: string) {
  window.location.href = url;
}

export function CheckoutForm() {
  const { items, totalPrice, clearCart, updateQuantity, removeItem } = useCartStore();
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState("");

  // Safe without a hydration guard: this only renders past the `items.length === 0`
  // early return, and zustand persist rehydrates synchronously before the first client render.
  const belowMinimum = totalPrice() < MIN_ORDER_AMOUNT;

  // Наявність і залишки з localStorage можуть бути застарілими — звіряємо з сервером.
  // Сервер (OrderService) усе одно відхилить товар, якого немає.
  const stockNotice = useCartStockSync();
  const unavailable = items.filter((i) => i.stockStatus !== "in_stock");

  // «Захист саду»: план із браузера й «весь сезон одним замовленням» (−5% на пакетики; остаточно рахує сервер)
  const [garden, setGarden] = useState<{ plan: StoredPlan | null; season: SeasonOrder | null }>({ plan: null, season: null });
  useEffect(() => {
    // Читання localStorage лише в браузері, після гідратації
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGarden({ plan: readStoredPlan(), season: readSeasonOrder() });
  }, []);
  const gardenSkus = new Set(Object.values(PREPS).map((p) => p.sku));
  const hasGardenItems = items.some((i) => gardenSkus.has(i.sku) || i.sku.startsWith("TEST-SYN-"));
  const seasonPrices = garden.season ? seasonDiscountPrices(items, garden.season.required) : null;
  const seasonDiscount = seasonPrices ? items.reduce((s, i) => s + (seasonPrices[i.sku] !== undefined ? (i.price - seasonPrices[i.sku]) * i.quantity : 0), 0) : 0;

  const maxQtyFor = (item: { maxQuantity: number | null }) => item.maxQuantity ?? MAX_CART_QUANTITY;

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState(""); // 9 digits after +380
  const [customerEmail, setCustomerEmail] = useState("");
  const [deliveryMethod, setDeliveryMethod] = useState("nova_poshta_branch");
  const [comment, setComment] = useState("");

  // Payment methods from admin
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodOption[]>([]);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("");

  // Nova Poshta
  const [cityQuery, setCityQuery] = useState("");
  const [settlements, setSettlements] = useState<Settlement[]>([]);
  const [selectedCity, setSelectedCity] = useState<Settlement | null>(null);
  const [cityLoading, setCityLoading] = useState(false);
  const [showCityDropdown, setShowCityDropdown] = useState(false);

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [warehouseQuery, setWarehouseQuery] = useState("");
  const [selectedWarehouse, setSelectedWarehouse] = useState<Warehouse | null>(null);
  const [warehouseLoading, setWarehouseLoading] = useState(false);
  const [showWarehouseDropdown, setShowWarehouseDropdown] = useState(false);
  const [warehouseFilter, setWarehouseFilter] = useState<"all" | "branch" | "postomat">("all");

  // Load payment methods on mount
  useEffect(() => {
    fetch("/api/payment-methods")
      .then((r) => r.json())
      .then((d) => {
        if (d.success && d.data?.length > 0) {
          setPaymentMethods(d.data);
          setSelectedPaymentMethod(d.data[0].key);
        } else {
          // Fallback
          setPaymentMethods([{ key: "card_online", title: "Оплата карткою онлайн", description: null, checkoutButtonLabel: null, requiresOnlinePayment: true }]);
          setSelectedPaymentMethod("card_online");
        }
      })
      .catch(() => {
        setPaymentMethods([{ key: "card_online", title: "Оплата карткою онлайн", description: null, checkoutButtonLabel: null, requiresOnlinePayment: true }]);
        setSelectedPaymentMethod("card_online");
      });
  }, []);
  // Auto-reset payment method if COD becomes unavailable (cart total decreased)
  useEffect(() => {
    if (!selectedPaymentMethod || paymentMethods.length === 0) return;
    const selectedIsCod = selectedPaymentMethod.includes("cod");
    if (selectedIsCod && totalPrice() <= COD_PREPAYMENT_AMOUNT) {
      const firstAvailable = paymentMethods.find((pm) => !pm.key.includes("cod"));
      if (firstAvailable) setSelectedPaymentMethod(firstAvailable.key);
    }
  }, [items, selectedPaymentMethod, paymentMethods]);

  const [courierAddress, setCourierAddress] = useState("");
  const [npError, setNpError] = useState("");

  // Особистий кабінет: профіль, збережені адреси, окремий отримувач
  const [account, setAccount] = useState<{ email: string; addresses: SavedAddress[] } | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState("new");
  // Відділення збереженої адреси: перевіряється, щойно завантажиться список відділень міста
  const pendingWarehouseRef = useRef<string | null>(null);
  const [saveAddress, setSaveAddress] = useState(false);
  const [hasRecipient, setHasRecipient] = useState(false);
  const [recipientName, setRecipientName] = useState("");
  const [recipientPhone, setRecipientPhone] = useState(""); // 9 digits after +380

  /** Підставити збережену адресу; buyer — контакти покупця, щоб зрозуміти, чи отримувач інша людина. */
  const applyAddress = useCallback((a: SavedAddress, buyer: { name: string; phone: string }) => {
    setSelectedAddressId(a.id);
    setDeliveryMethod(a.deliveryMethod);
    const city: Settlement = {
      Ref: a.cityRef, Description: a.cityName, MainDescription: a.cityShort || a.cityName,
      AreaDescription: a.cityArea || "", RegionsDescription: "", SettlementTypeDescription: "",
      DeliveryCity: a.cityRef, Present: a.cityName,
    };
    setSelectedCity(city);
    setCityQuery(city.MainDescription);
    setShowCityDropdown(false);
    setWarehouseFilter("all");
    setSelectedWarehouse(null);
    setWarehouseQuery(a.deliveryMethod === "nova_poshta_branch" ? a.warehouseName || "" : "");
    setWarehouses([]);
    pendingWarehouseRef.current = a.deliveryMethod === "nova_poshta_branch" ? a.warehouseRef : null;
    setCourierAddress(a.courierAddress || "");
    setErrors((p) => ({ ...p, city: "", warehouse: "", courierAddress: "" }));

    const name = joinFullName(a.recipientFirstName, a.recipientLastName);
    const phone = extractPhoneDigitsUA(a.recipientPhone).slice(0, 9);
    if (!buyer.name.trim() && !buyer.phone) {
      // Покупець ще не вказаний — отримувач з адреси і є покупцем
      setCustomerName(name);
      setCustomerPhone(phone);
      setHasRecipient(false);
    } else if (name !== buyer.name.trim() || phone !== buyer.phone) {
      setHasRecipient(true);
      setRecipientName(name);
      setRecipientPhone(phone);
    } else {
      setHasRecipient(false);
    }
  }, []);

  // Покупець увійшов — підставити профіль і основну адресу
  useEffect(() => {
    fetch("/api/account/profile")
      .then((r) => r.json())
      .then((d) => {
        if (!d.success) return;
        const profile = d.data as { email: string; firstName: string; lastName: string; phone: string | null; addresses: SavedAddress[] };
        setAccount({ email: profile.email, addresses: profile.addresses });
        setSaveAddress(profile.addresses.length === 0);
        const name = joinFullName(profile.firstName, profile.lastName);
        const phone = profile.phone ? extractPhoneDigitsUA(profile.phone).slice(0, 9) : "";
        setCustomerName((v) => v || name);
        setCustomerPhone((v) => v || phone);
        setCustomerEmail((v) => v || profile.email);
        const preferred = profile.addresses.find((a) => a.isDefault) || profile.addresses[0];
        if (preferred) applyAddress(preferred, { name, phone });
      })
      .catch(() => {});
  }, [applyAddress]);

  /** Покупець змінює адресу вручну — це вже нова адреса. */
  const markNewAddress = () => {
    setSelectedAddressId("new");
    pendingWarehouseRef.current = null;
  };

  // Debounced city search
  useEffect(() => {
    if (!cityQuery || cityQuery.length < 2 || selectedCity) return;
    const timer = setTimeout(async () => {
      setCityLoading(true);
      setNpError("");
      try {
        const res = await fetch(`/api/novaposhta/settlements?query=${encodeURIComponent(cityQuery)}`);
        const data = await res.json();
        if (data.success && data.data?.length > 0) {
          setSettlements(data.data);
          setShowCityDropdown(true);
        } else if (!data.success && data.error?.message) {
          setNpError(data.error.message);
          setSettlements([]);
        } else {
          setSettlements([]);
          setShowCityDropdown(true); // show "nothing found"
        }
      } catch {
        setNpError("Не вдалося з'єднатися з Новою Поштою");
        setSettlements([]);
      } finally {
        setCityLoading(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [cityQuery, selectedCity]);

  const loadWarehouses = useCallback(async (ref: string, type: string = "all") => {
    setWarehouseLoading(true);
    setNpError("");
    try {
      // Try DeliveryCity ref first, then settlement Ref
      const res = await fetch(`/api/novaposhta/warehouses?cityRef=${encodeURIComponent(ref)}&type=${type}`);
      const data = await res.json();
      if (data.success) {
        const list: Warehouse[] = data.data || [];
        setWarehouses(list);
        // Збережене відділення: перевірити, що Нова Пошта його досі має
        const savedRef = pendingWarehouseRef.current;
        if (savedRef) {
          pendingWarehouseRef.current = null;
          const found = list.find((w) => w.Ref === savedRef);
          if (found) {
            setSelectedWarehouse(found);
            setWarehouseQuery(found.Description);
          } else {
            setWarehouseQuery("");
            setErrors((p) => ({ ...p, warehouse: "Відділення зі збереженої адреси більше не працює — оберіть інше" }));
          }
        }
      } else if (data.error?.message) {
        setNpError(data.error.message);
        setWarehouses([]);
      }
    } catch {
      setNpError("Не вдалося завантажити відділення");
      setWarehouses([]);
    } finally {
      setWarehouseLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!selectedCity) return;
    // Delay warehouse load to avoid NovaPoshta rate limit after searchSettlements
    const timer = setTimeout(() => {
      const ref = selectedCity.DeliveryCity || selectedCity.Ref;
      loadWarehouses(ref, warehouseFilter);
    }, 800);
    return () => clearTimeout(timer);
  }, [selectedCity, warehouseFilter, loadWarehouses]);

  const selectCity = (s: Settlement) => {
    markNewAddress();
    setSelectedCity(s);
    // Show only city name in input (not full "м. Київ, Київська обл.")
    setCityQuery(s.MainDescription || s.Description);
    setShowCityDropdown(false);
    setSelectedWarehouse(null);
    setWarehouseQuery("");
    setWarehouses([]);
    setNpError("");
    setErrors((p) => ({ ...p, city: "" }));
  };

  const selectPopularCity = async (query: string) => {
    setCityLoading(true);
    setNpError("");
    try {
      const res = await fetch(`/api/novaposhta/settlements?query=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (data.success && data.data?.length > 0) {
        // selectCity sets selectedCity which prevents debounce from firing again
        selectCity(data.data[0]);
      } else if (data.error?.message) {
        setCityQuery(query);
        setNpError(data.error.message);
      }
    } catch {
      setCityQuery(query);
      setNpError("Не вдалося знайти місто");
    } finally {
      setCityLoading(false);
    }
  };

  const selectWarehouse = (w: Warehouse) => {
    markNewAddress();
    setSelectedWarehouse(w);
    setWarehouseQuery(w.Description);
    setShowWarehouseDropdown(false);
    setErrors((p) => ({ ...p, warehouse: "" }));
  };

  const filteredWarehouses = warehouses.filter((w) =>
    warehouseQuery.length < 2 || w.Description.toLowerCase().includes(warehouseQuery.toLowerCase()) || w.Number.includes(warehouseQuery)
  );

  const handlePhoneChange = (raw: string) => {
    // Leading 0 and a pasted/typed 380 prefix are dropped automatically
    setCustomerPhone(extractPhoneDigitsUA(raw).slice(0, 9));
    setErrors((p) => ({ ...p, customerPhone: "" }));
  };

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (items.length === 0) e.items = "Кошик порожній";
    else if (unavailable.length > 0) e.items = `Немає в наявності: ${unavailable.map((i) => i.name).join(", ")}. Приберіть з кошика, щоб оформити замовлення.`;
    else if (totalPrice() < MIN_ORDER_AMOUNT) e.items = `Мінімальна сума замовлення — ${MIN_ORDER_AMOUNT / 100} грн`;
    else {
      const over = items.find((i) => i.quantity > maxQtyFor(i));
      if (over) e.items = `${over.name}: доступно лише ${maxQtyFor(over)} шт.`;
    }
    if (!customerName.trim() || customerName.length < 2) e.customerName = "Вкажіть ім'я";
    if (customerPhone.length !== 9) {
      e.customerPhone = customerPhone.length === 0
        ? "Вкажіть номер телефону"
        : `Номер має містити 9 цифр після +380 (зараз ${customerPhone.length})`;
    }
    if (!selectedCity) e.city = "Оберіть місто";
    if (deliveryMethod === "nova_poshta_branch" && !selectedWarehouse) e.warehouse = "Оберіть відділення";
    if (deliveryMethod === "nova_poshta_courier" && !courierAddress.trim()) e.courierAddress = "Вкажіть адресу";
    if (hasRecipient) {
      if (recipientName.trim().length < 2) e.recipientName = "Вкажіть ім'я та прізвище отримувача";
      if (recipientPhone.length !== 9) e.recipientPhone = "Номер отримувача має містити 9 цифр після +380";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate() || submitting) return;
    setSubmitting(true); setGeneralError("");

    try {
      const idempotencyKey = newIdempotencyKey();
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: customerName.trim(),
          customerPhone: `+380${customerPhone}`,
          customerEmail: customerEmail.trim() || undefined,
          deliveryMethod,
          deliveryCity: selectedCity?.Description || "",
          deliveryBranchRef: selectedWarehouse?.Ref || undefined,
          deliveryBranchName: selectedWarehouse?.Description || undefined,
          deliveryAddress: deliveryMethod === "nova_poshta_courier" ? courierAddress : undefined,
          comment: comment.trim() || undefined,
          recipientName: hasRecipient ? recipientName.trim() : undefined,
          recipientPhone: hasRecipient ? `+380${recipientPhone}` : undefined,
          saveAddress: !!account && selectedAddressId === "new" && saveAddress,
          deliveryCityRef: selectedCity ? selectedCity.DeliveryCity || selectedCity.Ref : undefined,
          deliveryCityShort: selectedCity?.MainDescription || undefined,
          deliveryCityArea: selectedCity?.AreaDescription || undefined,
          gardenPlan: hasGardenItems ? (garden.season?.plan || garden.plan || undefined) : undefined,
          gardenSeasonOrder: hasGardenItems && !!seasonPrices,
          paymentMethod: selectedPaymentMethod || "card_online",
          items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          idempotencyKey,
          agreedToTerms: true,
        }),
      });

      const data = await response.json();
      if (!data.success) { setGeneralError(data.error?.message || "Помилка"); return; }

      clearCart();
      clearSeasonOrder();

      // Save order to localStorage for "recent orders" feature
      try {
        const recent = JSON.parse(localStorage.getItem("recentOrders") || "[]") as string[];
        if (!recent.includes(data.data.orderNumber)) {
          recent.unshift(data.data.orderNumber);
          localStorage.setItem("recentOrders", JSON.stringify(recent.slice(0, 10)));
        }
      } catch { /* */ }

      // Test mode: show alert and go to success (no real payment)
      if (data.data.testMode) {
        alert(`ТЕСТОВИЙ РЕЖИМ\n\nЗамовлення ${data.data.orderNumber} створено.\nОплата зарахована автоматично (WayForPay не викликався).\nKeyCRM синхронізація вимкнена.`);
        const pmParam = data.data.paymentMethod ? `&pm=${data.data.paymentMethod}` : "";
        goTo(`/checkout/success?order=${encodeURIComponent(data.data.orderNumber)}${pmParam}&t=${data.data.resultToken || ""}`);
        return;
      }

      if (data.data.requiresOnlinePayment && data.data.payment?.formFields) {
        const paymentData = encodeURIComponent(JSON.stringify({ url: data.data.payment.url, fields: data.data.payment.formFields }));
        goTo(`/checkout/pay?data=${paymentData}`);
        return;
      }

      // COD or no payment — go directly to success
      const pmParam = data.data.paymentMethod ? `&pm=${data.data.paymentMethod}` : "";
      goTo(`/checkout/success?order=${encodeURIComponent(data.data.orderNumber)}${pmParam}&t=${data.data.resultToken || ""}`);
    } catch { setGeneralError("Помилка з'єднання."); }
    finally { setSubmitting(false); }
  };

  if (items.length === 0) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500 text-lg">Кошик порожній</p>
        <a href="/katalog/" className="mt-4 inline-block text-green-600 hover:underline">Перейти до каталогу</a>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {generalError && <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700 text-sm">{generalError}</div>}

      {/* Order summary — editable quantities */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold">Ваше замовлення</h2>
          <a href="/katalog/" className="text-sm text-green-600 hover:underline">+ Додати ще товари</a>
        </div>
        <div className="bg-gray-50 rounded-lg p-4 space-y-4">
          {items.map((item) => {
            const isLastItem = items.length === 1 && item.quantity === 1;
            const maxQty = maxQtyFor(item);

            const handleMinus = () => {
              if (isLastItem) {
                if (confirm("Видалити останній товар з корзини?")) {
                  removeItem(item.productId);
                }
              } else {
                updateQuantity(item.productId, item.quantity - 1);
              }
            };

            const handleRemove = () => {
              if (isLastItem) {
                if (confirm("Видалити останній товар з корзини?")) {
                  removeItem(item.productId);
                }
              } else {
                removeItem(item.productId);
              }
            };

            return (
              <div key={item.productId} className="text-sm">
                {/* Row 1: name + price + remove */}
                <div className="flex items-start justify-between gap-2 mb-2">
                  <span className={`flex-1 leading-snug line-clamp-2 ${item.stockStatus !== "in_stock" ? "text-gray-400 line-through" : "text-gray-900"}`}>{item.name}</span>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="font-medium">{formatPrice(item.price * item.quantity)}</span>
                    <button type="button" onClick={handleRemove}
                      className="text-gray-400 hover:text-red-500 text-lg leading-none" title="Видалити">×</button>
                  </div>
                </div>
                {item.stockStatus !== "in_stock" && (
                  <div className="text-xs font-medium text-red-700 bg-red-50 rounded px-2 py-1 inline-flex items-center gap-2">
                    Немає в наявності
                    <button type="button" onClick={() => removeItem(item.productId)} className="underline">Прибрати</button>
                  </div>
                )}
                {/* Row 2: quantity controls — capped at available stock (same source as CartItem) */}
                <div className={`flex items-center gap-1 ${item.stockStatus !== "in_stock" ? "hidden" : ""}`}>
                  <button type="button" onClick={handleMinus}
                    className="w-7 h-7 rounded border border-gray-300 flex items-center justify-center text-gray-600 hover:bg-gray-100">−</button>
                  <span className="w-8 text-center font-medium tabular-nums">{item.quantity}</span>
                  <button type="button" onClick={() => updateQuantity(item.productId, item.quantity + 1)}
                    disabled={item.quantity >= maxQty}
                    className="w-7 h-7 rounded border border-gray-300 flex items-center justify-center text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent">+</button>
                  <span className="text-xs text-gray-400 ml-2">× {formatPrice(item.price)}</span>
                  {item.quantity >= maxQty && (
                    <span className="text-xs text-gray-500 ml-2">макс. {maxQty} шт.</span>
                  )}
                </div>
              </div>
            );
          })}
          {seasonDiscount > 0 && (
            <div className="flex justify-between text-sm text-green-700">
              <span>Знижка «весь сезон одним замовленням» −5%</span><span>−{formatPrice(seasonDiscount)}</span>
            </div>
          )}
          <div className="border-t pt-3 flex justify-between font-semibold">
            <span>Разом</span><span>{formatPrice(totalPrice() - seasonDiscount)}</span>
          </div>
          {(stockNotice || errors.items) && (
            <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {errors.items || stockNotice}
            </p>
          )}
        </div>
      </section>

      {/* 1. Contact */}
      <section>
        <h2 className="text-lg font-semibold mb-4">1. Контактні дані</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Input id="customerName" label="Ім'я та прізвище *" value={customerName} onChange={(e) => { setCustomerName(e.target.value); setErrors((p) => ({ ...p, customerName: "" })); }} error={errors.customerName} placeholder="Ім'я Прізвище" />
          <div className="w-full">
            <label htmlFor="customerPhone" className="block text-sm font-medium text-gray-700 mb-1">Телефон *</label>
            <div className={`flex items-center rounded-lg border text-sm transition-colors focus-within:ring-2 ${errors.customerPhone ? "border-red-300 focus-within:border-red-500 focus-within:ring-red-200" : "border-gray-300 focus-within:border-green-500 focus-within:ring-green-200"}`}>
              <span className="pl-3 pr-1 text-gray-700 select-none">+380</span>
              <input
                id="customerPhone"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                value={formatPhoneDigitsUA(customerPhone)}
                onChange={(e) => handlePhoneChange(e.target.value)}
                placeholder="XX XXX XX XX"
                className="w-full rounded-r-lg bg-transparent py-2 pr-3 focus:outline-none"
              />
            </div>
            {errors.customerPhone
              ? <p className="mt-1 text-xs text-red-600">{errors.customerPhone}</p>
              : customerPhone.length > 0 && customerPhone.length < 9 && <p className="mt-1 text-xs text-gray-500">Ще {9 - customerPhone.length} {9 - customerPhone.length === 1 ? "цифра" : 9 - customerPhone.length < 5 ? "цифри" : "цифр"}</p>}
          </div>
          <Input id="customerEmail" label="Email" type="email" value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="email@example.com" className="md:col-span-2" />
        </div>
        {!account && (
          <p className="mt-3 text-xs text-gray-500">
            <Link href="/account/login?callbackUrl=%2Fcheckout" className="text-green-600 hover:underline">Увійдіть</Link>, щоб дані й адреси підставлялись автоматично.
          </p>
        )}
        <label className="mt-4 flex items-center gap-2 text-sm cursor-pointer">
          <input type="checkbox" checked={hasRecipient} onChange={(e) => { setHasRecipient(e.target.checked); setErrors((p) => ({ ...p, recipientName: "", recipientPhone: "" })); }} className="rounded text-green-600" />
          Отримувач — інша людина
        </label>
        {hasRecipient && (
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-4">
            <Input id="recipientName" label="Ім'я та прізвище отримувача *" value={recipientName} onChange={(e) => { setRecipientName(e.target.value); setErrors((p) => ({ ...p, recipientName: "" })); }} error={errors.recipientName} placeholder="Ім'я Прізвище" />
            <div className="w-full">
              <label htmlFor="recipientPhone" className="block text-sm font-medium text-gray-700 mb-1">Телефон отримувача *</label>
              <div className={`flex items-center rounded-lg border text-sm transition-colors focus-within:ring-2 ${errors.recipientPhone ? "border-red-300 focus-within:border-red-500 focus-within:ring-red-200" : "border-gray-300 focus-within:border-green-500 focus-within:ring-green-200"}`}>
                <span className="pl-3 pr-1 text-gray-700 select-none">+380</span>
                <input
                  id="recipientPhone"
                  type="tel"
                  inputMode="numeric"
                  value={formatPhoneDigitsUA(recipientPhone)}
                  onChange={(e) => { setRecipientPhone(extractPhoneDigitsUA(e.target.value).slice(0, 9)); setErrors((p) => ({ ...p, recipientPhone: "" })); }}
                  placeholder="XX XXX XX XX"
                  className="w-full rounded-r-lg bg-transparent py-2 pr-3 focus:outline-none"
                />
              </div>
              {errors.recipientPhone && <p className="mt-1 text-xs text-red-600">{errors.recipientPhone}</p>}
            </div>
          </div>
        )}
      </section>

      {/* 2. Delivery */}
      <section>
        <h2 className="text-lg font-semibold mb-4">2. Доставка</h2>
        {account && account.addresses.length > 0 && (
          <div className="mb-5 space-y-2">
            <p className="text-sm font-medium text-gray-700">Збережені адреси</p>
            {account.addresses.map((a) => (
              <label key={a.id} className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${selectedAddressId === a.id ? "border-green-500 bg-green-50" : "border-gray-200 hover:border-gray-300"}`}>
                <input type="radio" name="savedAddress" checked={selectedAddressId === a.id}
                  onChange={() => applyAddress(a, { name: customerName, phone: customerPhone })} className="mt-0.5 text-green-600" />
                <span className="text-sm">
                  <span className="font-medium">{a.label || joinFullName(a.recipientFirstName, a.recipientLastName)}</span>
                  {a.isDefault && <span className="ml-2 text-xs text-green-700">основна</span>}
                  <span className="block text-gray-500 text-xs">
                    {a.cityShort || a.cityName}, {a.deliveryMethod === "nova_poshta_branch" ? a.warehouseName : a.courierAddress}
                    {a.label ? ` · ${joinFullName(a.recipientFirstName, a.recipientLastName)}, ${normalizePhoneUA(a.recipientPhone)}` : ""}
                  </span>
                </span>
              </label>
            ))}
            <label className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer ${selectedAddressId === "new" ? "border-green-500 bg-green-50" : "border-gray-200 hover:border-gray-300"}`}>
              <input type="radio" name="savedAddress" checked={selectedAddressId === "new"} onChange={markNewAddress} className="text-green-600" />
              <span className="text-sm">Інша адреса</span>
            </label>
          </div>
        )}
        <div className="space-y-2 mb-4">
          {Object.entries(DELIVERY_METHODS).map(([key, label]) => (
            <label key={key} className="flex items-center gap-3 cursor-pointer">
              <input type="radio" name="dm" value={key} checked={deliveryMethod === key} onChange={(e) => { markNewAddress(); setDeliveryMethod(e.target.value); }} className="text-green-600" />
              <span className="text-sm">{label}</span>
            </label>
          ))}
        </div>

        {/* Popular cities */}
        <div className="mb-3">
          <p className="text-xs text-gray-500 mb-2">Популярні міста:</p>
          <div className="flex flex-wrap gap-2">
            {POPULAR_CITIES.map((c) => (
              <button key={c.name} type="button" onClick={() => selectPopularCity(c.query)}
                className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${selectedCity?.Description?.includes(c.name) ? "bg-green-600 text-white border-green-600" : "bg-white text-gray-700 border-gray-300 hover:border-green-500"}`}>
                <MapPin className="h-3 w-3 inline mr-1" />{c.name}
              </button>
            ))}
          </div>
        </div>

        {/* City search */}
        <div className="relative mb-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <input type="text" value={cityQuery}
              onChange={(e) => { markNewAddress(); setCityQuery(e.target.value); setSelectedCity(null); setSelectedWarehouse(null); setErrors((p) => ({ ...p, city: "" })); }}
              onFocus={() => settlements.length > 0 && setShowCityDropdown(true)}
              placeholder="Пошук міста або села..."
              className={`w-full pl-10 pr-3 py-2 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-green-200 ${errors.city ? "border-red-300" : "border-gray-300"}`} />
            {cityLoading && <Spinner className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4" />}
          </div>
          {errors.city && <p className="mt-1 text-xs text-red-600">{errors.city}</p>}
          {npError && <p className="mt-1 text-xs text-orange-600">{npError}</p>}
          {showCityDropdown && !cityLoading && (
            <div className="absolute z-20 mt-1 w-full bg-white border rounded-lg shadow-lg max-h-60 overflow-y-auto">
              {settlements.length > 0 ? settlements.map((s) => (
                <button key={s.Ref} type="button" onClick={() => selectCity(s)} className="w-full text-left px-3 py-2 hover:bg-green-50 text-sm border-b last:border-0">
                  <span className="font-medium">{s.MainDescription || s.Description}</span>
                  <span className="text-gray-400 text-xs ml-2">{s.SettlementTypeDescription}, {s.AreaDescription} обл.{s.RegionsDescription ? `, ${s.RegionsDescription}` : ""}</span>
                </button>
              )) : (
                <div className="px-3 py-3 text-sm text-gray-500 text-center">Нічого не знайдено</div>
              )}
            </div>
          )}
        </div>

        {/* Warehouse */}
        {selectedCity && deliveryMethod === "nova_poshta_branch" && (
          <div className="relative">
            <div className="flex gap-2 mb-2">
              {(["all", "branch", "postomat"] as const).map((f) => (
                <button key={f} type="button" onClick={() => setWarehouseFilter(f)}
                  className={`px-3 py-1 rounded-full text-xs border ${warehouseFilter === f ? "bg-green-600 text-white border-green-600" : "bg-white text-gray-600 border-gray-300"}`}>
                  {f === "all" ? "Усі" : f === "branch" ? "Відділення" : "Поштомати"}
                </button>
              ))}
            </div>
            <input type="text" value={warehouseQuery}
              onChange={(e) => { markNewAddress(); setWarehouseQuery(e.target.value); setSelectedWarehouse(null); setShowWarehouseDropdown(true); setErrors((p) => ({ ...p, warehouse: "" })); }}
              onFocus={() => setShowWarehouseDropdown(true)}
              placeholder={warehouseLoading ? "Завантаження..." : "Пошук відділення..."}
              className={`w-full px-3 py-2 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-green-200 ${errors.warehouse ? "border-red-300" : "border-gray-300"}`} />
            {errors.warehouse && <p className="mt-1 text-xs text-red-600">{errors.warehouse}</p>}
            {showWarehouseDropdown && !warehouseLoading && filteredWarehouses.length > 0 && (
              <div className="absolute z-20 mt-1 w-full bg-white border rounded-lg shadow-lg max-h-60 overflow-y-auto">
                {filteredWarehouses.slice(0, 50).map((w) => (
                  <button key={w.Ref} type="button" onClick={() => selectWarehouse(w)} className="w-full text-left px-3 py-2 hover:bg-green-50 text-sm border-b last:border-0">{w.Description}</button>
                ))}
              </div>
            )}
          </div>
        )}

        {selectedCity && deliveryMethod === "nova_poshta_courier" && (
          <Input id="courierAddress" label="Адреса *" value={courierAddress} onChange={(e) => { markNewAddress(); setCourierAddress(e.target.value); setErrors((p) => ({ ...p, courierAddress: "" })); }} error={errors.courierAddress} placeholder="вул. Симона Петлюри, 16" />
        )}

        {account && selectedAddressId === "new" && (
          <label className="mt-4 flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} className="rounded text-green-600" />
            Зберегти цю адресу в особистому кабінеті
          </label>
        )}
      </section>

      {/* 3. Payment */}
      <section>
        <h2 className="text-lg font-semibold mb-4">3. Оплата</h2>
        <div className="space-y-3">
          {paymentMethods
            .filter((pm) => {
              // Hide COD prepayment when total <= prepayment amount (no sense paying 200 for a 200 order)
              if (pm.key.includes("cod") && totalPrice() <= COD_PREPAYMENT_AMOUNT) return false;
              return true;
            })
            .map((pm) => {
            const isCod = pm.key.includes("cod");
            const total = totalPrice();
            const prepay = isCod ? Math.min(COD_PREPAYMENT_AMOUNT, total) : 0;
            const remaining = isCod ? total - prepay : 0;

            return (
              <label key={pm.key} className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${selectedPaymentMethod === pm.key ? "border-green-500 bg-green-50" : "border-gray-200 hover:border-gray-300"}`}>
                <input type="radio" name="paymentMethod" value={pm.key} checked={selectedPaymentMethod === pm.key} onChange={() => setSelectedPaymentMethod(pm.key)} className="mt-0.5 text-green-600" />
                <div className="flex-1">
                  <span className="text-sm font-medium">{pm.title}</span>
                  {pm.description && <p className="text-xs text-gray-500 mt-0.5">{pm.description}</p>}
                  {isCod && selectedPaymentMethod === pm.key && total > 0 && (
                    <div className="mt-2 bg-orange-50 rounded-lg p-2.5 text-xs space-y-1">
                      <div className="flex justify-between"><span>Сума замовлення:</span><span className="font-medium">{formatPrice(total)}</span></div>
                      <div className="flex justify-between text-green-700"><span>Аванс зараз:</span><span className="font-medium">{formatPrice(prepay)}</span></div>
                      {remaining > 0 && <div className="flex justify-between text-orange-700"><span>При отриманні:</span><span className="font-medium">{formatPrice(remaining)}</span></div>}
                    </div>
                  )}
                </div>
              </label>
            );
          })}
        </div>
      </section>

      <section>
        <label htmlFor="comment" className="block text-sm font-medium text-gray-700 mb-1">Коментар</label>
        <textarea id="comment" value={comment} onChange={(e) => setComment(e.target.value)} rows={3} className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-200" placeholder="Додаткові побажання..." />
      </section>

      <p className="text-sm text-gray-500">
        Оформлюючи замовлення, ви погоджуєтесь з{" "}
        <a href="/umovy-vykorystannia/" target="_blank" className="text-green-600 hover:underline">умовами використання</a>.
      </p>

      {belowMinimum && (
        <p className="text-center text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2.5">
          Мінімальна сума замовлення — {MIN_ORDER_AMOUNT / 100} грн
        </p>
      )}

      {unavailable.length > 0 && (
        <p className="text-center text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2.5">
          Приберіть з кошика товари, яких немає в наявності: {unavailable.map((i) => i.name).join(", ")}
        </p>
      )}

      <Button type="submit" size="lg" loading={submitting} disabled={submitting || belowMinimum || unavailable.length > 0} className="w-full">
        {submitting ? "Оформлення..." : (() => {
          const pm = paymentMethods.find((m) => m.key === selectedPaymentMethod);
          if (pm?.checkoutButtonLabel) return pm.checkoutButtonLabel;
          if (pm?.requiresOnlinePayment === false) return "Підтвердити замовлення";
          return "Підтвердити та оплатити";
        })()}
      </Button>
    </form>
  );
}
