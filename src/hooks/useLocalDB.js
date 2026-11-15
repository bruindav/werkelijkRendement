// Versie: Fix176
// Fix109 - Valuta velden opslaan bij import
// Fix105 - Gratis limieten ingebouwd in voegBankToe en voegRekeningToe
// Lokale database hooks — vervangt useFirestore.js
// Dezelfde API als useFirestore zodat alle pagina's ongewijzigd blijven
// Data staat in IndexedDB (lokaal in de browser)

import { slaHandmatigOp, haalHandmatig } from '../services/rekeningMeta';
import { useState, useEffect, useCallback } from 'react';
import db, { genId, getBanken, getRekeningen, getPosities } from '../services/localDb';

// ============ HEEL JAAR LEEGMAKEN (Fix139) ============
// Telt wat er voor een jaar aan banken, rekeningen en posities staat
export async function telJaarData(jaar) {
  const y = String(jaar);
  return {
    banken: await db.banken.where('year').equals(y).count(),
    rekeningen: await db.rekeningen.filter(r => String(r.year) === y).count(),
    posities: await db.posities.filter(p => String(p.year) === y).count(),
  };
}

// Verwijdert ALLE banken, rekeningen en posities van één jaar (andere jaren blijven staan).
// Eigenaar/doel-keuzes (rekeningMeta) blijven bewaard, zodat die na opnieuw importeren weer gelden.
export async function verwijderJaarData(jaar) {
  const y = String(jaar);
  await db.transaction('rw', db.banken, db.rekeningen, db.posities, async () => {
    await db.posities.filter(p => String(p.year) === y).delete();
    await db.rekeningen.filter(r => String(r.year) === y).delete();
    await db.banken.where('year').equals(y).delete();
  });
}

export function jaarWaarschuwing(jaar, t) {
  return `Alle gegevens van ${jaar} verwijderen?\n\n` +
    `${t.banken} bank(en), ${t.rekeningen} rekening(en) en ${t.posities} positie(s) worden definitief gewist.\n` +
    `Dit kan niet ongedaan worden gemaakt (maak eventueel eerst een backup).\n\n` +
    `Eigenaar, doel en handmatig ingevulde gegevens (einddatum, rente-keuze, notitie, kosten) blijven bewaard en worden bij opnieuw importeren teruggezet.\n` +
    `Andere jaren blijven ongewijzigd.`;
}

// ============ BANKEN ============
export function useBanken(_uid, year) {
  const [banken, setBanken] = useState([]);
  const [loading, setLoading] = useState(true);

  const laad = useCallback(async () => {
    if (!year) return;
    const lijst = await getBanken(String(year));
    setBanken(lijst);
    setLoading(false);
  }, [year]);

  useEffect(() => {
    laad();
  }, [laad]);

  const voegBankToe = async (data) => {
    const id = genId();
    const count = await db.banken.where('year').equals(String(year)).count();
    await db.banken.add({ id, year: String(year), volgorde: count, ...data });
    await laad();
    return { id };
  };

  const updateBank = async (id, data) => {
    await db.banken.update(id, data);
    await laad();
  };

  const verwijderBank = async (id) => {
    // Verwijder ook alle rekeningen en posities van deze bank
    const reks = await db.rekeningen.filter(r => r.bankId === id).toArray();
    for (const rek of reks) {
      await db.posities.where('rekeningId').equals(rek.id).delete();
    }
    await db.rekeningen.filter(r => r.bankId === id).delete();
    await db.banken.delete(id);
    await laad();
  };

  const slaVolgorde = async (gesorteerd) => {
    await Promise.all(gesorteerd.map((bank, i) =>
      db.banken.update(bank.id, { volgorde: i })
    ));
    await laad();
  };

  return { banken, loading, voegBankToe, updateBank, verwijderBank, slaVolgorde, herlaad: laad };
}

// ============ REKENINGEN ============
// Handmatig ingevulde velden apart bewaren, zodat ze een jaar leegmaken + her-import overleven
async function bewaarHandmatig(rekId) {
  try {
    const rek = await db.rekeningen.get(rekId);
    const bank = rek && await db.banken.get(rek.bankId);
    if (rek && bank) await slaHandmatigOp(rek, bank.naam);
  } catch { /* bewaren is best-effort */ }
}

export function useRekeningen(_uid, year, bankId) {
  const [rekeningen, setRekeningen] = useState([]);
  const [loading, setLoading] = useState(true);

  const laad = useCallback(async () => {
    if (!year || !bankId) return;
    const lijst = await getRekeningen(String(year), bankId);
    setRekeningen(lijst);
    setLoading(false);
  }, [year, bankId]);

  useEffect(() => {
    laad();
  }, [laad]);

  const voegRekeningToe = async (data) => {
    const id = genId();
    const count = await db.rekeningen.filter(r => r.bankId === bankId && r.year === String(year)).count();
    await db.rekeningen.add({ id, year: String(year), bankId, volgorde: count, ...data });
    await bewaarHandmatig(id);
    await laad();
    return { id };
  };

  const updateRekening = async (id, data) => {
    await db.rekeningen.update(id, data);
    await bewaarHandmatig(id);
    await laad();
  };

  const verwijderRekening = async (id) => {
    await db.posities.where('rekeningId').equals(id).delete();
    await db.rekeningen.delete(id);
    await laad();
  };

  const slaVolgorde = async (gesorteerd) => {
    await Promise.all(gesorteerd.map((rek, i) =>
      db.rekeningen.update(rek.id, { volgorde: i })
    ));
    await laad();
  };

  return { rekeningen, loading, voegRekeningToe, updateRekening, verwijderRekening, slaVolgorde };
}

// ============ POSITIES ============
export function usePosities(_uid, year, bankId, rekeningId) {
  const [posities, setPosities] = useState([]);
  const [loading, setLoading] = useState(true);

  const laad = useCallback(async () => {
    if (!rekeningId) return;
    const lijst = await getPosities(rekeningId);
    setPosities(lijst);
    setLoading(false);
  }, [rekeningId]);

  useEffect(() => {
    laad();
  }, [laad]);

  const voegPositieToe = async (data) => {
    const id = genId();
    await db.posities.add({
      id,
      rekeningId,
      bankId,
      year: String(year),
      aankopen: [],
      verkopen: [],
      dividend: 0,
      rente: 0,
      ...data,
    });
    await laad();
    return { id };
  };

  const updatePositie = async (id, data) => {
    await db.posities.update(id, data);
    await laad();
  };

  const verwijderPositie = async (id) => {
    await db.posities.delete(id);
    await laad();
  };

  return { posities, loading, voegPositieToe, updatePositie, verwijderPositie };
}

// ============ SINGLE DOCUMENT HOOKS (voor breadcrumbs) ============
export function useBank(_uid, year, bankId) {
  const [bank, setBank] = useState(null);

  useEffect(() => {
    if (!bankId) return;
    db.banken.get(bankId).then(setBank);
  }, [bankId]);

  return bank;
}

export function useRekening(_uid, year, bankId, rekeningId) {
  const [rekening, setRekening] = useState(null);

  useEffect(() => {
    if (!rekeningId) return;
    db.rekeningen.get(rekeningId).then(setRekening);
  }, [rekeningId]);

  return rekening;
}

// ============ JAAR KOPIËREN ============
export async function controleerJaarLeeg(_uid, jaar) {
  const banken = await db.banken.where('year').equals(String(jaar)).toArray();
  return banken.length === 0;
}

export async function kopieerJaar(_uid, vanJaar, naarJaar) {
  const banken = await db.banken.where('year').equals(String(vanJaar)).toArray();
  const count = await db.banken.where('year').equals(String(naarJaar)).count();

  for (const bank of banken) {
    const nieuwBankId = genId();
    await db.banken.add({
      ...bank,
      id: nieuwBankId,
      year: String(naarJaar),
      volgorde: (bank.volgorde ?? 0) + count,
    });

    const rekeningen = await db.rekeningen
      .filter(r => r.bankId === bank.id && r.year === String(vanJaar))
      .toArray();

    for (const rek of rekeningen) {
      // Fix176: in het oude jaar opgeheven rekening (saldo 31-12 nul, of deposito vervallen) niet meenemen
      const SALDO = ['sparen', 'deposito', 'rekening-courant', 'geldrekening'];
      const opgeheven = SALDO.includes(rek.type) && !(rek.dec31_saldo > 0) && (rek.jan1_saldo > 0
        || (rek.deposito_einddatum && rek.deposito_einddatum < `${naarJaar}-01-01`));
      if (opgeheven) continue;
      const nieuwRekId = genId();
      await db.rekeningen.add({
        ...rek,
        id: nieuwRekId,
        bankId: nieuwBankId,
        year: String(naarJaar),
        // Spaar/deposito: saldo's resetten, instellingen bewaren
        jan1_saldo: rek.dec31_saldo || 0,
        dec31_saldo: 0,
        ontvangen_rente: 0,
        // Fix176: vergelijkingsbedragen van het oude jaaroverzicht horen niet bij het nieuwe jaar
        dividend_jaaroverzicht: null, rente_jaaroverzicht: null, voorlopig: false,
      });

      const posities = await db.posities
        .filter(p => p.rekeningId === rek.id)
        .toArray();

      for (const pos of posities) {
        // Fix176: totaalregels uit imports (dividend/rente, kosten) en verkochte posities niet meenemen
        const isTotaalregel = pos.type === 'overig' && !(pos.jan1_waarde > 0) && !(pos.dec31_waarde > 0);
        const verkocht = !(pos.dec31_waarde > 0) && (pos.verkopen || []).length > 0;
        if (isTotaalregel || verkocht) continue;
        await db.posities.add({
          ...pos,
          id: genId(),
          rekeningId: nieuwRekId,
          bankId: nieuwBankId,
          year: String(naarJaar),
          // Zet dec31 waarden als jan1 van nieuw jaar
          jan1_aantal: pos.dec31_aantal || 0,
          jan1_prijs: pos.dec31_prijs || 0,
          jan1_waarde: pos.dec31_waarde || 0,
          dec31_aantal: 0,
          dec31_prijs: 0,
          dec31_waarde: 0,
          aankopen: [],
          verkopen: [],
          dividend: 0,
          rente: 0,
          kosten: 0, kosten_import: 0, dividend_import: 0,
          jan1_koers_lokaal: pos.dec31_koers_lokaal || 0,
          dec31_koers_lokaal: 0,
          maandelijks_bedrag: pos.maandelijks_bedrag || 0,
        });
      }
    }
  }
}

// ============ DASHBOARD HELPERS ============
// Haal alle data op voor het dashboard (vervangt de inline getDocs in Dashboard.jsx)
export async function getDashboardData(year) {
  const banken = await getBanken(String(year));
  const result = [];

  for (const bank of banken) {
    const reks = await getRekeningen(String(year), bank.id);
    const rekData = [];

    for (const rek of reks) {
      if (rek.type === 'beleggen') {
        const pos = await getPosities(rek.id);
        rekData.push({ ...rek, posities: pos });
      } else {
        rekData.push({ ...rek, posities: [] });
      }
    }
    result.push({ ...bank, rekeningen: rekData });
  }
  return result;
}

// ============ AANGIFTE HELPER ============
export async function getAangifteData(year) {
  return getDashboardData(year);
}

// ============ IMPORT HELPERS ============
// Fix131 - Dividend/rente uit jaaroverzichten: parsers leveren totalen (dividend_totaal,
// rente_totaal) en soms dividend per positie. Het deel dat niet per positie bekend is
// komt op een aparte regel zodat het totaal altijd klopt met het jaaroverzicht.
const INKOMSTEN_POSITIE_NAAM = 'Ontvangen dividend & rente (totaal)';
const r2 = (n) => Math.round((n || 0) * 100) / 100;

function inkomstenRest(rek, posities) {
  const somDiv = posities.reduce((t, p) => t + (p.dividend || 0), 0);
  const somRente = posities.reduce((t, p) => t + (p.rente || 0), 0);
  return {
    dividend: r2((rek.dividend_totaal || 0) - somDiv),
    rente: r2((rek.rente_totaal || 0) - somRente),
  };
}

// Bestaande rekening (al eerder geïmporteerd) aanvullen met dividend/rente als daar nog niets staat
// Fix176: jaaroverzicht over een bestaande beleggingsrekening (gekopieerd jaar, of eerder aangevuld met
// transacties): waarden en aantallen per fonds op 1-1 en 31-12 overnemen, nieuwe fondsen toevoegen.
// Aankopen, verkopen, kosten en dividend uit transacties blijven staan.
async function werkPositiesBij(bestaand, rek) {
  const compact = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  let gewijzigd = false;
  // Beleggingsrekening zonder posities (waarden op rekeningniveau, bv. Centraal Beheer)
  const rekUpd = {};
  for (const k of ['jan1_waarde', 'dec31_waarde', 'aankopen_totaal', 'verkopen_totaal']) {
    if (rek[k] !== undefined && Math.abs((bestaand[k] || 0) - (rek[k] || 0)) >= 0.005) rekUpd[k] = rek[k] || 0;
  }
  if (Object.keys(rekUpd).length) { await db.rekeningen.update(bestaand.id, rekUpd); gewijzigd = true; }

  const nieuwe = rek.posities || [];
  if (!nieuwe.length) return gewijzigd;
  const pos = await db.posities.where('rekeningId').equals(bestaand.id).toArray();
  const VELDEN = ['jan1_waarde', 'dec31_waarde', 'jan1_aantal', 'jan1_prijs', 'dec31_aantal', 'dec31_prijs', 'jan1_koers_lokaal', 'dec31_koers_lokaal'];
  for (const np of nieuwe) {
    const p = pos.find(x => np.isin && x.isin === np.isin)
      || pos.find(x => compact(x.naam) === compact(np.naam))
      || pos.find(x => np.naam_raw && compact(x.naam) === compact(np.naam_raw));
    if (p) {
      const upd = {};
      for (const k of VELDEN) if (np[k] !== undefined && Math.abs((p[k] || 0) - (np[k] || 0)) >= 0.00005) upd[k] = np[k] || 0;
      if (np.isin && !p.isin) upd.isin = np.isin;
      if (np.ticker && !p.ticker) upd.ticker = np.ticker;
      if (np.valuta && np.valuta !== (p.valuta || 'EUR')) upd.valuta = np.valuta;
      if (!(p.aankopen || []).length && (np.aankopen || []).length) upd.aankopen = np.aankopen;
      if (!(p.verkopen || []).length && (np.verkopen || []).length) upd.verkopen = np.verkopen;
      if (!(p.kosten > 0) && np.kosten > 0) upd.kosten = np.kosten;
      if (Object.keys(upd).length) { await db.posities.update(p.id, upd); gewijzigd = true; }
    } else {
      await db.posities.add({
        id: genId(), rekeningId: bestaand.id, bankId: bestaand.bankId, year: bestaand.year,
        naam: np.naam, type: np.type || 'fonds', isin: np.isin || '', ticker: np.ticker || '',
        jan1_waarde: np.jan1_waarde || 0, dec31_waarde: np.dec31_waarde || 0,
        jan1_aantal: np.jan1_aantal || 0, jan1_prijs: np.jan1_prijs || 0,
        dec31_aantal: np.dec31_aantal || 0, dec31_prijs: np.dec31_prijs || 0,
        aankopen: np.aankopen || [], verkopen: np.verkopen || [],
        dividend: 0, rente: np.rente || 0, kosten: np.kosten || 0,
        valuta: np.valuta || 'EUR', jan1_koers_lokaal: np.jan1_koers_lokaal || 0, dec31_koers_lokaal: np.dec31_koers_lokaal || 0,
      });
      gewijzigd = true;
    }
  }
  return gewijzigd;
}

async function vulInkomstenAan(bestaand, rek, normFn) {
  if (bestaand.type === 'beleggen' && rek.type === 'beleggen') {
    const pos = await db.posities.where('rekeningId').equals(bestaand.id).toArray();
    const huidig = pos.reduce((t, p) => t + (p.dividend || 0) + (p.rente || 0), 0);
    const nieuwTotaal = Math.max(
      (rek.dividend_totaal || 0) + (rek.rente_totaal || 0),
      (rek.posities || []).reduce((t, p) => t + (p.dividend || 0) + (p.rente || 0), 0));
    if (huidig > 0.005 || nieuwTotaal <= 0.005) return false;

    // 1. dividend per positie, waar de naam overeenkomt
    for (const np of rek.posities || []) {
      if (!np.dividend) continue;
      const match = pos.find(p => normFn(p.naam) === normFn(np.naam));
      if (match) {
        match.dividend = np.dividend;
        await db.posities.update(match.id, { dividend: np.dividend });
      }
    }
    // 2. rest op aparte regel
    const rest = inkomstenRest(rek, pos);
    if (rest.dividend > 0.005 || rest.rente > 0.005) {
      await db.posities.add({
        id: genId(), rekeningId: bestaand.id, bankId: bestaand.bankId, year: bestaand.year,
        naam: INKOMSTEN_POSITIE_NAAM, type: 'overig', isin: '', ticker: '',
        jan1_waarde: 0, dec31_waarde: 0, jan1_aantal: 0, jan1_prijs: 0, dec31_aantal: 0, dec31_prijs: 0,
        aankopen: [], verkopen: [],
        dividend: Math.max(0, rest.dividend), rente: Math.max(0, rest.rente), kosten: 0, valuta: 'EUR',
      });
    }
    return true;
  }
  // Spaar/deposito/rekening-courant: rente en kosten invullen als ze nog leeg zijn
  const update = {};
  if (!(bestaand.ontvangen_rente > 0) && rek.ontvangen_rente > 0) update.ontvangen_rente = rek.ontvangen_rente;
  if (!(bestaand.kosten > 0) && rek.kosten > 0) update.kosten = rek.kosten;
  if (Object.keys(update).length === 0) return false;
  await db.rekeningen.update(bestaand.id, update);
  return true;
}

// Voeg een bank + rekeningen toe vanuit de importeer-pagina
export async function importeerBank(jaar, bankData, rekeningRows) {
  const norm = (t) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const normNr = (t) => String(t || '').replace(/\s+/g, '').toLowerCase();

  // Fix130: bestaande bank (zelfde jaar + naam) hergebruiken i.p.v. dubbel aanmaken,
  // zodat banken met een jaaroverzicht per rekening gewoon kunnen worden aangevuld.
  const bankenInJaar = await db.banken.where('year').equals(String(jaar)).toArray();
  const bestaandeBank = bankenInJaar.find(b => norm(b.naam) === norm(bankData.naam));

  let bankId;
  if (bestaandeBank) {
    bankId = bestaandeBank.id;
  } else {
    bankId = genId();
    // Fix132: nieuwe bank alfabetisch tussen de bestaande banken plaatsen (bestaande volgorde blijft)
    const opVolgorde = [...bankenInJaar].sort((a, b) => (a.volgorde ?? 999) - (b.volgorde ?? 999));
    let invoegIdx = opVolgorde.findIndex(b => String(b.naam || '').localeCompare(String(bankData.naam || ''), 'nl', { sensitivity: 'base' }) > 0);
    if (invoegIdx === -1) invoegIdx = opVolgorde.length;
    opVolgorde.splice(invoegIdx, 0, { id: bankId, nieuw: true });
    for (let i = 0; i < opVolgorde.length; i++) {
      if (opVolgorde[i].nieuw) continue;
      if (opVolgorde[i].volgorde !== i) await db.banken.update(opVolgorde[i].id, { volgorde: i });
    }
    await db.banken.add({ id: bankId, year: String(jaar), volgorde: invoegIdx, naam: bankData.naam, ...bankData });
  }

  const bestaandeRek = await db.rekeningen.filter(r => r.bankId === bankId).toArray();
  const toegevoegd = [];
  const overgeslagen = [];
  const bijgewerkt = [];
  const waarschuwingen = [];

  for (const rek of rekeningRows) {
    const naam = rek.weergave_naam || rek.naam;
    const nr = normNr(rek.rekeningnummer || rek.iban);

    // Dubbel = zelfde type en zelfde rekeningnummer, of (zonder nummer) zelfde type + naam
    // Saldo-rekeningen (sparen/deposito/rc/geld) onderling gelijk behandelen bij hetzelfde nummer
    const SALDO_TYPES = ['sparen', 'deposito', 'rekening-courant', 'geldrekening'];
    const zelfdeSoort = (r) => r.type === rek.type || (nr && SALDO_TYPES.includes(r.type) && SALDO_TYPES.includes(rek.type));
    let dubbele = bestaandeRek.find(r =>
      zelfdeSoort(r) && (
        rek.kenmerk && r.kenmerk
          ? norm(r.kenmerk) === norm(rek.kenmerk)
          : nr && normNr(r.rekeningnummer)
          ? normNr(r.rekeningnummer) === nr
          : norm(r.naam) === norm(naam)));
    // Herstel: eerder met een verkeerd (gedeeld) rekeningnummer geïmporteerd? Herken aan identieke bedragen.
    if (!dubbele && nr && !rek.kenmerk && SALDO_TYPES.includes(rek.type)) {
      const zelfdeBedragen = bestaandeRek.find(r => SALDO_TYPES.includes(r.type) && normNr(r.rekeningnummer) !== nr
        && Math.abs((r.jan1_saldo || 0) - (rek.jan1_saldo || 0)) < 0.005
        && Math.abs((r.dec31_saldo || 0) - (rek.dec31_saldo || 0)) < 0.005
        && Math.abs((r.ontvangen_rente || 0) - (rek.ontvangen_rente || 0)) < 0.005);
      if (zelfdeBedragen) {
        await db.rekeningen.update(zelfdeBedragen.id, { rekeningnummer: rek.rekeningnummer || rek.iban });
        zelfdeBedragen.rekeningnummer = rek.rekeningnummer || rek.iban;
        bijgewerkt.push(naam || 'rekening');
        continue;
      }
    }
    // Fix175: voorlopig deposito (aangemaakt uit een Raisin-productbevestiging) met hetzelfde kenmerk,
    // eventueel onder een anders gespelde banknaam: het jaaroverzicht neemt die rekening over.
    if (!dubbele && rek.kenmerk) {
      const voorlopig = await db.rekeningen.filter(r => r.voorlopig && String(r.year) === String(jaar)
        && r.kenmerk && norm(r.kenmerk) === norm(rek.kenmerk)).first();
      if (voorlopig) {
        const oudeBankId = voorlopig.bankId;
        if (oudeBankId !== bankId) {
          await db.rekeningen.update(voorlopig.id, { bankId, volgorde: bestaandeRek.length });
          await db.posities.where('rekeningId').equals(voorlopig.id).modify({ bankId });
          const rest = await db.rekeningen.where('bankId').equals(oudeBankId).count();
          if (rest === 0) await db.banken.delete(oudeBankId);
          voorlopig.bankId = bankId;
        }
        bestaandeRek.push(voorlopig);
        dubbele = voorlopig;
      }
    }
    // Fix175: voorlopige rekening krijgt naam, bedragen en notitie uit het jaaroverzicht (ook nullen)
    if (dubbele?.voorlopig) {
      const upd = {
        naam, voorlopig: false,
        jan1_saldo: rek.jan1_saldo || 0, dec31_saldo: rek.dec31_saldo || 0, ontvangen_rente: rek.ontvangen_rente || 0,
        notitie: rek.notitie || '',
        ...(rek.land ? { land: rek.land } : {}),
        ...(rek.houders ? { houders: rek.houders } : {}),
      };
      await db.rekeningen.update(dubbele.id, upd);
      Object.assign(dubbele, upd);
      bijgewerkt.push(naam || 'rekening');
      continue;
    }
    if (dubbele) {
      if (rek.houders && !dubbele.houders) await db.rekeningen.update(dubbele.id, { houders: rek.houders });
      // Eerder geïmporteerd zonder dividend/rente? Dan alsnog aanvullen.
      // Herkende spaar-/depositorekening: bedragen uit het overzicht bijwerken, handmatige velden blijven staan
      let bedragenGewijzigd = false;
      if (SALDO_TYPES.includes(dubbele.type) && SALDO_TYPES.includes(rek.type)) {
        const upd = {};
        for (const k of ['jan1_saldo', 'dec31_saldo', 'ontvangen_rente']) {
          const nieuw = rek[k] || 0;
          if (nieuw && Math.abs((dubbele[k] || 0) - nieuw) >= 0.005) upd[k] = nieuw;
        }
        if (Object.keys(upd).length) { await db.rekeningen.update(dubbele.id, upd); Object.assign(dubbele, upd); bedragenGewijzigd = true; }
      }
      // Fix176: bestaande beleggingsrekening (bv. een gekopieerd jaar): waarden per fonds bijwerken
      if (dubbele.type === 'beleggen' && rek.type === 'beleggen' && (await werkPositiesBij(dubbele, rek))) bedragenGewijzigd = true;
      // Fix176: dividend kwam al uit een transactieoverzicht? Dan vergelijken met het jaaroverzicht.
      if (dubbele.type === 'beleggen' && rek.type === 'beleggen') {
        const w = await vergelijkDividend(dubbele, rek);
        if (w) waarschuwingen.push(w);
      }
      if ((await vulInkomstenAan(dubbele, rek, norm)) || bedragenGewijzigd) bijgewerkt.push(naam || 'rekening');
      else overgeslagen.push(naam || 'rekening');
      continue;
    }

    const rekId = genId();
    const rekCount = bestaandeRek.length;
    const nieuweRek = {
      id: rekId,
      bankId,
      year: String(jaar),
      volgorde: rekCount,
      naam,
      type: rek.type,
      rekeningnummer: rek.rekeningnummer || rek.iban || '',
      houders: rek.houders || '',
      kenmerk: rek.kenmerk || '',
      // Spaar/deposito velden direct op rekening
      jan1_saldo: rek.jan1_saldo || 0,
      dec31_saldo: rek.dec31_saldo || 0,
      ontvangen_rente: rek.ontvangen_rente || 0,
      rente_pct: rek.rente_pct || 0,
      kosten: rek.kosten || 0,
      notitie: rek.notitie || '',
      ...(rek.looptijd_maanden ? { looptijd_maanden: rek.looptijd_maanden } : {}),
      ...(rek.land ? { land: rek.land } : {}),
    };
    const bewaard = await haalHandmatig(nieuweRek, bankData.naam);
    if (bewaard) {
      const { type: bewaardType, ...rest } = bewaard;
      Object.assign(nieuweRek, rest);
      const SALDO = ['sparen', 'deposito', 'rekening-courant', 'geldrekening'];
      if (bewaardType && SALDO.includes(bewaardType) && SALDO.includes(nieuweRek.type)) nieuweRek.type = bewaardType;
    }
    await db.rekeningen.add(nieuweRek);
    bestaandeRek.push(nieuweRek);
    toegevoegd.push(naam || 'rekening');

    // Posities (beleggen)
    if (rek.type === 'beleggen') {
      const positieLijst = [...(rek.posities || [])];
      if (positieLijst.length === 0 && (rek.jan1_waarde || rek.dec31_waarde)) {
        // Eén totaalpositie
        positieLijst.push({
          naam: rek.weergave_naam || 'Beleggingsrekening',
          type: 'fonds', isin: '',
          jan1_waarde: rek.jan1_waarde || 0,
          dec31_waarde: rek.dec31_waarde || 0,
          jan1_aantal: 0, jan1_prijs: 0,
          dec31_aantal: 0, dec31_prijs: 0,
          aankopen: rek.aankopen_totaal > 0
            ? [{ datum: `${jaar}-01-01`, aantal: 0, prijs: 0, totaal: rek.aankopen_totaal }] : [],
          verkopen: rek.verkopen_totaal > 0
            ? [{ datum: `${jaar}-12-31`, aantal: 0, prijs: 0, totaal: rek.verkopen_totaal }] : [],
          dividend: rek.dividend_totaal || 0,
          rente: 0, kosten: 0,
        });
      }
      // Dividend/rente dat niet per positie bekend is: aparte regel zodat het totaal klopt
      const rest = inkomstenRest(rek, positieLijst);
      if (rest.dividend > 0.005 || rest.rente > 0.005) {
        positieLijst.push({
          naam: INKOMSTEN_POSITIE_NAAM, type: 'overig',
          jan1_waarde: 0, dec31_waarde: 0,
          dividend: Math.max(0, rest.dividend), rente: Math.max(0, rest.rente),
        });
      }
      for (const pos of positieLijst) {
        await db.posities.add({
          id: genId(),
          rekeningId: rekId,
          bankId,
          year: String(jaar),
          naam: pos.naam,
          type: pos.type || 'fonds',
          isin: pos.isin || '',
          ticker: pos.ticker || '',
          jan1_waarde: pos.jan1_waarde || 0,
          dec31_waarde: pos.dec31_waarde || 0,
          jan1_aantal: pos.jan1_aantal || 0,
          jan1_prijs: pos.jan1_prijs || 0,
          dec31_aantal: pos.dec31_aantal || 0,
          dec31_prijs: pos.dec31_prijs || 0,
          aankopen: pos.aankopen || [],
          verkopen: pos.verkopen || [],
          dividend: pos.dividend || 0,
          rente: pos.rente || 0, kosten: pos.kosten || 0,
          // Valuta info (voor USD/GBP posities)
          valuta: pos.valuta || 'EUR',
          jan1_koers_lokaal: pos.jan1_koers_lokaal || 0,
          dec31_koers_lokaal: pos.dec31_koers_lokaal || 0,
        });
      }
    }
  }
  // Lege bank (alles dubbel en zelf aangemaakt) opruimen
  if (!bestaandeBank && toegevoegd.length === 0 && (await db.rekeningen.where('bankId').equals(bankId).count()) === 0) await db.banken.delete(bankId);
  return { bankId, toegevoegd, overgeslagen, bijgewerkt, waarschuwingen };
}

async function vergelijkDividend(bestaand, rek) {
  const pos = await db.posities.where('rekeningId').equals(bestaand.id).toArray();
  if (!pos.some(p => (p.dividend_import || 0) > 0)) return null;
  const jaar = Math.max(rek.dividend_totaal || 0, (rek.posities || []).reduce((t, p) => t + (p.dividend || 0), 0));
  if (!(jaar > 0)) return null;
  await db.rekeningen.update(bestaand.id, { dividend_jaaroverzicht: Math.round(jaar * 100) / 100 });
  const trans = pos.reduce((t, p) => t + (p.dividend || 0), 0);
  if (Math.abs(trans - jaar) < 1) return null;
  const f = (n) => `€ ${n.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `${bestaand.naam}: dividend uit de transacties (${f(trans)}) wijkt ${f(Math.abs(trans - jaar))} af van het jaaroverzicht (${f(jaar)}). De bedragen uit de transacties blijven staan.`;
}

// ============ RAISIN PRODUCTBEVESTIGING ============
// Fix175: deposito uit een productbevestiging alvast aanmaken als het nog niet via een jaaroverzicht
// bestaat. Jaar = jaar van de ingangsdatum. De rekening is 'voorlopig': het jaaroverzicht neemt hem
// later over (zelfde FDA-kenmerk), ook als de banknaam daar anders gespeld is.
export async function maakVoorlopigDeposito(sheet) {
  const jaar = parseInt(String(sheet.deposito_startdatum || '').slice(0, 4)) || new Date().getFullYear();
  const pct = sheet.rente_pct ? `${Number(sheet.rente_pct).toFixed(2)}%` : '';
  const omschr = `DEPOSITO ${sheet.looptijd_maanden || ''} MAANDEN ${pct}`.replace(/\s+/g, ' ').trim();
  const bank = sheet.partnerbank || 'Raisin';
  await importeerBank(jaar, { naam: `Raisin – ${bank}` }, [{
    naam: `${bank} - ${omschr}`, weergave_naam: omschr, type: 'deposito',
    kenmerk: sheet.kenmerk, rente_pct: sheet.rente_pct || 0, looptijd_maanden: sheet.looptijd_maanden || null,
    jan1_saldo: 0, dec31_saldo: sheet.startbedrag || 0, ontvangen_rente: 0, kosten: 0,
    notitie: 'Voorlopig — uit productbevestiging. Wordt bijgewerkt zodra het jaaroverzicht is geïmporteerd.',
  }]);
  const rek = await db.rekeningen.filter(r => String(r.year) === String(jaar) && r.kenmerk
    && r.kenmerk.replace(/\s+/g, '').toLowerCase() === String(sheet.kenmerk).replace(/\s+/g, '').toLowerCase()).first();
  if (rek && !rek.voorlopig && (rek.jan1_saldo || 0) === 0 && !rek.ontvangen_rente) await db.rekeningen.update(rek.id, { voorlopig: true });
  return jaar;
}

// ============ DEGIRO REKENINGOVERZICHT ============
// Fix171: aankopen, verkopen en kosten uit het DEGIRO rekeningoverzicht aanvullen op de
// bestaande DEGIRO-beleggingsrekening van dat jaar (uit het jaaroverzicht). Opnieuw importeren
// vervangt de eerder geïmporteerde transacties; handmatig ingevoerde transacties blijven staan.
const TRANSACTIE_BRON = 'degiro-rekeningoverzicht';
const ALGEMENE_KOSTEN_NAAM = 'DEGIRO kosten (aansluitingskosten e.d.)';

// Fix173: algemeen gemaakt voor elk transactieoverzicht (DEGIRO, Evi). Het parse-resultaat geeft
// bankPatroon, bron en kostenNaam mee; zonder die velden gelden de DEGIRO-waarden.
export async function verwerkDegiroTransacties(jaar, res) { return verwerkTransactieOverzicht(jaar, res); }

export async function verwerkTransactieOverzicht(jaar, res) {
  const norm = (t) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const compact = (t) => norm(t).replace(/[^a-z0-9]/g, '');
  const bron = res.bron || TRANSACTIE_BRON;
  const kostenNaam = res.kostenNaam || ALGEMENE_KOSTEN_NAAM;
  const bankLabel = res.bank || 'DEGIRO';
  const patroon = new RegExp(res.bankPatroon || 'degiro', 'i');
  const geenJaar = `Geen ${bankLabel}-beleggingsrekening in ${jaar} gevonden. Importeer eerst het ${bankLabel} jaaroverzicht van ${jaar}.`;
  const banken = await db.banken.where('year').equals(String(jaar)).toArray();
  const bankIds = banken.filter(b => patroon.test(b.naam || '')).map(b => b.id);
  if (!bankIds.length) throw new Error(geenJaar);
  const rekeningen = await db.rekeningen.filter(r => bankIds.includes(r.bankId) && r.type === 'beleggen').toArray();
  if (!rekeningen.length) throw new Error(geenJaar);

  // Meerdere rekeningen? Zelfde rekeningnummer gaat voor, daarna de meeste overeenkomende fondsen
  const zoek = (pos, f) => pos.find(x => f.isin && x.isin === f.isin)
    || pos.find(x => compact(x.naam) === compact(f.naam))
    || pos.find(x => x.naam_raw && compact(x.naam_raw) === compact(f.naam));
  let rek = null, posities = [], beste = -1;
  for (const r of rekeningen) {
    const pos = await db.posities.where('rekeningId').equals(r.id).toArray();
    const nrMatch = res.rekeningnummer && String(r.rekeningnummer || '').replace(/\s/g, '') === res.rekeningnummer ? 1000 : 0;
    const score = nrMatch + (res.fondsen || []).filter(f => zoek(pos, f)).length;
    if (score > beste) { beste = score; rek = r; posities = pos; }
  }

  // Handmatig al ingevoerd (zelfde datum, ongeveer zelfde bedrag)? Dan niet nog eens toevoegen.
  const voegSamen = (huidig, nieuw) => {
    const handmatig = (huidig || []).filter(t => t.bron !== bron);
    const extra = nieuw.filter(n => !handmatig.some(h => h.datum === n.datum && Math.abs((h.totaal || 0) - n.totaal) < 1));
    return [...handmatig, ...extra];
  };

  let bijgewerkt = 0, nieuw = 0;
  for (const f of res.fondsen || []) {
    const p = zoek(posities, f);
    if (p) {
      await db.posities.update(p.id, {
        aankopen: voegSamen(p.aankopen, f.aankopen),
        verkopen: voegSamen(p.verkopen, f.verkopen),
        kosten: r2((p.kosten || 0) - (p.kosten_import || 0) + f.kosten),
        kosten_import: f.kosten,
        dividend: r2((p.dividend || 0) - (p.dividend_import || 0) + (f.dividend || 0)),
        dividend_import: f.dividend || 0,
      });
      bijgewerkt++;
    } else {
      const tx = [...f.aankopen, ...f.verkopen][0] || {};
      await db.posities.add({
        id: genId(), rekeningId: rek.id, bankId: rek.bankId, year: String(jaar),
        naam: f.naam, type: f.isin ? 'aandeel' : 'fonds', isin: f.isin || '', ticker: '',
        jan1_waarde: 0, dec31_waarde: 0, jan1_aantal: 0, jan1_prijs: 0, dec31_aantal: 0, dec31_prijs: 0,
        aankopen: f.aankopen, verkopen: f.verkopen,
        dividend: f.dividend || 0, dividend_import: f.dividend || 0, rente: 0, kosten: f.kosten, kosten_import: f.kosten,
        valuta: tx.valuta || 'EUR', jan1_koers_lokaal: 0, dec31_koers_lokaal: 0,
      });
      nieuw++;
    }
  }

  // Kosten zonder fonds (aansluitingskosten beurzen e.d.) op een aparte regel
  const alg = r2(res.totaalAlgemeneKosten || 0);
  const kostenPos = posities.find(x => x.naam === kostenNaam || (res.oudeKostenNamen || []).includes(x.naam));
  if (kostenPos && kostenPos.naam !== kostenNaam) await db.posities.update(kostenPos.id, { naam: kostenNaam });
  if (kostenPos) await db.posities.update(kostenPos.id, { kosten: alg });
  else if (alg > 0) {
    await db.posities.add({
      id: genId(), rekeningId: rek.id, bankId: rek.bankId, year: String(jaar),
      naam: kostenNaam, type: 'overig', isin: '', ticker: '',
      jan1_waarde: 0, dec31_waarde: 0, jan1_aantal: 0, jan1_prijs: 0, dec31_aantal: 0, dec31_prijs: 0,
      aankopen: [], verkopen: [], dividend: 0, rente: 0, kosten: alg, valuta: 'EUR',
    });
  }

  // Fix172: dividend per fonds uit de transacties vervangt het totaalbedrag uit het jaaroverzicht
  const waarschuwingen = [];
  const fE = (n) => `€ ${n.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  // Fix173: rente uit het overzicht (Evi: rente op het spaartegoed) op de spaarrekening met hetzelfde nummer
  const renteTrans = r2(res.samenvatting?.rente || 0);
  if (renteTrans > 0) {
    const spaar = await db.rekeningen.filter(r => r.bankId === rek.bankId && r.type !== 'beleggen'
      && (!res.rekeningnummer || String(r.rekeningnummer || '').replace(/\s/g, '') === res.rekeningnummer)).first();
    if (spaar) {
      const renteJaar = r2(spaar.rente_jaaroverzicht ?? spaar.ontvangen_rente ?? 0);
      const upd = { ontvangen_rente: renteTrans };
      if (spaar.rente_jaaroverzicht == null) upd.rente_jaaroverzicht = renteJaar;
      await db.rekeningen.update(spaar.id, upd);
      if (renteJaar > 0 && Math.abs(renteTrans - renteJaar) >= 0.05)
        waarschuwingen.push(`Rente uit de transacties (${fE(renteTrans)}) wijkt ${fE(Math.abs(renteTrans - renteJaar))} af van het jaaroverzicht (${fE(renteJaar)}). Het bedrag uit de transacties is gebruikt.`);
    } else {
      waarschuwingen.push(`Rente ${fE(renteTrans)} niet verwerkt: geen spaartegoed van deze rekening gevonden.`);
    }
  }

  const divTrans = r2(res.samenvatting?.dividend || 0);
  if (divTrans > 0) {
    const inkPos = posities.find(x => x.naam === INKOMSTEN_POSITIE_NAAM);
    const divJaar = r2(rek.dividend_jaaroverzicht ?? inkPos?.dividend ?? 0);
    if (rek.dividend_jaaroverzicht == null) await db.rekeningen.update(rek.id, { dividend_jaaroverzicht: divJaar });
    if (inkPos) {
      if ((inkPos.rente || 0) > 0.005) await db.posities.update(inkPos.id, { dividend: 0 });
      else await db.posities.delete(inkPos.id);
    }
    if (divJaar > 0 && Math.abs(divTrans - divJaar) >= 1) {
      const f = (n) => `€ ${n.toLocaleString('nl-NL', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      waarschuwingen.push(`Dividend uit de transacties (${f(divTrans)}) wijkt ${f(Math.abs(divTrans - divJaar))} af van het jaaroverzicht (${f(divJaar)}). De bedragen per fonds uit de transacties zijn gebruikt.`);
    }
  }

  return { rekening: rek.naam, bijgewerkt, nieuw, waarschuwingen, ...res.samenvatting };
}

// ============ STUBS VOOR BACKWARD COMPAT ============
// SpaarpaginaLijst is niet meer bereikbaar maar de file bestaat nog
export function useSpaargelden() {
  return { spaargelden: [], loading: false,
    voegSpaargeldToe: async () => {}, updateSpaargeld: async () => {},
    verwijderSpaargeld: async () => {} };
}
