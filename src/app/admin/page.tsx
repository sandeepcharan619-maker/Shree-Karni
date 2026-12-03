import AdminDashboardOverview from "@/components/admin/AdminDashboardOverview";
import { getAdminDashboardData } from "@/lib/adminStats";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const fetchCache = "force-no-store";

export default async function AdminDashboard() {
  const {
    stats,
    recentBookings,
    recentPayments,
    enrichedProjects,
    recentNotifications,
    pendingKycCount,
  } = await getAdminDashboardData();

  return (
    <AdminDashboardOverview
      stats={stats}
      recentBookings={recentBookings}
      recentPayments={recentPayments}
      projects={enrichedProjects}
      recentNotifications={recentNotifications as any}
      pendingKycCount={pendingKycCount}
    />
  );
}
