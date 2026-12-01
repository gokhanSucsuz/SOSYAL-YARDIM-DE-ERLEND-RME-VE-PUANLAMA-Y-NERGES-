import crypto from "crypto";
import { NextResponse } from "next/server";
import { SignJWT } from "jose";
import bcrypt from "bcryptjs";
import connectToDatabase from "@/lib/mongodb";
import User from "@/models/User";
import { encryptSession } from "@/lib/auth";
import { verifyPanelJwt, signGateCookie } from "@/lib/ssoGate";

function getPublicOrigin(req: Request, url: URL): string {
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || url.protocol.replace(":", "") || "https";
  const host = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || req.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

function mapPanelRoleToPuanlamaRole(userRole?: string, legacyRole?: string): "superadmin" | "manager" | "personnel" {
  if (userRole === "superadmin" || userRole === "admin" || legacyRole === "panel_admin") {
    return "superadmin";
  }
  if (userRole === "manager" || legacyRole === "panel_manager") {
    return "manager";
  }
  return "personnel";
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const publicOrigin = getPublicOrigin(req, url);
  const secret = process.env.PANEL_SSO_SECRET;

  if (!secret) {
    return NextResponse.redirect(`${publicOrigin}/`);
  }

  const token = url.searchParams.get("token");
  if (!token) {
    return NextResponse.redirect(`${publicOrigin}/yetkisiz-erisim`);
  }

  const hostHeader = req.headers.get("x-forwarded-host") || req.headers.get("host") || url.host;
  const payload = await verifyPanelJwt(token, secret, hostHeader);

  if (!payload) {
    return NextResponse.redirect(`${publicOrigin}/yetkisiz-erisim`);
  }

  const username = (payload.username || "").trim().toLowerCase();
  if (!username) {
    return NextResponse.redirect(`${publicOrigin}/yetkisiz-erisim`);
  }

  const email = (payload.email || payload.sub || "edirnesydv@gmail.com").toLowerCase();
  const mappedRole = mapPanelRoleToPuanlamaRole(payload.userRole, payload.role);
  const fullName = (payload.name || username).trim();

  const { cookieValue, maxAge } = await signGateCookie(
    {
      email,
      uid: payload.uid,
      username,
      sid: payload.sid,
      tv: payload.tv,
      sessionExp: payload.sessionExp,
      mode: payload.mode,
    },
    secret
  );

  await connectToDatabase();

  const escapedUsername = username.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let user = await User.findOne({
    email: { $regex: new RegExp(`^${escapedUsername}$`, "i") },
  });

  if (!user) {
    user = await User.findOne({
      email: { $regex: new RegExp(`^${escapedUsername}@`, "i") },
    });
  }

  if (!user && username === "gokhan") {
    user =
      (await User.findOne({ email: { $regex: /^gokhansucsuz@gmail\.com$/i } })) ||
      (await User.findOne({ role: "superadmin" }));
  }

  if (!user && (username === "mudur" || username === "müdür") && mappedRole === "manager") {
    user = await User.findOne({ email: { $regex: /^edirnesydv@gmail\.com$/i } });
  }

  if (!user) {
    const allUsers = await User.find({});
    const targetNameLower = fullName.toLocaleLowerCase("tr-TR");
    for (const candidate of allUsers) {
      if (
        candidate.name &&
        String(candidate.name).trim().toLocaleLowerCase("tr-TR") === targetNameLower
      ) {
        user = candidate;
        break;
      }
    }
  }

  if (!user) {
    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), salt);
    user = new User({
      email: username,
      name: fullName,
      role: mappedRole,
      passwordHash: hash,
      forcePasswordReset: false,
      isTwoFactorEnabled: false,
      failedLoginAttempts: 0,
      lockUntil: null,
    });
    await user.save();
  } else if (user.role !== mappedRole) {
    // mongoose-field-encryption re-encrypts user.name on save; preserve plain name first
    const plainName = user.name || fullName;
    user.name = plainName;
    user.role = mappedRole;
    await user.save();
  }

  const resolvedUserId = user.id || user._id.toString();
  const resolvedUserName = user.name || fullName;
  const resolvedUserEmail = user.email || username;

  const sessionToken = await encryptSession({
    id: resolvedUserId,
    email: resolvedUserEmail,
    username,
    name: resolvedUserName,
    role: mappedRole,
    needsSetup: false,
    requires2FA: false,
  });

  const jwtKey = new TextEncoder().encode(process.env.JWT_SECRET || "super_secret_fallback");
  const googleGateToken = await new SignJWT({
    isGoogleVerified: true,
    email: "edirnesydv@gmail.com",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(jwtKey);

  const isSecure = publicOrigin.startsWith("https://") || process.env.NODE_ENV === "production";
  const persistentMaxAge = Math.max(maxAge, 30 * 24 * 3600);

  const res = NextResponse.redirect(`${publicOrigin}/`);
  res.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.cookies.set("vakif_panel_gate", cookieValue, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    maxAge,
  });
  res.cookies.set("session", sessionToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    maxAge: persistentMaxAge,
  });
  res.cookies.set("google_gate_session", googleGateToken, {
    httpOnly: true,
    secure: isSecure,
    sameSite: "lax",
    path: "/",
    maxAge: persistentMaxAge,
  });

  return res;
}
