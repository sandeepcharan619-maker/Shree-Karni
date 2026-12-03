import { prisma } from "@/lib/prisma";

export const ASSOCIATE_FILTER = {
  NOT: {
    OR: [
      { role: "ADMIN" },
      { username: "admin" },
      { memberId: "SKRADMIN" },
    ],
  },
};

export interface AdminDashboardStats {
  totalProjects: number;
  totalPlots: number;
  availablePlots: number;
  bookedPlots: number;
  soldPlots: number;
  totalSalesValue: number;
  totalCollected: number;
  pendingPayments: number;
  totalAssociates: number;
  totalCommission: number;
}

export async function getAdminDashboardData() {
  const [
    projects,
    allPlots,
    salesAggregate,
    paymentsAggregate,
    bookingsAggregate,
    totalAssociates,
    incentivesAggregate,
    recentBookings,
    recentPayments,
    recentNotifications,
    pendingKycCount,
  ] = await Promise.all([
    prisma.project.findMany({
      include: {
        plots: {
          select: { id: true, status: true, totalPrice: true },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.plot.findMany({
      select: { id: true, status: true, totalPrice: true },
    }),
    prisma.sale.aggregate({
      _sum: { saleAmount: true },
    }),
    prisma.payment.aggregate({
      where: { status: "SUCCESS" },
      _sum: { amount: true },
    }),
    prisma.booking.aggregate({
      where: { status: "CONFIRMED" },
      _sum: { balanceAmount: true },
    }),
    prisma.user.count({ where: ASSOCIATE_FILTER }),
    prisma.incentive.aggregate({
      where: { status: { in: ["APPROVED", "PAID"] } },
      _sum: { amount: true },
    }),
    prisma.booking.findMany({
      take: 8,
      orderBy: { createdAt: "desc" },
      include: {
        plot: { select: { plotNumber: true, sizeGaj: true, projectName: true } },
      },
    }),
    prisma.payment.findMany({
      take: 8,
      orderBy: { receiptDate: "desc" },
      include: {
        customer: { select: { name: true, customerId: true } },
        plot: { select: { plotNumber: true } },
      },
    }),
    prisma.notification.findMany({
      take: 12,
      orderBy: { createdAt: "desc" },
    }),
    prisma.user.count({
      where: {
        ...ASSOCIATE_FILTER,
        kycStatus: "PENDING",
        OR: [
          { aadhaarDocUrl: { not: null } },
          { panDocUrl: { not: null } },
          { photoDocUrl: { not: null } },
          { addressDocUrl: { not: null } },
          { bankDocUrl: { not: null } },
        ],
      },
    }),
  ]);

  const totalProjects = projects.length;
  const totalPlots = allPlots.length;
  const availablePlots = allPlots.filter((p) => p.status === "AVAILABLE").length;
  const bookedPlots = allPlots.filter(
    (p) => p.status === "BOOKED" || p.status === "RESERVED"
  ).length;
  const soldPlots = allPlots.filter((p) => p.status === "SOLD").length;

  const totalSalesValue =
    (salesAggregate._sum.saleAmount || 0) +
    allPlots
      .filter((p) => p.status === "BOOKED")
      .reduce((sum, p) => sum + p.totalPrice, 0);

  const totalCollected = paymentsAggregate._sum.amount || 0;
  const pendingPayments = bookingsAggregate._sum.balanceAmount || 0;
  const totalCommission = incentivesAggregate._sum.amount || 0;

  const enrichedProjects = projects.map((proj) => ({
    ...proj,
    plotsCount: proj.plots.length,
    availableCount: proj.plots.filter((p) => p.status === "AVAILABLE").length,
    soldCount: proj.plots.filter((p) => p.status === "SOLD").length,
  }));

  const stats: AdminDashboardStats = {
    totalProjects,
    totalPlots,
    availablePlots,
    bookedPlots,
    soldPlots,
    totalSalesValue,
    totalCollected,
    pendingPayments,
    totalAssociates,
    totalCommission,
  };

  return {
    stats,
    recentBookings,
    recentPayments,
    enrichedProjects,
    recentNotifications,
    pendingKycCount,
  };
}
