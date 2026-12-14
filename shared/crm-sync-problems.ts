/**
 * Виявлення замовлень із проблемною синхронізацією KeyCRM, щоб вони не губились в адмінці.
 *
 * Проблема = будь-що з:
 *  - keycrmSyncStatus "failed";
 *  - "pending"/"creating" довше за CRM_STALE_PENDING_MINUTES (фонова синхронізація не відпрацювала
 *    і не залишила помилки — напр. рестарт сервера посеред запиту);
 *  - "synced", але з попередженням у keycrmSyncError (напр. оплата не прикріпилась).
 *
 * Замовлення, які адмін позначив вирішеними (keycrmSyncResolvedAt), не вважаються проблемою,
 * доки синхронізація не змінить статус знову (OrderRepository.updateKeycrmSync скидає позначку).
 */
import { crmSyncEnabled } from "@/shared/features";

export const CRM_STALE_PENDING_MINUTES = 15;

export function crmProblemWhere(now = new Date()) {
  const staleBefore = new Date(now.getTime() - CRM_STALE_PENDING_MINUTES * 60 * 1000);
  return {
    keycrmSyncResolvedAt: null,
    OR: [
      { keycrmSyncStatus: "failed" },
      { keycrmSyncStatus: { in: ["pending", "creating"] }, updatedAt: { lt: staleBefore } },
      { keycrmSyncStatus: "synced", keycrmSyncError: { not: null } },
    ],
  };
}

interface SyncFields {
  keycrmSyncStatus: string;
  keycrmSyncError: string | null;
  keycrmSyncRetries: number;
  keycrmSyncResolvedAt: Date | null;
  updatedAt: Date;
}

/** Людський опис проблеми синхронізації або null, якщо все гаразд. */
export function describeCrmSyncProblem(order: SyncFields, now = new Date()): string | null {
  if (order.keycrmSyncResolvedAt) return null;

  if (order.keycrmSyncStatus === "failed") {
    const reason = order.keycrmSyncError || "Причину не збережено — див. Integration Logs замовлення";
    const exhausted = order.keycrmSyncRetries >= 5
      ? " Автоматичні повтори вичерпано — потрібен ручний Retry sync."
      : "";
    return `${reason}${exhausted}`;
  }

  if (order.keycrmSyncStatus === "pending" || order.keycrmSyncStatus === "creating") {
    const minutes = Math.floor((now.getTime() - new Date(order.updatedAt).getTime()) / 60000);
    if (minutes < CRM_STALE_PENDING_MINUTES) return null;
    if (!crmSyncEnabled) return "Синхронізація з KeyCRM вимкнена на цьому середовищі.";
    return order.keycrmSyncError
      || `Замовлення ${formatAge(minutes)} очікує синхронізації без результату. Ймовірно, фонова відправка в KeyCRM не завершилась — натисніть Retry sync.`;
  }

  if (order.keycrmSyncStatus === "synced" && order.keycrmSyncError) {
    return order.keycrmSyncError;
  }

  return null;
}

function formatAge(minutes: number): string {
  if (minutes < 60) return `${minutes} хв`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} год`;
  return `${Math.floor(hours / 24)} дн`;
}
