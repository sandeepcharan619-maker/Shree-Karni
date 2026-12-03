import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { generateNextMemberId } from "@/lib/memberId";
import { generateSafeUsername } from "@/lib/username";
import { broadcastAdminEvent } from "@/lib/sse";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function isAdmin(session: any): boolean {
  if (!session?.user) return false;
  const role = (session.user.role || "").toUpperCase();
  const username = (session.user.username || "").toLowerCase();
  const memberId = (session.user.memberId || "").toUpperCase();
  return role === "ADMIN" || username === "admin" || memberId === "SKRADMIN";
}

// GET: List all associates
export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    if (!isAdmin(session)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const associates = await prisma.user.findMany({
      where: {
        NOT: {
          OR: [
            { role: "ADMIN" },
            { username: "admin" },
            { memberId: "SKRADMIN" },
          ],
        },
      },
      select: {
        id: true,
        name: true,
        username: true,
        memberId: true,
        phone: true,
        email: true,
        role: true,
        rank: true,
        walletBalance: true,
        customDownline: true,
        customSalesGaj: true,
        isActive: true,
        createdAt: true,
        avatarUrl: true,
        aadhaarDocUrl: true,
        panDocUrl: true,
        photoDocUrl: true,
        addressDocUrl: true,
        bankDocUrl: true,
        referredById: true,
        referredBy: { select: { id: true, name: true, memberId: true } },
        _count: { select: { referrals: true, sales: true, leads: true, visitors: true } },
        aadhaarStatus: true,
        panStatus: true,
        photoStatus: true,
        addressStatus: true,
        bankDocStatus: true,
        kycStatus: true,
        kycRejectReason: true,
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(associates, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0",
      },
    });
  } catch (error) {
    console.error("Admin associates GET error:", error);
    return NextResponse.json({ error: "Failed to fetch associates" }, { status: 500 });
  }
}

// POST: Admin creates a new associate
export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!isAdmin(session)) {
      return NextResponse.json({ error: "Unauthorized: Admin access required" }, { status: 401 });
    }

    const body = await req.json();
    const {
      name,
      username,
      email,
      phone,
      password,
      rank = "Client Adviser",
      referredById = null,
      walletBalance = 0,
    } = body;

    if (!name || !name.trim()) {
      return NextResponse.json({ error: "Associate Full Name is required" }, { status: 400 });
    }
    if (!phone || !phone.trim()) {
      return NextResponse.json({ error: "Phone number is required" }, { status: 400 });
    }

    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    const cleanEmail = email && typeof email === "string" && email.trim() ? email.trim().toLowerCase() : null;
    const finalPassword = password && password.trim() ? password.trim() : "password123";

    // 1. Verify phone number does not already exist
    const digitsOnly = cleanPhone.replace(/[^0-9]/g, "");
    const standard10 = digitsOnly.length >= 10 ? digitsOnly.slice(-10) : "";
    const phoneQueries: any[] = [
      { phone: { equals: cleanPhone, mode: "insensitive" as const } },
      { phone: { equals: digitsOnly, mode: "insensitive" as const } },
    ];
    if (standard10.length === 10) {
      phoneQueries.push({ phone: { endsWith: standard10 } });
    }

    const existingPhone = await prisma.user.findFirst({
      where: { OR: phoneQueries },
      select: { id: true, memberId: true },
    });
    if (existingPhone) {
      return NextResponse.json(
        { error: `An associate with this phone number already exists (${existingPhone.memberId}).` },
        { status: 400 }
      );
    }

    // 2. Verify email does not already exist (if provided)
    if (cleanEmail) {
      const existingEmail = await prisma.user.findFirst({
        where: {
          email: { equals: cleanEmail, mode: "insensitive" as const },
        },
        select: { id: true, memberId: true },
      });
      if (existingEmail) {
        return NextResponse.json(
          { error: `An associate with this email address already exists (${existingEmail.memberId}).` },
          { status: 400 }
        );
      }
    }

    // Auto-generate collision-free safe username if blank or disambiguate if colliding
    const finalUsername = await generateSafeUsername(username, cleanName, cleanPhone, cleanEmail);

    // Verify sponsor / referredBy if provided
    let verifiedReferredById: string | null = null;
    let sponsorInfo: { id: string; name: string; memberId: string } | null = null;
    if (referredById && referredById.trim()) {
      const sponsor = await prisma.user.findUnique({
        where: { id: referredById.trim() },
        select: { id: true, name: true, memberId: true },
      });
      if (sponsor) {
        verifiedReferredById = sponsor.id;
        sponsorInfo = sponsor;
      }
    }

    // Generate safe, collision-free member ID (e.g. SKR00005)
    const memberId = await generateNextMemberId();
    const hashedPassword = await bcrypt.hash(finalPassword, 10);

    const newUser = await prisma.user.create({
      data: {
        name: cleanName,
        username: finalUsername,
        phone: cleanPhone,
        email: cleanEmail,
        password: hashedPassword,
        memberId,
        role: "ASSOCIATE",
        rank: rank || "Client Adviser",
        referredById: verifiedReferredById,
        walletBalance: typeof walletBalance === "number" ? walletBalance : parseFloat(walletBalance) || 0,
        isActive: true,
      },
    });

    try {
      revalidatePath("/admin");
      revalidatePath("/admin/associates");
      revalidatePath("/admin/reports");
      revalidatePath("/admin/settings");
      revalidatePath("/dashboard/team/direct");
      revalidatePath("/dashboard/team/downline");
    } catch {}

    const userPayload = {
      id: newUser.id,
      name: newUser.name,
      username: newUser.username,
      memberId: newUser.memberId,
      rank: newUser.rank,
      phone: newUser.phone,
      email: newUser.email,
      walletBalance: newUser.walletBalance,
      isActive: newUser.isActive,
      referredBy: sponsorInfo || (verifiedReferredById ? { id: verifiedReferredById } : null),
      _count: { referrals: 0, sales: 0 },
      createdAt: newUser.createdAt,
    };

    // Push SSE notification to all open admin browser tabs
    try {
      broadcastAdminEvent("associate_registered", userPayload);
    } catch {}

    return NextResponse.json({
      success: true,
      memberId: newUser.memberId,
      user: userPayload,
      message: `Associate ${newUser.name} created successfully with Member ID: ${newUser.memberId}`,
    });
  } catch (error: any) {
    console.error("Admin create associate error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to create associate" },
      { status: 500 }
    );
  }
}

// PATCH: Update associate details (status, rank, wallet, memberId, name, phone, sponsor, downline, sales, etc.)
export async function PATCH(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!isAdmin(session)) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const {
      id,
      memberId,
      name,
      phone,
      email,
      rank,
      referredById,
      customDownline,
      customSalesGaj,
      walletBalance,
      isActive,
      password,
    } = body;

    if (!id) {
      return NextResponse.json({ error: "Associate ID is required" }, { status: 400 });
    }

    // Find target user first
    const targetUser = await prisma.user.findFirst({
      where: {
        OR: [
          { id },
          { memberId: typeof memberId === "string" ? memberId : undefined },
        ],
      },
    });

    if (!targetUser) {
      return NextResponse.json({ error: "Associate not found" }, { status: 404 });
    }

    const updateData: any = {};

    // 1. Member ID
    if (memberId && typeof memberId === "string" && memberId.trim() !== "") {
      const cleanMemberId = memberId.trim().toUpperCase();
      if (cleanMemberId !== targetUser.memberId) {
        const existing = await prisma.user.findFirst({
          where: {
            memberId: cleanMemberId,
            NOT: { id: targetUser.id },
          },
        });
        if (existing) {
          return NextResponse.json(
            { error: `Member ID "${cleanMemberId}" is already taken by ${existing.name}` },
            { status: 400 }
          );
        }
        updateData.memberId = cleanMemberId;
      }
    }

    // 2. Name
    if (name && typeof name === "string") {
      updateData.name = name.trim();
    }

    // 3. Phone
    if (phone !== undefined) {
      updateData.phone = typeof phone === "string" ? phone.trim() : null;
    }

    // 4. Email
    if (email !== undefined) {
      updateData.email = email && typeof email === "string" ? email.trim() : null;
    }

    // 5. Rank
    if (rank && typeof rank === "string") {
      updateData.rank = rank;
    }

    // 6. Referred By / Sponsor
    if (referredById !== undefined) {
      if (!referredById || referredById === "" || referredById === "DIRECT" || referredById === "NONE") {
        updateData.referredById = null;
      } else {
        if (referredById === targetUser.id) {
          return NextResponse.json(
            { error: "An associate cannot be their own sponsor" },
            { status: 400 }
          );
        }
        const sponsor = await prisma.user.findUnique({
          where: { id: referredById },
        });
        if (sponsor) {
          updateData.referredById = sponsor.id;
        } else {
          updateData.referredById = null;
        }
      }
    }

    // 7. Custom Downline count override
    if (customDownline !== undefined) {
      if (customDownline === "" || customDownline === null) {
        updateData.customDownline = null;
      } else {
        const parsed = parseInt(String(customDownline), 10);
        updateData.customDownline = isNaN(parsed) ? null : Math.max(0, parsed);
      }
    }

    // 8. Custom Sales (GAJ) override
    if (customSalesGaj !== undefined) {
      if (customSalesGaj === "" || customSalesGaj === null) {
        updateData.customSalesGaj = null;
      } else {
        const parsed = parseFloat(String(customSalesGaj));
        updateData.customSalesGaj = isNaN(parsed) ? null : Math.max(0, parsed);
      }
    }

    // 9. Wallet Balance
    if (walletBalance !== undefined) {
      const parsedWallet = parseFloat(String(walletBalance));
      updateData.walletBalance = isNaN(parsedWallet) ? 0 : parsedWallet;
    }

    // 10. Status (Active / Inactive)
    if (typeof isActive === "boolean") {
      updateData.isActive = isActive;
    }

    // 11. Password reset
    if (password && typeof password === "string" && password.trim().length >= 6) {
      updateData.password = await bcrypt.hash(password.trim(), 10);
    }

    const updated = await prisma.user.update({
      where: { id: targetUser.id },
      data: updateData,
      include: {
        referredBy: { select: { id: true, name: true, memberId: true } },
        _count: { select: { referrals: true, sales: true } },
      },
    });

    try {
      revalidatePath("/admin");
      revalidatePath("/admin/associates");
      revalidatePath("/admin/reports");
      revalidatePath("/admin/settings");
      revalidatePath("/dashboard");
      revalidatePath("/dashboard/profile");
      revalidatePath("/dashboard/incentives/wallet");
      revalidatePath("/dashboard/team/tree");
      revalidatePath("/dashboard/team/direct");
      revalidatePath("/dashboard/team/downline");
    } catch {}

    try {
      broadcastAdminEvent("associate_updated", {
        id: updated.id,
        memberId: updated.memberId,
        kycStatus: updated.kycStatus,
      });
    } catch {}

    return NextResponse.json({
      success: true,
      message: `Associate ${updated.name} (${updated.memberId}) updated successfully`,
      user: {
        id: updated.id,
        memberId: updated.memberId,
        name: updated.name,
        username: updated.username,
        phone: updated.phone,
        email: updated.email,
        rank: updated.rank,
        walletBalance: updated.walletBalance,
        customDownline: updated.customDownline,
        customSalesGaj: updated.customSalesGaj,
        isActive: updated.isActive,
        referredById: updated.referredById,
        referredBy: updated.referredBy,
        _count: updated._count,
        createdAt: updated.createdAt,
      },
    });
  } catch (error: any) {
    console.error("Admin update associate error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to update associate" },
      { status: 500 }
    );
  }
}

// DELETE: Safely remove associate and clean up relation cascades
export async function DELETE(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!isAdmin(session)) {
      return NextResponse.json({ error: "Unauthorized: Admin access required" }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const id = body.id || req.nextUrl.searchParams.get("id");
    const memberId = body.memberId || req.nextUrl.searchParams.get("memberId");

    if (!id && !memberId) {
      return NextResponse.json({ error: "Associate ID or Member ID is required for deletion" }, { status: 400 });
    }

    // Find user by either id or memberId
    const target = await prisma.user.findFirst({
      where: {
        OR: [
          ...(id && !id.startsWith("local-") ? [{ id }] : []),
          ...(memberId ? [{ memberId }] : []),
        ],
      },
    });

    if (!target) {
      // If not present in DB (e.g. was local or already purged), treat as successfully deleted
      return NextResponse.json({
        success: true,
        message: "Associate removed successfully",
      });
    }

    if (target.role === "ADMIN") {
      return NextResponse.json({ error: "Cannot delete Administrator account" }, { status: 400 });
    }

    // Atomic cascade clean up using transaction
    await prisma.$transaction(async (tx) => {
      // 1. Unlink any associates who were referred by this user
      await tx.user.updateMany({
        where: { referredById: target.id },
        data: { referredById: null },
      });

      // 2. Unlink assigned plots, customers, bookings, and collected payments
      await tx.plot.updateMany({
        where: { assignedAssociateId: target.id },
        data: { assignedAssociateId: null },
      });

      await tx.customer.updateMany({
        where: { assignedAssociateId: target.id },
        data: { assignedAssociateId: null },
      });

      await tx.booking.updateMany({
        where: { associateId: target.id },
        data: { associateId: null },
      });

      await tx.payment.updateMany({
        where: { collectedById: target.id },
        data: { collectedById: null },
      });

      // 3. Delete incentive records
      await tx.incentive.deleteMany({
        where: { associateId: target.id },
      });

      // 4. Delete leads logged by this associate
      await tx.lead.deleteMany({
        where: { associateId: target.id },
      });

      // 5. Delete visitors logged by this associate
      await tx.visitor.deleteMany({
        where: { associateId: target.id },
      });

      // 6. Delete sales recorded under this associate
      await tx.sale.deleteMany({
        where: { soldById: target.id },
      });

      // 7. Delete the associate user account
      await tx.user.delete({
        where: { id: target.id },
      });
    });

    const totalAssociates = await prisma.user.count({
      where: {
        NOT: {
          OR: [
            { role: "ADMIN" },
            { username: "admin" },
            { memberId: "SKRADMIN" },
          ],
        },
      },
    });

    try {
      revalidatePath("/admin");
      revalidatePath("/admin/associates");
      revalidatePath("/admin/reports");
      revalidatePath("/admin/settings");
      revalidatePath("/admin/bookings");
      revalidatePath("/admin/customers");
      revalidatePath("/admin/plots");
      revalidatePath("/admin/sales");
      revalidatePath("/admin/incentives");
      revalidatePath("/dashboard");
      revalidatePath("/dashboard/team");
      revalidatePath("/dashboard/team/direct");
      revalidatePath("/dashboard/team/downline");
      revalidatePath("/dashboard/team/tree");
    } catch {}

    try {
      broadcastAdminEvent("associate_deleted", {
        id: target.id,
        memberId: target.memberId,
        totalAssociates,
      });
    } catch {}

    return NextResponse.json(
      {
        success: true,
        id: target.id,
        memberId: target.memberId,
        totalAssociates,
        message: `Associate ${target.name} (${target.memberId}) was permanently removed.`,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0",
        },
      }
    );
  } catch (error: any) {
    console.error("Admin delete associate error:", error);
    return NextResponse.json(
      { error: error?.message || "Failed to delete associate" },
      { status: 500 }
    );
  }
}
