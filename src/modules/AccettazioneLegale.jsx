import React, { useCallback, useEffect, useMemo, useState } from "react";
import { FileSignature, LogOut, ShieldCheck } from "lucide-react";
import { supabase } from "../supabaseClient";

// Accettazione dei documenti contrattuali — atto di nomina a responsabile del
// trattamento e condizioni di servizio.
//
// Perche' esiste: fino al 23/12/2026 in Configurazione c'erano due campi data,
// compilati dal consulente, che dicevano *quando* il cliente aveva accettato
// ma non *che cosa* e non *chi*. Una data messa dal fornitore, su un testo che
// non sta da nessuna parte, in contestazione non prova niente. Qui accetta il
// cliente con la propria utenza, e si conserva il testo esatto con la sua
// impronta: l'art. 28 par. 9 del GDPR ammette espressamente la forma
// elettronica.

const ORDINE = { nomina_responsabile: 0, condizioni_servizio: 1 };

// Quali documenti in vigore questa azienda non ha ancora accettato.
// Se le tabelle non ci sono ancora, o la query fallisce, la lista resta vuota
// e l'applicazione si apre come prima: un errore di rete non deve chiudere
// fuori il cliente.
export function useDocumentiDaAccettare(companyId, attivo) {
  const [daAccettare, setDaAccettare] = useState([]);
  const [caricato, setCaricato] = useState(false);

  const carica = useCallback(async () => {
    if (!attivo || !companyId) { setDaAccettare([]); setCaricato(true); return; }
    try {
      const [{ data: docs }, { data: fatte }] = await Promise.all([
        supabase.from("legal_documents")
          .select("id, kind, version, title, body, sha256, published_on")
          .eq("active", true),
        supabase.from("legal_acceptances").select("document_id").eq("company_id", companyId),
      ]);
      const gia = new Set((fatte || []).map((a) => a.document_id));
      setDaAccettare(
        (docs || [])
          .filter((d) => !gia.has(d.id))
          .sort((a, b) => (ORDINE[a.kind] ?? 9) - (ORDINE[b.kind] ?? 9))
      );
    } catch (_e) {
      setDaAccettare([]);
    }
    setCaricato(true);
  }, [companyId, attivo]);

  useEffect(() => { carica(); }, [carica]);
  return { daAccettare, caricato, ricarica: carica };
}

// I testi contengono segnaposto fra virgolette basse: qui si riempiono con i
// dati dell'azienda, cosi' il cliente legge il proprio nome e non un modello.
// Quello che non si sa diventa una riga da completare, mai un segnaposto
// lasciato a vista.
function compila(body, company, doc) {
  const valori = {
    "ragione sociale dell'azienda cliente": company?.name,
    "ragione sociale": company?.name,
    "sede legale": company?.sede_legale || company?.sede_operativa || company?.address,
    "piva": company?.piva || company?.vat,
    "nominativo": company?.haccp_manager || company?.owner_name,
    "e-mail / recapito del titolare": company?.owner_email,
    "data di pubblicazione": doc?.published_on
      ? new Date(doc.published_on).toLocaleDateString("it-IT") : null,
    "versione": doc?.version,
  };
  // La riga finale con data, utenza e impronta e' il timbro dell'accettazione:
  // prima di accettare non ha nulla da dire e si toglie.
  const testo = String(body || "").replace(/\n---\s*\n+\*Accettat[^*]*\*\s*$/m, "\n");
  return testo.replace(/«([^»]+)»/g, (intero, chiave) => {
    const v = valori[chiave.trim()];
    return v ? String(v) : "__________";
  });
}

// --- Il testo ---------------------------------------------------------------
// I documenti sono scritti in markdown semplice e si rendono qui, senza
// librerie: titoli, paragrafi, elenchi, tabelle, grassetto, righe orizzontali.
// Quello che serve ai due testi, niente di piu'.

function conGrassetto(testo, chiave) {
  const pezzi = String(testo).split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return pezzi.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**")) return <strong key={`${chiave}-${i}`}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("`") && p.endsWith("`")) return <code key={`${chiave}-${i}`}>{p.slice(1, -1)}</code>;
    return <React.Fragment key={`${chiave}-${i}`}>{p}</React.Fragment>;
  });
}

function celle(riga) {
  return riga.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
}

function Testo({ md }) {
  const blocchi = useMemo(() => {
    const righe = String(md || "").replace(/\r/g, "").split("\n");
    const out = [];
    let i = 0;
    while (i < righe.length) {
      const r = righe[i];
      const vuota = r.trim() === "";
      if (vuota) { i += 1; continue; }

      if (/^---+$/.test(r.trim())) { out.push({ t: "hr" }); i += 1; continue; }

      const h = r.match(/^(#{1,4})\s+(.*)$/);
      if (h) { out.push({ t: "h", liv: h[1].length, testo: h[2] }); i += 1; continue; }

      // Tabella: riga di intestazione, riga di separazione, poi le righe.
      if (r.trim().startsWith("|") && /^\s*\|[\s|:-]+\|\s*$/.test(righe[i + 1] || "")) {
        const intestazione = celle(r);
        const corpo = [];
        i += 2;
        while (i < righe.length && righe[i].trim().startsWith("|")) { corpo.push(celle(righe[i])); i += 1; }
        out.push({ t: "tab", intestazione, corpo });
        continue;
      }

      if (/^[-*]\s+/.test(r.trim())) {
        const voci = [];
        while (i < righe.length && /^[-*]\s+/.test(righe[i].trim())) {
          let voce = righe[i].trim().replace(/^[-*]\s+/, "");
          i += 1;
          // una voce puo' continuare sulla riga sotto, rientrata
          while (i < righe.length && /^\s{2,}\S/.test(righe[i]) && !/^[-*]\s+/.test(righe[i].trim())) {
            voce += " " + righe[i].trim(); i += 1;
          }
          voci.push(voce);
        }
        out.push({ t: "ul", voci });
        continue;
      }

      if (r.trim().startsWith(">")) {
        let testo = "";
        while (i < righe.length && righe[i].trim().startsWith(">")) {
          testo += (testo ? " " : "") + righe[i].trim().replace(/^>\s?/, ""); i += 1;
        }
        out.push({ t: "quote", testo });
        continue;
      }

      let par = r.trim();
      i += 1;
      while (i < righe.length && righe[i].trim() !== "" && !/^(#{1,4}\s|[-*]\s|>|\||---)/.test(righe[i].trim())) {
        par += " " + righe[i].trim(); i += 1;
      }
      out.push({ t: "p", testo: par });
    }
    return out;
  }, [md]);

  return (
    <div className="documento-legale">
      {blocchi.map((b, n) => {
        if (b.t === "hr") return <hr key={n} />;
        if (b.t === "h") {
          const H = b.liv <= 2 ? "h3" : "h4";
          return React.createElement(H, { key: n }, conGrassetto(b.testo, n));
        }
        if (b.t === "ul") {
          return <ul key={n}>{b.voci.map((v, k) => <li key={k}>{conGrassetto(v, `${n}-${k}`)}</li>)}</ul>;
        }
        if (b.t === "quote") {
          return <p key={n} className="documento-legale-nota">{conGrassetto(b.testo, n)}</p>;
        }
        if (b.t === "tab") {
          return (
            <table key={n} className="documento-legale-tabella">
              <thead><tr>{b.intestazione.map((c, k) => <th key={k}>{conGrassetto(c, `${n}-h-${k}`)}</th>)}</tr></thead>
              <tbody>
                {b.corpo.map((riga, k) => (
                  <tr key={k}>{riga.map((c, j) => <td key={j}>{conGrassetto(c, `${n}-${k}-${j}`)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          );
        }
        return <p key={n}>{conGrassetto(b.testo, n)}</p>;
      })}
    </div>
  );
}

// --- La schermata -----------------------------------------------------------

// L'accettazione e' della societa', non dello stabilimento: due punti vendita
// legati da `parent_company_id` sono la stessa persona giuridica, e lo stesso
// titolare del trattamento. Si accetta una volta sola, sulla madre.
export function aziendaLegale(company) {
  return company?.parent_company_id || company?.id || null;
}

export default function AccettazioneLegale({ documenti, company, onFatto, onEsci }) {
  const [lette, setLette] = useState({});      // id documento -> ha spuntato
  const [clausole, setClausole] = useState({}); // id documento -> artt. 1341-1342
  const [busy, setBusy] = useState(false);
  const [errore, setErrore] = useState("");

  const serveClausole = (d) => d.kind === "condizioni_servizio";
  const tutteSpuntate = documenti.every(
    (d) => lette[d.id] && (!serveClausole(d) || clausole[d.id])
  );

  const accetta = async () => {
    setBusy(true); setErrore("");
    try {
      const { data: ses } = await supabase.auth.getUser();
      const utente = ses?.user;
      if (!utente) throw new Error("Sessione scaduta: rientra e riprova.");

      const { data: profilo } = await supabase
        .from("profiles").select("full_name").eq("id", utente.id).maybeSingle();

      const righe = documenti.map((d) => ({
        company_id: aziendaLegale(company),
        document_id: d.id,
        accepted_by: utente.id,
        accepted_email: utente.email || null,
        accepted_name: profilo?.full_name || null,
        user_agent: typeof navigator !== "undefined" ? navigator.userAgent : null,
        clausole_specifiche: serveClausole(d) ? !!clausole[d.id] : false,
        sha256: d.sha256,
      }));

      const { error } = await supabase.from("legal_acceptances").insert(righe);
      if (error) throw error;

      // Le due date in Configurazione restano allineate, cosi' le schermate
      // che le leggono non raccontano una storia diversa.
      const oggi = new Date().toLocaleDateString("sv-SE");
      const aggiorna = {};
      if (documenti.some((d) => d.kind === "condizioni_servizio")) aggiorna.tos_accepted_at = oggi;
      if (documenti.some((d) => d.kind === "nomina_responsabile")) aggiorna.dpa_signed_at = oggi;
      if (Object.keys(aggiorna).length) {
        await supabase.from("companies").update(aggiorna).eq("id", aziendaLegale(company));
      }

      onFatto?.();
    } catch (e) {
      setErrore(e.message || "Non è stato possibile registrare l'accettazione.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="accettazione-legale">
      <div className="accettazione-legale-box">
        <header>
          <ShieldCheck size={20} color="#2F6F4E" />
          <div>
            <h2>Prima di continuare</h2>
            <p className="sub">
              Per <strong>{company?.name}</strong>. Leggi e accetta i documenti qui sotto:
              senza di essi l'applicazione non può trattare i dati della tua azienda.
            </p>
          </div>
        </header>

        {documenti.map((d) => (
          <section key={d.id} className="accettazione-legale-doc">
            <h3>
              {d.title}
              <span className="accettazione-legale-versione">
                versione {d.version}{d.published_on ? ` del ${new Date(d.published_on).toLocaleDateString("it-IT")}` : ""}
              </span>
            </h3>

            <div className="accettazione-legale-testo">
              <Testo md={compila(d.body, company, d)} />
            </div>

            <label className="accettazione-legale-spunta">
              <input
                type="checkbox"
                checked={!!lette[d.id]}
                onChange={(e) => setLette((s) => ({ ...s, [d.id]: e.target.checked }))}
              />
              <span>Ho letto e accetto il documento nella versione {d.version}.</span>
            </label>

            {serveClausole(d) && (
              <label className="accettazione-legale-spunta">
                <input
                  type="checkbox"
                  checked={!!clausole[d.id]}
                  onChange={(e) => setClausole((s) => ({ ...s, [d.id]: e.target.checked }))}
                />
                <span>
                  Ai sensi degli <strong>artt. 1341 e 1342 c.c.</strong> approvo specificamente le
                  clausole elencate in fondo al documento (esclusione di garanzie, rinnovo e
                  sospensione, assenza di garanzia di funzionamento, limitazione di responsabilità,
                  modifica unilaterale, foro competente).
                </span>
              </label>
            )}
          </section>
        ))}

        {errore && <p className="form-error">{errore}</p>}

        <p className="sub accettazione-legale-traccia">
          Dell'accettazione restano registrati la data, l'utenza che l'ha effettuata, la versione
          del documento e la sua impronta informatica. Puoi rileggere i testi in qualsiasi momento
          da Configurazione → Documenti legali.
        </p>

        <div className="accettazione-legale-azioni">
          <button type="button" className="btn-primary" disabled={!tutteSpuntate || busy} onClick={accetta}>
            <FileSignature size={16} /> {busy ? "Registrazione…" : "Accetto e continuo"}
          </button>
          <button type="button" className="btn-ghost" onClick={onEsci} disabled={busy}>
            <LogOut size={15} /> Esci
          </button>
        </div>
      </div>
    </div>
  );
}
