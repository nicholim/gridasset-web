"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { useSettings, CURRENCY_CONFIG } from "@/hooks/useSettings";
import { PageTransition } from "@/components/common";
import { getPublicChainId, getPublicRpcUrl } from "@/lib/publicRpc";

export default function SettingsPage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading, walletAddress } = useAuth();
  const { settings, updateSettings, isLoaded } = useSettings();

  // Local state for form (to allow cancel without saving)
  const [localSettings, setLocalSettings] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testEmailAddress, setTestEmailAddress] = useState("");
  const [testEmailStatus, setTestEmailStatus] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [browserPermission, setBrowserPermission] =
    useState<NotificationPermission>("default");

  // Sync local state when settings load
  useEffect(() => {
    if (isLoaded) {
      setLocalSettings(settings);
    }
  }, [isLoaded, settings]);

  // Read current browser notification permission
  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setBrowserPermission(Notification.permission);
    }
  }, []);

  const requestBrowserPermission = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (Notification.permission === "denied") return;
    const permission = await Notification.requestPermission();
    setBrowserPermission(permission);
    if (permission !== "granted") {
      setLocalSettings((s) => ({ ...s, browserNotifications: false }));
    }
  }, []);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push("/");
    }
  }, [isLoading, isAuthenticated, router]);

  const handleSendTestEmail = async () => {
    if (!testEmailAddress.includes("@")) {
      setTestEmailStatus({
        type: "error",
        message: "Please enter a valid email address",
      });
      return;
    }
    setSendingTestEmail(true);
    setTestEmailStatus(null);
    try {
      const res = await fetch("/api/email/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: testEmailAddress }),
      });
      const data = await res.json();
      if (data.success) {
        setTestEmailStatus({
          type: "success",
          message: data.message || "Test email sent successfully",
        });
      } else {
        setTestEmailStatus({
          type: "error",
          message: data.error || "Failed to send test email",
        });
      }
    } catch {
      setTestEmailStatus({
        type: "error",
        message: "Request failed — check the server logs",
      });
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);

    // Update global settings
    updateSettings(localSettings);

    // Simulate small delay for UX
    await new Promise((resolve) => setTimeout(resolve, 300));

    setSaving(false);
    setSaved(true);

    setTimeout(() => setSaved(false), 3000);
  };

  const formatAddress = (address: string): string => {
    return `${address.slice(0, 6)}...${address.slice(-4)}`;
  };

  const currencySymbol = CURRENCY_CONFIG[localSettings.currency]?.symbol || "$";

  if (isLoading || !isLoaded) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">Loading...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return null;
  }

  const isAdmin = user.role === "admin";

  return (
    <PageTransition>
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900">
        {/* Header */}
        <header className="bg-white dark:bg-gray-800 shadow-sm border-b border-gray-200 dark:border-gray-700">
          <div className="max-w-7xl mx-auto py-4 px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-4">
                <button
                  onClick={() => router.push("/dashboard")}
                  className="text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-100"
                >
                  <svg
                    className="w-6 h-6"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M10 19l-7-7m0 0l7-7m-7 7h18"
                    />
                  </svg>
                </button>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
                  Settings
                </h1>
              </div>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="max-w-4xl mx-auto py-6 sm:px-6 lg:px-8">
          <div className="px-4 py-6 sm:px-0 space-y-6">
            {/* Account Information */}
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Account Information
              </h2>
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Wallet Address
                  </label>
                  <div className="flex items-center space-x-2">
                    <code className="flex-1 px-3 py-2 bg-white dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md text-sm font-mono text-gray-900 dark:text-gray-100">
                      {walletAddress
                        ? formatAddress(walletAddress)
                        : "Not connected"}
                    </code>
                    <button
                      onClick={() =>
                        walletAddress &&
                        navigator.clipboard.writeText(walletAddress)
                      }
                      className="px-3 py-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 text-sm rounded-md hover:bg-gray-200 dark:hover:bg-gray-600"
                    >
                      Copy
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Role
                  </label>
                  <div className="px-3 py-2 bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 rounded-md text-sm text-gray-900 dark:text-gray-100 font-medium">
                    {user.role === "admin"
                      ? "Admin"
                      : user.role === "fund_manager"
                        ? "Fund Manager"
                        : "Investor"}
                  </div>
                </div>
              </div>
            </div>

            {/* Display Preferences */}
            <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                Display Preferences
              </h2>
              <div className="space-y-4">
                {!isAdmin && (
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Currency
                    </label>
                    <select
                      value={localSettings.currency}
                      onChange={(e) =>
                        setLocalSettings((s) => ({
                          ...s,
                          currency: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700"
                    >
                      {Object.entries(CURRENCY_CONFIG).map(
                        ([code, { symbol }]) => (
                          <option key={code} value={code}>
                            {code} ({symbol})
                          </option>
                        ),
                      )}
                    </select>
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      Values will be converted using approximate exchange rates
                    </p>
                  </div>
                )}

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Date Format
                  </label>
                  <select
                    value={localSettings.dateFormat}
                    onChange={(e) =>
                      setLocalSettings((s) => ({
                        ...s,
                        dateFormat: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700"
                  >
                    <option value="MM/DD/YYYY">MM/DD/YYYY (US)</option>
                    <option value="DD/MM/YYYY">DD/MM/YYYY (EU)</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                    Theme
                  </label>
                  <select
                    value={localSettings.theme}
                    onChange={(e) =>
                      setLocalSettings((s) => ({ ...s, theme: e.target.value }))
                    }
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700"
                  >
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                    <option value="auto">Auto (System)</option>
                  </select>
                  <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                    Theme changes apply immediately when saved
                  </p>
                </div>
              </div>
            </div>

            {/* Admin: Blockchain Defaults */}
            {isAdmin && (
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
                  Blockchain Defaults
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                  These values are used as defaults in the Blockchain Setup and
                  Fund Registry panels.
                </p>
                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Default RPC URL
                    </label>
                    <input
                      type="text"
                      value={
                        localSettings.defaultRpcUrl ??
                        getPublicRpcUrl() ??
                        "http://127.0.0.1:8545"
                      }
                      onChange={(e) =>
                        setLocalSettings((s) => ({
                          ...s,
                          defaultRpcUrl: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700 font-mono text-sm"
                      placeholder="http://127.0.0.1:8545"
                    />
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      Local or remote RPC endpoint
                    </p>
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Chain ID
                    </label>
                    <input
                      type="number"
                      value={
                        localSettings.defaultChainId ??
                        String(getPublicChainId()) ??
                        "31337"
                      }
                      onChange={(e) =>
                        setLocalSettings((s) => ({
                          ...s,
                          defaultChainId: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700"
                      placeholder="31337"
                    />
                    <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                      31337 for local Anvil, 1 for Ethereum mainnet
                    </p>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        Auto-expand Blockchain Setup
                      </p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        Automatically open the setup panel on dashboard load
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        setLocalSettings((s) => ({
                          ...s,
                          autoExpandSetup: !s.autoExpandSetup,
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        localSettings.autoExpandSetup
                          ? "bg-blue-600"
                          : "bg-gray-200 dark:bg-gray-600"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          localSettings.autoExpandSetup
                            ? "translate-x-6"
                            : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        Verbose Deploy Logs
                      </p>
                      <p className="text-sm text-gray-500 dark:text-gray-400">
                        Show detailed transaction hashes and nonces in the
                        deploy log
                      </p>
                    </div>
                    <button
                      onClick={() =>
                        setLocalSettings((s) => ({
                          ...s,
                          verboseDeployLogs: !s.verboseDeployLogs,
                        }))
                      }
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                        localSettings.verboseDeployLogs
                          ? "bg-blue-600"
                          : "bg-gray-200 dark:bg-gray-600"
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                          localSettings.verboseDeployLogs
                            ? "translate-x-6"
                            : "translate-x-1"
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Email Configuration (admin only) */}
            {isAdmin && (
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                  Email Configuration
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
                  Send a test notification email to verify delivery is working.
                </p>
                <div className="space-y-3">
                  <div className="flex gap-3">
                    <input
                      type="email"
                      value={testEmailAddress}
                      onChange={(e) => setTestEmailAddress(e.target.value)}
                      className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700 text-sm"
                      placeholder="recipient@email.com"
                    />
                    <button
                      onClick={handleSendTestEmail}
                      disabled={sendingTestEmail || !testEmailAddress}
                      className="px-4 py-2 bg-blue-600 text-white text-sm font-medium rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      {sendingTestEmail ? "Sending…" : "Send Test Email"}
                    </button>
                  </div>
                  {testEmailStatus && (
                    <p
                      className={`text-sm ${testEmailStatus.type === "success" ? "text-green-600 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}
                    >
                      {testEmailStatus.message}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Notification Settings (non-admin only) */}
            {!isAdmin && (
              <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-6">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">
                  Notifications
                </h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
                  Choose how and when you want to be notified.
                </p>

                {/* ── Delivery Channels ── */}
                <h3 className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3">
                  Delivery Channels
                </h3>
                <div className="space-y-3 mb-6">
                  {/* In-app — always on */}
                  <div className="flex items-center justify-between py-2 px-3 bg-gray-50 dark:bg-gray-700/50 rounded-md">
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        In-App
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        Bell icon and toast notifications inside the app
                      </p>
                    </div>
                    <span className="text-xs font-medium text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30 px-2 py-0.5 rounded-full">
                      Always on
                    </span>
                  </div>

                  {/* Browser notifications */}
                  <div className="flex items-center justify-between py-2 px-3 bg-gray-50 dark:bg-gray-700/50 rounded-md">
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">
                        Browser Notifications
                      </p>
                      <p className="text-xs text-gray-500 dark:text-gray-400">
                        {browserPermission === "denied"
                          ? "Blocked by browser — enable in your browser site settings"
                          : "OS-level alerts even when the tab is in the background"}
                      </p>
                    </div>
                    {browserPermission === "denied" ? (
                      <span className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/30 px-2 py-0.5 rounded-full">
                        Blocked
                      </span>
                    ) : (
                      <button
                        onClick={async () => {
                          const newVal = !localSettings.browserNotifications;
                          if (newVal && browserPermission !== "granted") {
                            await requestBrowserPermission();
                          }
                          setLocalSettings((s) => ({
                            ...s,
                            browserNotifications: newVal,
                          }));
                        }}
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          localSettings.browserNotifications &&
                          browserPermission === "granted"
                            ? "bg-blue-600"
                            : "bg-gray-200 dark:bg-gray-600"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            localSettings.browserNotifications &&
                            browserPermission === "granted"
                              ? "translate-x-6"
                              : "translate-x-1"
                          }`}
                        />
                      </button>
                    )}
                  </div>

                  {/* Email */}
                  <div className="py-2 px-3 bg-gray-50 dark:bg-gray-700/50 rounded-md">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                          Email
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          Alert emails sent to your address
                        </p>
                      </div>
                      <button
                        onClick={() =>
                          setLocalSettings((s) => ({
                            ...s,
                            emailNotifications: !s.emailNotifications,
                          }))
                        }
                        className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                          localSettings.emailNotifications
                            ? "bg-blue-600"
                            : "bg-gray-200 dark:bg-gray-600"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                            localSettings.emailNotifications
                              ? "translate-x-6"
                              : "translate-x-1"
                          }`}
                        />
                      </button>
                    </div>
                    {localSettings.emailNotifications && (
                      <div className="mt-3">
                        <input
                          type="email"
                          value={localSettings.emailAddress || ""}
                          onChange={(e) =>
                            setLocalSettings((s) => ({
                              ...s,
                              emailAddress: e.target.value,
                            }))
                          }
                          className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700 text-sm"
                          placeholder="your@email.com"
                        />
                        <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">
                          Saved to this browser only
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* ── Alert Types ── */}
                <h3 className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3">
                  Alert Types
                </h3>
                <div className="border border-gray-200 dark:border-gray-700 rounded-md overflow-hidden mb-6">
                  {/* Header */}
                  <div className="grid grid-cols-[1fr_auto_auto] gap-4 px-4 py-2 bg-gray-100 dark:bg-gray-700 text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
                    <span>Alert</span>
                    <span className="w-16 text-center">Browser</span>
                    <span className="w-12 text-center">Email</span>
                  </div>

                  {/* Performance Milestone */}
                  <div className="grid grid-cols-[1fr_auto_auto] gap-4 items-center px-4 py-3 border-t border-gray-100 dark:border-gray-700">
                    <div className="flex items-start gap-3">
                      <button
                        onClick={() =>
                          setLocalSettings((s) => ({
                            ...s,
                            performanceAlerts: !s.performanceAlerts,
                          }))
                        }
                        className={`relative inline-flex h-5 w-9 flex-shrink-0 mt-0.5 items-center rounded-full transition-colors ${
                          localSettings.performanceAlerts
                            ? "bg-blue-600"
                            : "bg-gray-200 dark:bg-gray-600"
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                            localSettings.performanceAlerts
                              ? "translate-x-5"
                              : "translate-x-1"
                          }`}
                        />
                      </button>
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                          Performance Milestone
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          When portfolio return exceeds threshold
                        </p>
                      </div>
                    </div>
                    <div className="w-16 flex justify-center">
                      <span
                        className={`text-xs ${localSettings.performanceAlerts && localSettings.browserNotifications && browserPermission === "granted" ? "text-blue-600 dark:text-blue-400" : "text-gray-300 dark:text-gray-600"}`}
                      >
                        {localSettings.performanceAlerts &&
                        localSettings.browserNotifications &&
                        browserPermission === "granted"
                          ? "✓"
                          : "—"}
                      </span>
                    </div>
                    <div className="w-12 flex justify-center">
                      <span
                        className={`text-xs ${localSettings.performanceAlerts && localSettings.emailNotifications ? "text-blue-600 dark:text-blue-400" : "text-gray-300 dark:text-gray-600"}`}
                      >
                        {localSettings.performanceAlerts &&
                        localSettings.emailNotifications
                          ? "✓"
                          : "—"}
                      </span>
                    </div>
                  </div>

                  {/* Drawdown */}
                  <div className="grid grid-cols-[1fr_auto_auto] gap-4 items-center px-4 py-3 border-t border-gray-100 dark:border-gray-700">
                    <div className="flex items-start gap-3">
                      <button
                        onClick={() =>
                          setLocalSettings((s) => ({
                            ...s,
                            drawdownAlerts: !s.drawdownAlerts,
                          }))
                        }
                        className={`relative inline-flex h-5 w-9 flex-shrink-0 mt-0.5 items-center rounded-full transition-colors ${
                          localSettings.drawdownAlerts
                            ? "bg-blue-600"
                            : "bg-gray-200 dark:bg-gray-600"
                        }`}
                      >
                        <span
                          className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                            localSettings.drawdownAlerts
                              ? "translate-x-5"
                              : "translate-x-1"
                          }`}
                        />
                      </button>
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                          Significant Drawdown
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          When portfolio drops below drawdown threshold
                        </p>
                      </div>
                    </div>
                    <div className="w-16 flex justify-center">
                      <span
                        className={`text-xs ${localSettings.drawdownAlerts && localSettings.browserNotifications && browserPermission === "granted" ? "text-blue-600 dark:text-blue-400" : "text-gray-300 dark:text-gray-600"}`}
                      >
                        {localSettings.drawdownAlerts &&
                        localSettings.browserNotifications &&
                        browserPermission === "granted"
                          ? "✓"
                          : "—"}
                      </span>
                    </div>
                    <div className="w-12 flex justify-center">
                      <span
                        className={`text-xs ${localSettings.drawdownAlerts && localSettings.emailNotifications ? "text-blue-600 dark:text-blue-400" : "text-gray-300 dark:text-gray-600"}`}
                      >
                        {localSettings.drawdownAlerts &&
                        localSettings.emailNotifications
                          ? "✓"
                          : "—"}
                      </span>
                    </div>
                  </div>

                  {/* Large Deposit — fund manager only */}
                  {user.role === "fund_manager" && (
                    <div className="grid grid-cols-[1fr_auto_auto] gap-4 items-center px-4 py-3 border-t border-gray-100 dark:border-gray-700">
                      <div className="flex items-start gap-3">
                        <button
                          onClick={() =>
                            setLocalSettings((s) => ({
                              ...s,
                              depositAlerts: !s.depositAlerts,
                            }))
                          }
                          className={`relative inline-flex h-5 w-9 flex-shrink-0 mt-0.5 items-center rounded-full transition-colors ${
                            localSettings.depositAlerts
                              ? "bg-blue-600"
                              : "bg-gray-200 dark:bg-gray-600"
                          }`}
                        >
                          <span
                            className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                              localSettings.depositAlerts
                                ? "translate-x-5"
                                : "translate-x-1"
                            }`}
                          />
                        </button>
                        <div>
                          <p className="text-sm font-medium text-gray-900 dark:text-white">
                            Large Deposit
                          </p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            When a deposit into your fund exceeds threshold
                          </p>
                        </div>
                      </div>
                      <div className="w-16 flex justify-center">
                        <span className="text-xs text-gray-300 dark:text-gray-600">
                          —
                        </span>
                      </div>
                      <div className="w-12 flex justify-center">
                        <span
                          className={`text-xs ${localSettings.depositAlerts && localSettings.emailNotifications ? "text-blue-600 dark:text-blue-400" : "text-gray-300 dark:text-gray-600"}`}
                        >
                          {localSettings.depositAlerts &&
                          localSettings.emailNotifications
                            ? "✓"
                            : "—"}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* System Alerts — always on, no channels */}
                  <div className="grid grid-cols-[1fr_auto_auto] gap-4 items-center px-4 py-3 border-t border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/30">
                    <div className="flex items-start gap-3">
                      <span className="text-xs font-medium text-green-600 dark:text-green-400 bg-green-50 dark:bg-green-900/30 px-2 py-0.5 rounded-full flex-shrink-0 mt-0.5">
                        Always
                      </span>
                      <div>
                        <p className="text-sm font-medium text-gray-900 dark:text-white">
                          System Alerts
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">
                          Platform updates and maintenance notices
                        </p>
                      </div>
                    </div>
                    <div className="w-16 flex justify-center">
                      <span className="text-xs text-gray-300 dark:text-gray-600">
                        —
                      </span>
                    </div>
                    <div className="w-12 flex justify-center">
                      <span className="text-xs text-gray-300 dark:text-gray-600">
                        —
                      </span>
                    </div>
                  </div>
                </div>

                {/* ── Thresholds ── */}
                <h3 className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider mb-3">
                  Thresholds
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Performance (%)
                    </label>
                    <input
                      type="number"
                      value={localSettings.performanceThreshold}
                      onChange={(e) =>
                        setLocalSettings((s) => ({
                          ...s,
                          performanceThreshold: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700 text-sm"
                      placeholder="5"
                      min="1"
                      max="100"
                    />
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Trigger when gain/loss exceeds this %
                    </p>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                      Drawdown (%)
                    </label>
                    <input
                      type="number"
                      value={localSettings.drawdownThreshold}
                      onChange={(e) =>
                        setLocalSettings((s) => ({
                          ...s,
                          drawdownThreshold: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700 text-sm"
                      placeholder="10"
                      min="1"
                      max="100"
                    />
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      Trigger when portfolio drops this % from peak
                    </p>
                  </div>
                  {user.role === "fund_manager" && (
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                        Large Deposit ({currencySymbol})
                      </label>
                      <input
                        type="number"
                        value={localSettings.depositThreshold}
                        onChange={(e) =>
                          setLocalSettings((s) => ({
                            ...s,
                            depositThreshold: e.target.value,
                          }))
                        }
                        className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 text-gray-900 dark:text-gray-100 bg-white dark:bg-gray-700 text-sm"
                        placeholder="100000"
                        min="0"
                      />
                      <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        Trigger when a single deposit exceeds this amount
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Save Button */}
            <div className="flex items-center justify-between">
              <div>
                {saved && (
                  <p className="text-sm text-green-600 dark:text-green-400 flex items-center">
                    <svg
                      className="w-5 h-5 mr-1"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M5 13l4 4L19 7"
                      />
                    </svg>
                    Settings saved successfully
                  </p>
                )}
              </div>
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-6 py-2 bg-blue-600 text-white font-medium rounded-md hover:bg-blue-700 
                         focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500
                         disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
              >
                {saving ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </main>
      </div>
    </PageTransition>
  );
}
