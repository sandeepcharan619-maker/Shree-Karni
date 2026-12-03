"use client";

import { useState, useEffect } from "react";
import {
  LayoutDashboard,
  Users,
  Compass,
  MapPin,
  Banknote,
  Plus,
  Building2,
  TrendingUp,
} from "lucide-react";
import CrmDashboardOverview from "./CrmDashboardOverview";
import CrmLeadsManager, { LeadItem } from "./CrmLeadsManager";
import CrmPropertyMatcher, { PlotMatchItem } from "./CrmPropertyMatcher";
import AssociatesManager, { AssociateItem } from "@/components/AssociatesManager";
import PlotsManager, { PlotItem } from "@/components/PlotsManager";
import RecentSalesActivity from "@/app/admin/RecentSalesActivity";
import CrmLeadModal from "./CrmLeadModal";
import {
  mergeWithLocalCache,
  saveToLocalCache,
  removeFromLocalCache,
  updateInLocalCache,
} from "@/lib/associatesCache";

export default function AdminCrmSuite({
  initialTab = "crm_overview",
  initialLeads = [],
  initialPlots = [],
  initialAssociates = [],
  initialRecentSales = [],
  totalAssociatesCount = 0,
  availablePlotsCount = 0,
}: {
  initialTab?: string;
  initialLeads: LeadItem[];
  initialPlots: PlotItem[];
  initialAssociates: AssociateItem[];
  initialRecentSales: any[];
  totalAssociatesCount: number;
  availablePlotsCount: number;
}) {
  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [leads, setLeads] = useState<LeadItem[]>(initialLeads);
  const [matchedLead, setMatchedLead] = useState<LeadItem | null>(null);
  const [associates, setAssociates] = useState<AssociateItem[]>(initialAssociates);

  // Sync associates when initialAssociates prop updates
  useEffect(() => {
    if (initialAssociates) {
      setAssociates(mergeWithLocalCache(initialAssociates));
    }
  }, [initialAssociates]);

  // Keep associates synced with skr-associate-added/updated/deleted events, BroadcastChannel, and live polling
  useEffect(() => {
    const handleAssociateAdded = (e: any) => {
      const newAssoc = e.detail;
      if (newAssoc) {
        saveToLocalCache(newAssoc);
        setAssociates((prev) => {
          const cleanMemberId = (newAssoc.memberId || "").toUpperCase();
          const cleanId = (newAssoc.id || "").toUpperCase();
          return [
            newAssoc,
            ...prev.filter(
              (a) =>
                (a.memberId || "").toUpperCase() !== cleanMemberId &&
                (a.id || "").toUpperCase() !== cleanId
            ),
          ];
        });
      }
    };

    const handleAssociateDeleted = (e: any) => {
      const { id, memberId } = e.detail || {};
      if (id || memberId) removeFromLocalCache(id, memberId);
      setAssociates((prev) =>
        prev.filter((a) => {
          if (id && a.id === id) return false;
          if (memberId && (a.memberId || "").toUpperCase() === (memberId || "").toUpperCase()) return false;
          return true;
        })
      );
    };

    const handleAssociateUpdated = (e: any) => {
      const updated = e.detail;
      if (updated && (updated.id || updated.memberId)) {
        updateInLocalCache(updated.id, updated);
        setAssociates((prev) =>
          prev.map((a) =>
            a.id === updated.id || (a.memberId && a.memberId === updated.memberId)
              ? { ...a, ...updated }
              : a
          )
        );
      }
    };

    window.addEventListener("skr-associate-added", handleAssociateAdded);
    window.addEventListener("skr-associate-deleted", handleAssociateDeleted);
    window.addEventListener("skr-associate-updated", handleAssociateUpdated);

    // Cross-tab real-time sync
    let channel: BroadcastChannel | null = null;
    try {
      if (typeof window !== "undefined" && "BroadcastChannel" in window) {
        channel = new BroadcastChannel("shreekarni_associates_channel");
        channel.onmessage = (event) => {
          if (event.data?.type === "ASSOCIATE_REGISTERED" && event.data.user) {
            handleAssociateAdded({ detail: event.data.user });
          } else if (event.data?.type === "ASSOCIATE_DELETED") {
            handleAssociateDeleted({ detail: { id: event.data.id, memberId: event.data.memberId } });
          } else if (event.data?.type === "ASSOCIATE_UPDATED") {
            fetchAssociatesFromApi();
          }
        };
      }
    } catch {}

    // Server-Sent Events for instant live push
    let sse: EventSource | null = null;
    try {
      sse = new EventSource("/api/admin/events");
      sse.addEventListener("associate_registered", (event: any) => {
        try {
          const user = JSON.parse(event.data);
          if (user) {
            handleAssociateAdded({ detail: user });
          }
        } catch {
          fetchAssociatesFromApi();
        }
      });
      sse.addEventListener("associate_deleted", (event: any) => {
        try {
          const data = JSON.parse(event.data);
          handleAssociateDeleted({ detail: data });
        } catch {
          fetchAssociatesFromApi();
        }
      });
      sse.addEventListener("associate_updated", () => {
        fetchAssociatesFromApi();
      });
      sse.onerror = () => {
        if (sse) { sse.close(); sse = null; }
      };
    } catch {}

    const fetchAssociatesFromApi = () => {
      fetch(`/api/admin/associates?_t=${Date.now()}`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (Array.isArray(data)) {
            setAssociates(mergeWithLocalCache(data));
          }
        })
        .catch(() => {});
    };

    // Immediate fetch on initial mount and when user switches back to window
    fetchAssociatesFromApi();
    window.addEventListener("focus", fetchAssociatesFromApi);

    // 4-second live poll fallback
    const pollInterval = setInterval(fetchAssociatesFromApi, 4000);

    return () => {
      window.removeEventListener("focus", fetchAssociatesFromApi);
      window.removeEventListener("skr-associate-added", handleAssociateAdded);
      window.removeEventListener("skr-associate-deleted", handleAssociateDeleted);
      window.removeEventListener("skr-associate-updated", handleAssociateUpdated);
      if (channel) channel.close();
      if (sse) sse.close();
      clearInterval(pollInterval);
    };
  }, []);

  const [isAddLeadOpen, setIsAddLeadOpen] = useState(false);

  const sponsorOptions = associates.map((a) => ({
    id: a.id,
    name: a.name,
    memberId: a.memberId,
  }));

  const handleOpenMatcherForLead = (lead: LeadItem) => {
    setMatchedLead(lead);
    setActiveTab("matching");
  };

  const navTabs = [
    { id: "crm_overview", label: "CRM Overview", icon: LayoutDashboard },
    { id: "leads", label: "Leads & Enquiries", icon: Users, badge: leads.length },
    { id: "matching", label: "Property Matcher", icon: Compass },
    { id: "associates", label: "Associates Network", icon: Users, badge: associates.length },
    { id: "plots", label: "Plots Inventory", icon: MapPin, badge: availablePlotsCount },
    { id: "sales", label: "Sales Activity", icon: Banknote },
  ];

  return (
    <div className="space-y-6">
      {/* Top Banner with Quick CRM Triggers */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-xl shadow-xs border border-gray-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
              Real Estate CRM Active
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-gray-900 mt-1">
            Admin CRM Control Suite
          </h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Manage inquiries, match property inventory, track sales performance, and oversee associate team
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setIsAddLeadOpen(true)}
            className="flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold px-3.5 py-2 rounded-lg text-xs transition shadow-xs cursor-pointer"
          >
            <Plus size={15} />
            <span>+ New Lead</span>
          </button>
        </div>
      </div>

      {/* Main CRM Navigation Bar */}
      <div className="bg-white rounded-xl shadow-xs border border-gray-200 p-1.5 flex items-center gap-1 overflow-x-auto">
        {navTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap cursor-pointer ${
                isActive
                  ? "bg-[#0a1628] text-white shadow-xs"
                  : "text-gray-600 hover:text-gray-900 hover:bg-gray-100"
              }`}
            >
              <Icon size={15} className={isActive ? "text-yellow-400" : "text-gray-500"} />
              <span>{tab.label}</span>
              {typeof tab.badge === "number" && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                    isActive ? "bg-white/20 text-white" : "bg-gray-200 text-gray-700"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div>
        {/* 1. CRM Overview */}
        {activeTab === "crm_overview" && (
          <CrmDashboardOverview
            leads={leads}
            totalPlots={initialPlots.length}
            availablePlots={availablePlotsCount}
            associates={sponsorOptions}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        )}

        {/* 2. Leads & Enquiries Pipeline */}
        {activeTab === "leads" && (
          <CrmLeadsManager
            initialLeads={leads}
            associates={sponsorOptions}
            onOpenMatcher={handleOpenMatcherForLead}
          />
        )}

        {/* 3. Property Matcher */}
        {activeTab === "matching" && (
          <CrmPropertyMatcher
            availablePlots={
              initialPlots.filter((p) => p.status === "AVAILABLE") as any
            }
            leads={leads}
            selectedLead={matchedLead}
          />
        )}

        {/* 4. Associates Network */}
        {activeTab === "associates" && (
          <div className="bg-white p-6 rounded-xl shadow-xs border border-gray-200">
            <AssociatesManager
              initialAssociates={associates}
              title="All Associates Network"
              subtitle="Manage sales team members, view downlines, update rank tiers, and edit member options"
            />
          </div>
        )}

        {/* 5. Plots Inventory */}
        {activeTab === "plots" && (
          <div className="bg-white p-6 rounded-xl shadow-xs border border-gray-200">
            <PlotsManager
              initialPlots={initialPlots as any}
              initialAssociates={sponsorOptions}
              title="Plots Inventory Management"
              subtitle="Manage plot inventory, prices, status, and sales assignments"
            />
          </div>
        )}

        {/* 6. Sales Overview */}
        {activeTab === "sales" && (
          <RecentSalesActivity initialSales={initialRecentSales} />
        )}
      </div>

      {/* Global Add Lead Modal */}
      <CrmLeadModal
        isOpen={isAddLeadOpen}
        onClose={() => setIsAddLeadOpen(false)}
        associates={sponsorOptions}
        onSuccess={(newLead) => {
          setLeads((prev) => [newLead, ...prev]);
        }}
      />
    </div>
  );
}
