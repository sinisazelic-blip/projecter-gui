import { cookies } from "next/headers";
import { type NextRequest, NextResponse } from "next/server";
import { COOKIE_NAME, verifySessionToken } from "@/lib/auth/session";
import { sendEmail } from "@/lib/email/mailer";

export const dynamic = "force-dynamic";

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(COOKIE_NAME)?.value;
    const session = token ? verifySessionToken(token) : null;
    if (!session) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }

    const { id } = await context.params;
    const fakturaId = Number(id);
    if (!Number.isFinite(fakturaId) || fakturaId <= 0) {
      return NextResponse.json({ ok: false, error: "Neispravan ID fakture." }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const to = String(body?.to || "").trim();
    const subject = String(body?.subject || "").trim();
    const text = String(body?.text || "").trim();

    if (!to || !to.includes("@")) {
      return NextResponse.json(
        { ok: false, error: "Unesite ispravnu email adresu primaoca." },
        { status: 400 },
      );
    }
    if (!subject || !text) {
      return NextResponse.json(
        { ok: false, error: "Predmet i tekst poruke su obavezni." },
        { status: 400 },
      );
    }

    const htmlParagraphs = escapeHtml(text)
      .split(/\n{2,}/)
      .map((p) => `<p style="margin:0 0 12px 0;line-height:1.55;">${p.replace(/\n/g, "<br/>")}</p>`)
      .join("");

    const html = `
      <div style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;color:#1e293b;max-width:640px;">
        ${htmlParagraphs}
        <hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 12px 0;" />
        <div style="font-size:11px;color:#64748b;">
          Studio TAF · Evidencija faktura i autorskih prava
        </div>
      </div>
    `;

    const res = await sendEmail({
      to,
      subject,
      html,
      text,
      replyTo: "info@fluxa.ba",
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: res.error || "Slanje emaila nije uspjelo. Provjerite RESEND_API_KEY ili SMTP postavke.",
        },
        { status: 502 },
      );
    }

    return NextResponse.json({ ok: true, messageId: res.messageId || null });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || "Greška pri slanju podsjetnika." },
      { status: 500 },
    );
  }
}
