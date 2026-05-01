"use client";

/**
 * RiskAlertBanner
 *
 * Persistent banner when risk thresholds are breached. Pass **all** active
 * alerts (including acknowledged) so the banner remains after acknowledgment
 * while the breach persists. Click opens RiskAlertModal for full detail / ack.
 */

import React from "react";
import type { RiskAlert } from "@/types";

interface RiskAlertBannerProps {
  alerts: RiskAlert[];
  onOpenModal: () => void;
}

export default function RiskAlertBanner({
  alerts,
  onOpenModal,
}: RiskAlertBannerProps) {
  if (alerts.length === 0) return null;

  const criticalCount = alerts.filter((a) => a.severity === "critical").length;
  const warningCount = alerts.filter((a) => a.severity === "warning").length;
  const hasCritical = criticalCount > 0;
  const hasUnacknowledgedCritical = alerts.some(
    (a) => a.severity === "critical" && !a.acknowledged,
  );
  const unacknowledgedCount = alerts.filter((a) => !a.acknowledged).length;
  const allAcknowledged = unacknowledgedCount === 0;

  const bgClass = hasCritical
    ? "bg-red-50 dark:bg-red-900/30 border-red-300 dark:border-red-700"
    : "bg-amber-50 dark:bg-amber-900/30 border-amber-300 dark:border-amber-700";

  const textClass = hasCritical
    ? "text-red-800 dark:text-red-200"
    : "text-amber-800 dark:text-amber-200";

  const iconClass = hasCritical
    ? "text-red-500 dark:text-red-400"
    : "text-amber-500 dark:text-amber-400";

  const affectedProducts = [...new Set(alerts.map((a) => a.productName))];

  return (
    <div
      className={`rounded-lg border ${bgClass} p-4 cursor-pointer transition-all hover:shadow-md ${
        hasUnacknowledgedCritical ? "animate-pulse-subtle" : ""
      }`}
      onClick={onOpenModal}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") onOpenModal();
      }}
      aria-label="Open risk alert details"
    >
      <div className="flex items-center gap-3">
        <div className={`flex-shrink-0 ${iconClass}`}>
          {hasCritical ? (
            <svg
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z"
              />
            </svg>
          ) : (
            <svg
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v2m0 4h.01M12 2a10 10 0 100 20 10 10 0 000-20z"
              />
            </svg>
          )}
        </div>

        <div className="flex-1">
          <p className={`text-sm font-semibold ${textClass}`}>
            {hasCritical
              ? `${criticalCount} Critical Risk Alert${criticalCount > 1 ? "s" : ""}`
              : `${warningCount} Risk Warning${warningCount > 1 ? "s" : ""}`}
            {hasCritical &&
              warningCount > 0 &&
              ` + ${warningCount} warning${warningCount > 1 ? "s" : ""}`}
          </p>
          <p
            className={`text-xs mt-0.5 ${hasCritical ? "text-red-600 dark:text-red-300" : "text-amber-600 dark:text-amber-300"}`}
          >
            Affected: {affectedProducts.join(", ")}
            {" · "}
            Breached metrics:{" "}
            {[...new Set(alerts.map((a) => a.metricLabel))].join(", ")}
          </p>
          {allAcknowledged && (
            <p className="text-xs mt-1 text-gray-600 dark:text-gray-400">
              Acknowledged — thresholds still exceeded. Click for details.
            </p>
          )}
        </div>

        <div className="flex-shrink-0">
          <span
            className={`text-xs font-medium px-3 py-1.5 rounded-lg ${
              hasCritical ? "bg-red-600 text-white" : "bg-amber-600 text-white"
            }`}
          >
            View Details
          </span>
        </div>
      </div>
    </div>
  );
}
