/**
 * Pravna klauzula o zadržavanju autorskih i izvođačkih prava do potpune uplate
 * i predlošci za podsjetnike nakon isteka roka dospijeća (+5 i +15 dana).
 */

export function getRightsTransferClause(
  lang: "bh" | "en",
  rokDana?: number | null,
): string {
  const days = Number(rokDana);
  const hasDays = Number.isFinite(days) && days > 0;

  if (lang === "en") {
    const paymentPart = hasDays
      ? `Payment terms are ${days} days from the document date. `
      : "";
    return (
      `Rights Transfer Notice: ${paymentPart}` +
      `All copyrights, neighboring and performer rights, as well as the license for public communication and broadcasting of the delivered audio/video material, ` +
      `are transferred to the client only upon full settlement of the total amount. ` +
      `Until full payment is received, Studio TAF retains all proprietary rights to the delivered material.`
    );
  }

  const paymentPart = hasDays
    ? `Ugovoreni rok plaćanja je ${days} dana od dana izdavanja dokumenta. `
    : "";
  return (
    `Napomena o prenosu prava: ${paymentPart}` +
    `Sva autorska, srodna i izvođačka prava, kao i licenca za javno saopštavanje i emitovanje isporučenog audio/video materijala, ` +
    `prenose se na naručioca tek nakon uplate cjelokupnog iznosa. ` +
    `Do trenutka potpune isplate, Studio TAF zadržava sva imovinska prava na isporučenom materijalu.`
  );
}

export function buildRightsReminderEmail(params: {
  level: 1 | 2;
  lang: "bh" | "en";
  brojFakture: string;
  datumDospijeca: string;
  danaKasnjenja: number;
  iznos: string;
  nazivKlijenta: string;
}): { subject: string; body: string } {
  const {
    level,
    lang,
    brojFakture,
    datumDospijeca,
    danaKasnjenja,
    iznos,
    nazivKlijenta,
  } = params;

  if (lang === "en") {
    if (level === 1) {
      return {
        subject: `Payment & License Status Reminder — Invoice No. ${brojFakture}`,
        body:
          `Dear ${nazivKlijenta} team,\n\n` +
          `This is a polite reminder that Invoice No. ${brojFakture} (total amount: ${iznos}) fell due on ${datumDospijeca} (${danaKasnjenja} days ago).\n\n` +
          `In accordance with the standard terms stated on the offer and invoice, the transfer of copyrights, performer rights, and broadcasting/public communication license is activated upon recorded settlement of the full amount.\n\n` +
          `To ensure we close the licensing record for this campaign on time, could you please share the expected payment date?\n\n` +
          `Best regards,\nStudio TAF`,
      };
    }

    return {
      subject: `Notice of Unsettled Broadcasting Rights — Invoice No. ${brojFakture}`,
      body:
        `Dear ${nazivKlijenta} team,\n\n` +
        `As Invoice No. ${brojFakture} (total amount: ${iznos}, due date: ${datumDospijeca}) remains unpaid ${danaKasnjenja} days past due, please be advised that the broadcasting and public communication rights for the delivered material have not yet been transferred to the client.\n\n` +
        `In order for the material to be lawfully used and broadcast with settled rights, please arrange payment within 5 business days and send us the payment confirmation.\n\n` +
        `Sincerely,\nStudio TAF`,
    };
  }

  // BH / SR
  if (level === 1) {
    return {
      subject: `Podsjetnik o dospijeću fakture br. ${brojFakture} i statusu licence`,
      body:
        `Poštovani (${nazivKlijenta}),\n\n` +
        `Podsjećamo da je rok plaćanja po fakturi br. ${brojFakture} (iznos: ${iznos}) istekao dana ${datumDospijeca} (prije ${danaKasnjenja} dana).\n\n` +
        `Shodno standardnim uslovima iz ponude i fakture, prenos autorskih i izvođačkih prava za emitovanje i javno saopštavanje materijala aktivira se po evidentiranoj uplati cjelokupnog iznosa.\n\n` +
        `Kako bismo uredno zatvorili evidenciju licenci za navedenu kampanju, molimo vas za informaciju o planiranom datumu uplate.\n\n` +
        `Srdačan pozdrav,\nStudio TAF`,
    };
  }

  return {
    subject: `Obavijest o neregulisanim pravima emitovanja — Faktura br. ${brojFakture}`,
    body:
      `Poštovani (${nazivKlijenta}),\n\n` +
      `S obzirom na to da obaveza po fakturi br. ${brojFakture} (iznos: ${iznos}, rok dospijeća: ${datumDospijeca}) nije izmirena ni nakon ${danaKasnjenja} dana od dospijeća, obavještavamo vas da prava za emitovanje i javno saopštavanje isporučenog materijala još uvijek nisu prenesena na naručioca.\n\n` +
      `Kako bi se materijal mogao zakonito koristiti i emitovati sa regulisanim pravima, molimo da uplatu izvršite u roku od 5 radnih dana i dostavite potvrdu o plaćanju.\n\n` +
      `S poštovanjem,\nStudio TAF`,
  };
}
