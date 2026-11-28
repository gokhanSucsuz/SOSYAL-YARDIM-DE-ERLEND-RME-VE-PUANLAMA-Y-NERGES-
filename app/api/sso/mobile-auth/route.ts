import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { SignJWT } from "jose";
import { resolvePanelVerifyOrigin, signGateCookie } from "@/lib/ssoGate";

export const dynamic = "force-dynamic";

const APP_DISPLAY_NAME = "Sosyal Yardım Puanlama Mobil";

function signPanelRequest(secret: string, rawBody: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`)
    .digest("hex");
  return { timestamp, signature };
}

function getClientIp(req: NextRequest): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}

async function callPanelMobileAuth(
  secret: string,
  payload: Record<string, unknown>
): Promise<{ status: number; data: Record<string, unknown> }> {
  const rawBody = JSON.stringify(payload);
  const { timestamp, signature } = signPanelRequest(secret, rawBody);
  const origin = resolvePanelVerifyOrigin();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${origin}/api/sso/mobile-auth`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Panel-Verify-Timestamp": timestamp,
        "X-Panel-Verify-Signature": signature,
      },
      body: rawBody,
      cache: "no-store",
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(req: NextRequest) {
  const secret = process.env.PANEL_SSO_SECRET;
  if (!secret) {
    return NextResponse.json({ users: [], ssoDisabled: true });
  }

  try {
    const { status, data } = await callPanelMobileAuth(secret, {
      action: "list_users",
      appName: APP_DISPLAY_NAME,
      clientIp: getClientIp(req),
      clientUa: req.headers.get("user-agent") || "",
    });
    return NextResponse.json(data, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { users: [], error: "Merkezi Yönetim Paneline şu anda ulaşılamıyor." },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: NextRequest) {
  const secret = process.env.PANEL_SSO_SECRET;
  if (!secret) {
    return NextResponse.json({ status: "approved", redirectTo: "/login" });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Geçersiz istek verisi" }, { status: 400 });
  }

  const host =
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    req.nextUrl.host;

  try {
    const { status, data } = await callPanelMobileAuth(secret, {
      ...body,
      appName: APP_DISPLAY_NAME,
      targetHost: host,
      clientIp: getClientIp(req),
      clientUa: req.headers.get("user-agent") || "",
    });

    if (status === 200 && data.status === "approved" && data.gateClaims) {
      const claims = data.gateClaims as {
        email: string;
        uid?: string;
        username?: string;
        sid?: string;
        tv?: number;
        sessionExp?: number;
      };

      const email = (claims.email || "edirnesydv@gmail.com").toLowerCase();
      const { cookieValue, maxAge } = await signGateCookie(
        {
          email,
          uid: claims.uid,
          username: claims.username,
          sid: claims.sid,
          tv: claims.tv,
          sessionExp: claims.sessionExp,
          mode: "sso",
        },
        secret
      );

      const isProd = process.env.NODE_ENV === "production";
      const jwtKey = new TextEncoder().encode(
        process.env.JWT_SECRET || "super_secret_fallback"
      );
      const googleGateToken = await new SignJWT({
        isGoogleVerified: true,
        email,
      })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime(`${maxAge}s`)
        .sign(jwtKey);

      const res = NextResponse.json(
        {
          status: "approved",
          redirectTo: "/login",
          username: claims.username,
        },
        { headers: { "Cache-Control": "no-store" } }
      );

      res.cookies.set("vakif_panel_gate", cookieValue, {
        httpOnly: true,
        secure: isProd,
        sameSite: "lax",
        path: "/",
        maxAge,
      });

      res.cookies.set("google_gate_session", googleGateToken, {
        httpOnly: true,
        secure: isProd,
        sameSite: "lax",
        path: "/",
        maxAge,
      });

      return res;
    }

    return NextResponse.json(data, {
      status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      {
        error:
          "Merkezi Yönetim Paneline bağlanılamadı. Lütfen internet bağlantınızı kontrol edin.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}
