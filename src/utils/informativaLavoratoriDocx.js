// La copia dell'informativa da lasciare al lavoratore.
//
// Mostrare il testo a schermo e raccogliere la firma non basta: l'art. 13
// vuole che l'interessato RICEVA l'informativa, e una persona che ha firmato
// senza portarsi via niente, fra sei mesi, non ha modo di rileggerla.
//
// Il documento porta in fondo la firma raccolta, la data e l'impronta del
// testo: chi lo ritrova in un cassetto puo' verificare che sia esattamente
// quello firmato quel giorno.

import { par, parImmagine, pacchettoDocx, scaricaDocx, RID_IMMAGINE } from "../modules/CorsoFormazione";
import {
  TITOLO_INFORMATIVA, SOTTOTITOLO_INFORMATIVA, VERSIONE_INFORMATIVA,
  testoInformativaLavoratori,
} from "./informativaLavoratori";

const VERDE = "2F6F4E";
const GRIGIO = "6E7C73";

const titolo = (t) => par(t, { bold: true, size: 30, align: "center", after: 60, color: VERDE });
const sottotitolo = (t) => par(t, { size: 20, align: "center", after: 200, color: GRIGIO });
const h = (t) => par(t, { bold: true, size: 24, before: 220, after: 90, color: VERDE });
const testo = (t) => par(t, { size: 22, after: 110, align: "both" });
const punto = (t) => par("•   " + t, { size: 22, after: 70, align: "both" });

export function corpoInformativa(azienda = {}, ricevuta = null) {
  const b = [];

  b.push(titolo(TITOLO_INFORMATIVA.toUpperCase()));
  b.push(sottotitolo(SOTTOTITOLO_INFORMATIVA));

  if (ricevuta?.nome) {
    b.push(par("Consegnata a: " + ricevuta.nome, { size: 22, bold: true, after: 180 }));
  }

  testoInformativaLavoratori(azienda).forEach((bl) => {
    if (bl.t === "h") b.push(h(bl.x));
    else if (bl.t === "b") b.push(punto(bl.x));
    else b.push(testo(bl.x));
  });

  b.push(par("", { after: 320 }));

  if (ricevuta?.firmaBase64) {
    // Ricevuta gia' raccolta: la firma sta nel documento, con la data.
    b.push(par("Per ricevuta, il lavoratore", { size: 22, after: 40 }));
    b.push(parImmagine(RID_IMMAGINE(0), 6.5, 2.2, { nome: "firma", after: 20 }));
    b.push(par(ricevuta.nome || "", { size: 20, after: 20, color: GRIGIO }));
    if (ricevuta.data) {
      b.push(par("Firmata il " + ricevuta.data, { size: 20, after: 180, color: GRIGIO }));
    }
  } else {
    // Non ancora firmata: resta lo spazio, perche' una copia stampata deve
    // poter essere firmata a penna quando la tavoletta non c'e'.
    b.push(par("Luogo e data  ____________________", { size: 22, after: 240 }));
    b.push(par("Per ricevuta, il lavoratore  ____________________________________", { size: 22, after: 180 }));
  }

  b.push(par(
    "Versione " + VERSIONE_INFORMATIVA
    + (ricevuta?.impronta ? "   ·   impronta del testo " + String(ricevuta.impronta).slice(0, 16) + "…" : ""),
    { size: 16, color: GRIGIO },
  ));

  return b;
}

export async function scaricaInformativa(azienda = {}, ricevuta = null) {
  const corpo = corpoInformativa(azienda, ricevuta);
  const opzioni = ricevuta?.firmaBase64 ? { immagini: { "firma.png": ricevuta.firmaBase64 } } : {};
  const files = pacchettoDocx(corpo, opzioni);
  const chi = (ricevuta?.nome || azienda.name || "lavoratore").replace(/[^A-Za-z0-9]+/g, "_");
  await scaricaDocx(files, `Informativa_privacy_${chi}.docx`);
}
