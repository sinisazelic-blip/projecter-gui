import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { buildLicenceWarnings } from "@/lib/licence-alerts/thresholds";
import { isLiveTenantStatus } from "@/lib/tenant-licence-status";
import { defaultModulesForFluxaPosPackage, type FluxaPosBasePackageId } from "@/lib/fluxapos-activation";
import {
  defaultModulesForJavneNabavkePackage,
  type JavneNabavkeBasePackageId,
} from "@/lib/javnenabavke-activation";
import {
  defaultModulesForFluxaXNetPackage,
  type FluxaXNetBasePackageId,
} from "@/lib/fluxaxnet-activation";
import {
  defaultModulesForLogistixPackage,
  type LogistixBasePackageId,
} from "@/lib/logistix-activation";
import {
  defaultModulesForFluxaScbPackage,
  resolveFluxaScbBillingMode,
  resolveFluxaScbTier,
  type FluxaScbBasePackageId,
} from "@/lib/fluxascb-activation";

export const dynamic = "force-dynamic";

type LicenceCheckTenantRow = {
  tenant_id: number;
  naziv: string;
  status: string;
  studio_licence_profile: string | null;
  soccs_tier: string | null;
  soccs_platform_scope: string | null;
  broj_blagajni: number | null;
  subscription_ends_at: string;
  days_until_end: number;
  meet_remaining: number;
};

function bearerToken(req: Request): string | null {
  const raw = req.headers.get("authorization")?.trim() ?? "";
  const m = /^Bearer\s+(\S+)/i.exec(raw);
  return m ? m[1].trim() : null;
}

function resolveNotAllowedReason(
  status: string,
  daysUntilEnd: number,
): "suspended" | "expired" | "disabled" {
  const st = status.trim().toUpperCase();
  if (st === "SUSPENDOVAN") return "suspended";
  if (st === "ISTEKLO" || !Number.isFinite(daysUntilEnd) || daysUntilEnd < 0) {
    return "expired";
  }
  return "disabled";
}

/**
 * Javna provjera licence za klijentske instance Fluxe, EnterSYS, FluxaPOS i JavneNabavke (Bearer = `tenants.licence_token`).
 */
export async function GET(req: Request) {
  const token = bearerToken(req);
  if (!token) {
    return NextResponse.json(
      {
        ok: false,
        allowed: false,
        reason: "invalid_token",
        warnings: [],
      },
      { status: 401 },
    );
  }

  try {
    const rows = await query<LicenceCheckTenantRow>(
      `SELECT
        t.tenant_id,
        t.naziv,
        t.status,
        t.studio_licence_profile,
        t.soccs_tier,
        t.soccs_platform_scope,
        COALESCE(t.broj_blagajni, 1) AS broj_blagajni,
        DATE_FORMAT(t.subscription_ends_at, '%Y-%m-%d') AS subscription_ends_at,
        DATEDIFF(t.subscription_ends_at, CURDATE()) AS days_until_end,
        (
          SELECT COUNT(*)
          FROM soccs_activation_codes sac
          WHERE sac.tenant_id = t.tenant_id
            AND sac.purpose = 'MEET_SESSION'
            AND UPPER(sac.status) = 'ISSUED'
            AND (sac.valid_until IS NULL OR sac.valid_until >= NOW())
        ) AS meet_remaining
       FROM tenants t
       WHERE t.licence_token = ? OR t.tenant_public_id = ?
       LIMIT 1`,
      [token, token],
    );
    const row = rows[0];
    if (!row) {
      return NextResponse.json(
        {
          ok: false,
          allowed: false,
          reason: "invalid_token",
          warnings: [],
        },
        { status: 401 },
      );
    }

    const st = String(row.status ?? "")
      .trim()
      .toUpperCase();
    const days = Number(row.days_until_end);
    const meetRem = Number(row.meet_remaining ?? 0);
    const hasSoccs = Boolean(String(row.soccs_tier ?? "").trim());

    const profile = String(row.studio_licence_profile ?? "").trim().toUpperCase();
    const currentDayOfMonth = new Date().getDate();
    // Za FluxaSCB (uključujući PILOT): 15 dana tolerancije nakon isteka datuma, nakon toga hard lock
    const isFluxaScb = profile === "FLUXASCB";
    const inScbGracePeriod = isFluxaScb && days < 0 && days >= -15 && isLiveTenantStatus(st) && st !== "SUSPENDOVAN";
    // Grace period za ostale: do 14. u mjesecu
    const inMonthlyGracePeriod = !isFluxaScb && currentDayOfMonth <= 14 && isLiveTenantStatus(st) && st !== "SUSPENDOVAN";
    const inGracePeriod = (inScbGracePeriod || days === -1 || (days < 0 && inMonthlyGracePeriod)) && isLiveTenantStatus(st);
    const dateOk = Number.isFinite(days) && days >= 0 && isLiveTenantStatus(st);
    const allowed = (dateOk || inScbGracePeriod || inMonthlyGracePeriod) && st !== "SUSPENDOVAN";

    const reason = allowed
      ? null
      : resolveNotAllowedReason(String(row.status ?? ""), days);

    const warnings = allowed
      ? buildLicenceWarnings({
          daysUntilEnd: days,
          meetRemaining: meetRem,
          hasSoccsTier: hasSoccs,
        })
      : [];

    if (inScbGracePeriod) {
      warnings.push({
        code: "GRACE_PERIOD_15D",
        severity: "warning",
      });
    } else if (inMonthlyGracePeriod && days < 0) {
      warnings.push({
        code: "GRACE_PERIOD_MONTHLY",
        severity: "warning",
      });
    } else if (inGracePeriod) {
      warnings.push({
        code: "GRACE_PERIOD_24H",
        severity: "warning",
      });
    }

    const scopeStr = String(row.soccs_platform_scope ?? "").trim();
    const activeScopeModules = scopeStr ? scopeStr.split(",").map((s) => s.trim()) : [];
    const hasScopeFilter = activeScopeModules.length > 0;

    let modules: Record<string, boolean>;

    if (profile === "FLUXAPOS") {
      const posPkg = (row.soccs_tier as FluxaPosBasePackageId) || "FLUXAPOS_START";
      const defaultMod = defaultModulesForFluxaPosPackage(posPkg);
      if (hasScopeFilter) {
        modules = {
          posCore: activeScopeModules.includes("posCore"),
          shiftEmail: activeScopeModules.includes("shiftEmail"),
          inventoryKuf: activeScopeModules.includes("inventoryKuf") || activeScopeModules.includes("kufAnalytics"),
          pocketWaiter: activeScopeModules.includes("pocketWaiter"),
          kdsKitchen: activeScopeModules.includes("kdsKitchen"),
          redomat: activeScopeModules.includes("redomat"),
          floorBuilder: activeScopeModules.includes("floorBuilder"),
          officeDelivery: activeScopeModules.includes("officeDelivery"),
          enterTicketing: activeScopeModules.includes("enterTicketing"),
          ticketMan: activeScopeModules.includes("ticketMan"),
          rfidDeposit: activeScopeModules.includes("rfidDeposit"),
          radioPlayer: activeScopeModules.includes("radioPlayer"),
          upravaCloud: activeScopeModules.includes("upravaCloud"),
          pantheonSync: activeScopeModules.includes("pantheonSync"),
        };
      } else {
        modules = defaultMod;
      }
    } else if (profile === "JAVNENABAVKE" || profile === "DOCENTRE") {
      const jnPkg =
        (row.soccs_tier as JavneNabavkeBasePackageId) || "JN_START";
      const defaultMod = defaultModulesForJavneNabavkePackage(jnPkg);
      if (hasScopeFilter) {
        modules = {
          protokolCore: activeScopeModules.includes("protokolCore"),
          vazniDokumenti: activeScopeModules.includes("vazniDokumenti"),
          planNabavki: activeScopeModules.includes("planNabavki"),
          rokovi: activeScopeModules.includes("rokovi"),
          ugovori: activeScopeModules.includes("ugovori"),
          partneri: activeScopeModules.includes("partneri"),
          plafoni: activeScopeModules.includes("plafoni"),
          pantheonSync: activeScopeModules.includes("pantheonSync"),
          izvjestaji: activeScopeModules.includes("izvjestaji"),
          digitalniPotpis: activeScopeModules.includes("digitalniPotpis"),
          potpisniUredjaji: activeScopeModules.includes("potpisniUredjaji"),
          zvanicnoDijeljenje: activeScopeModules.includes("zvanicnoDijeljenje"),
          cloudTunel: activeScopeModules.includes("cloudTunel"),
          multiUser: activeScopeModules.includes("multiUser"),
        };
      } else {
        modules = defaultMod;
      }
    } else if (profile === "FLUXAX_NET") {
      const netPkg =
        (row.soccs_tier as FluxaXNetBasePackageId) || "FLUXAX_STUDIO_MONTHLY";
      const defaultMod = defaultModulesForFluxaXNetPackage(netPkg);
      if (hasScopeFilter) {
        modules = {
          studioBridge: activeScopeModules.includes("studioBridge"),
          matrixEngine: activeScopeModules.includes("matrixEngine"),
          clientHub: activeScopeModules.includes("clientHub"),
          zeroBleed: activeScopeModules.includes("zeroBleed"),
          lanCollab: activeScopeModules.includes("lanCollab"),
        };
      } else {
        modules = defaultMod;
      }
    } else if (profile === "LOGISTIX") {
      const logistixPkg =
        (row.soccs_tier as LogistixBasePackageId) || "LOGISTIX_FLEET_MONTHLY";
      const defaultMod = defaultModulesForLogistixPackage(logistixPkg);
      if (hasScopeFilter) {
        modules = {
          flotaVozila: activeScopeModules.includes("flotaVozila"),
          dispecerNalozi: activeScopeModules.includes("dispecerNalozi"),
          cmrVault: activeScopeModules.includes("cmrVault"),
          b2bFiskal: activeScopeModules.includes("b2bFiskal"),
          vlasnickiTunel: activeScopeModules.includes("vlasnickiTunel"),
          paletniSaldo: activeScopeModules.includes("paletniSaldo"),
          tachoAetr: activeScopeModules.includes("tachoAetr"),
          preventivaServis: activeScopeModules.includes("preventivaServis"),
        };
      } else {
        modules = defaultMod;
      }
    } else if (profile === "FLUXASCB") {
      const scbPkg =
        (row.soccs_tier as FluxaScbBasePackageId) || "FLUXASCB_CORE_MONTHLY";
      const defaultMod = defaultModulesForFluxaScbPackage(scbPkg);
      if (hasScopeFilter) {
        modules = {
          scbCore: activeScopeModules.includes("scbCore"),
          waterpolo: activeScopeModules.includes("waterpolo"),
          marketing: activeScopeModules.includes("marketing"),
          cgiChroma: activeScopeModules.includes("cgiChroma"),
          laneDisplays: activeScopeModules.includes("laneDisplays"),
          medalCeremony: activeScopeModules.includes("medalCeremony"),
        };
      } else {
        modules = defaultMod;
      }
    } else {
      modules = {
        enterCore: !hasScopeFilter || activeScopeModules.includes("enterCore"),
        fluxaPos: !hasScopeFilter || activeScopeModules.includes("fluxaPos"),
        poolManager: !hasScopeFilter || activeScopeModules.includes("poolManager"),
        hallManager: !hasScopeFilter || activeScopeModules.includes("hallManager"),
        fieldManager: !hasScopeFilter || activeScopeModules.includes("fieldManager"),
        gymManager: !hasScopeFilter || activeScopeModules.includes("gymManager"),
        doorMan: !hasScopeFilter || activeScopeModules.includes("doorMan"),
        lockers: !hasScopeFilter || activeScopeModules.includes("lockers"),
        rentals: !hasScopeFilter || activeScopeModules.includes("rentals"),
        mojRadio: !hasScopeFilter || activeScopeModules.includes("mojRadio"),
        mojTv: !hasScopeFilter || activeScopeModules.includes("mojTv"),
        cctvGate: !hasScopeFilter || activeScopeModules.includes("cctvGate"),
        eventManager: activeScopeModules.includes("eventManager"),
        webShop: activeScopeModules.includes("webShop"),
      };
    }

    return NextResponse.json({
      ok: true,
      allowed,
      reason,
      tenant_id: row.tenant_id,
      naziv: row.naziv,
      status: st,
      studio_licence_profile: row.studio_licence_profile,
      subscription_ends_at: row.subscription_ends_at,
      days_until_end: days,
      meet_remaining: meetRem,
      soccs_tier: row.soccs_tier,
      soccs_platform_scope: row.soccs_platform_scope,
      fluxascb_tier: profile === "FLUXASCB" ? resolveFluxaScbTier(row.soccs_tier) : null,
      fluxascb_billing_mode: profile === "FLUXASCB" ? resolveFluxaScbBillingMode(row.soccs_tier) : null,
      broj_blagajni: row.broj_blagajni ?? 1,
      modules,
      warnings,
      in_grace_period: inGracePeriod,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[licence-check]", msg);
    return NextResponse.json(
      {
        ok: false,
        allowed: true,
        reason: null,
        warnings: [],
        error: "LICENCE_CHECK_UNAVAILABLE",
      },
      { status: 503 },
    );
  }
}
