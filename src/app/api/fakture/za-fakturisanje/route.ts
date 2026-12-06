import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import {
  SQL_BILL_TO_KRAJNJI_KLIJENT_ID,
  SQL_BILL_TO_NARUCILAC_ID,
  SQL_DEAL_JOIN,
} from "@/lib/fakture/deal-bill-to";

function parseISODateOnly(v: string | null): string | null {
  if (!v) return null;
  // očekujemo YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  return null;
}

export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);

    const narucilac_id = searchParams.get("narucilac_id");
    const od = parseISODateOnly(searchParams.get("od"));
    const doD = parseISODateOnly(searchParams.get("do"));

    const where: string[] = [];
    const params: any[] = [];

    // samo status 8 (Zatvoren)
    where.push("p.status_id = 8");
    // ProBono projekti se nikad ne fakturišu
    where.push("(COALESCE(p.pro_bono, 0) = 0)");

    if (narucilac_id && Number(narucilac_id) > 0) {
      where.push(`${SQL_BILL_TO_NARUCILAC_ID} = ?`);
      params.push(Number(narucilac_id));
    }

    // period filter po closed_at (projekti bez audit zapisa ostaju u listi kad nema filtera)
    if (od) {
      where.push("(a.closed_at >= ? OR a.closed_at IS NULL)");
      params.push(`${od} 00:00:00`);
    }
    if (doD) {
      where.push("(a.closed_at <= ? OR a.closed_at IS NULL)");
      params.push(`${doD} 23:59:59`);
    }

    const sql = `
      SELECT
        p.projekat_id,
        COALESCE(NULLIF(TRIM(i.radni_naziv), ''), p.radni_naziv) AS radni_naziv,
        p.radni_naziv AS projekat_radni_naziv,
        i.inicijacija_id AS deal_id,
        ${SQL_BILL_TO_NARUCILAC_ID} AS narucilac_id,
        kn.naziv_klijenta AS narucilac_naziv,
        kn.drzava AS narucilac_drzava,
        ${SQL_BILL_TO_KRAJNJI_KLIJENT_ID} AS krajnji_klijent_id,
        kk.naziv_klijenta AS klijent_naziv,
        a.closed_at,
        vf.budzet_planirani,
        CASE
          WHEN COALESCE(kn.drzava,'') <> 'BiH' THEN NULL
          WHEN vf.budzet_planirani IS NULL THEN NULL
          ELSE ROUND(vf.budzet_planirani * 1.17, 2)
        END AS sa_pdv_km
      FROM projekti p
      ${SQL_DEAL_JOIN}
      LEFT JOIN (
        SELECT projekat_id, MIN(created_at) AS closed_at
        FROM project_audit
        WHERE action = 'PROJECT_CLOSE'
        GROUP BY projekat_id
      ) a ON a.projekat_id = p.projekat_id
      LEFT JOIN klijenti kn ON kn.klijent_id = ${SQL_BILL_TO_NARUCILAC_ID}
      LEFT JOIN klijenti kk ON kk.klijent_id = ${SQL_BILL_TO_KRAJNJI_KLIJENT_ID}
      LEFT JOIN vw_projekti_finansije vf ON vf.projekat_id = p.projekat_id
      WHERE ${where.join(" AND ")}
      ORDER BY a.closed_at DESC, p.projekat_id DESC
    `;

    const items = await query(sql, params);

    const narucioci = await query(
      `
        SELECT DISTINCT
          k.klijent_id,
          k.naziv_klijenta,
          k.drzava
        FROM projekti p
        ${SQL_DEAL_JOIN}
        JOIN klijenti k ON k.klijent_id = ${SQL_BILL_TO_NARUCILAC_ID}
        WHERE p.status_id = 8
          AND (COALESCE(p.pro_bono, 0) = 0)
          AND ${SQL_BILL_TO_NARUCILAC_ID} IS NOT NULL
        ORDER BY k.naziv_klijenta ASC
      `,
    );

    return NextResponse.json({ ok: true, items, narucioci }, { status: 200 });
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message ?? "Unknown error" },
      { status: 500 },
    );
  }
}
