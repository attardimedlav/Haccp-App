import React, { useState } from "react";
import { Plus, Trash2, User, Pencil, Check, X, UserMinus, UserCheck } from "lucide-react";
import { useTable } from "../hooks/useTable";
import { useAuth } from "../AuthContext";
import { dataNascitaDaCf } from "../utils/codiceFiscale";
import { supabase } from "../supabaseClient";
import { SECURITY_ROLE_OPTIONS } from "./Organigramma";
import { DATORE_ROLES } from "./SicurezzaLavoro";
import { inForza, cessati } from "../utils/dipendenti";
import InformativaPrivacy from "./InformativaPrivacy";
import { generateNominaAttachment, findRlsName, findDatoreName } from "../utils/nominaTemplates";

// Verifica di un codice fiscale. NON lo genera: il codice fiscale vero lo
// assegna l'Agenzia delle Entrate e, nei casi di omocodia, sostituisce cifre
// con lettere, quindi un codice calcolato sarebbe una proposta e non una
// fonte. Qui si controlla soltanto quello che l'utente ha scritto, che e'
// dove nascono gli errori: una lettera battuta due volte, o il codice di
// un'altra persona incollato per sbaglio.
//
// Il carattere di controllo funziona anche sui codici omocodici, perche' si
// calcola sul codice cosi' com'e', lettere comprese.

const DISPARI = {
  "0":1,"1":0,"2":5,"3":7,"4":9,"5":13,"6":15,"7":17,"8":19,"9":21,
  A:1,B:0,C:5,D:7,E:9,F:13,G:15,H:17,I:19,J:21,K:2,L:4,M:18,N:20,
  O:11,P:3,Q:6,R:8,S:12,T:14,U:16,V:10,W:22,X:25,Y:24,Z:23,
};
const ALFABETO = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const VOCALI = "AEIOU";

function pari(c) {
  return c >= "0" && c <= "9" ? c.charCodeAt(0) - 48 : ALFABETO.indexOf(c);
}

// Via accenti, apostrofi, spazi e trattini: "BORZI'" -> BORZI, "D'URSO" ->
// DURSO, "LO PRESTI" -> LOPRESTI. E' cosi' che si formano le prime sei lettere.
function soloLettere(s) {
  return String(s || "")
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z]/g, "");
}

function terna(testo, isNome) {
  const t = soloLettere(testo);
  const cons = [...t].filter((c) => !VOCALI.includes(c));
  const voc = [...t].filter((c) => VOCALI.includes(c));
  // Nel nome, se le consonanti sono almeno quattro si prendono la prima, la
  // terza e la quarta. Nel cognome sempre le prime tre.
  const scelte = isNome && cons.length >= 4 ? [cons[0], cons[2], cons[3]] : cons.slice(0, 3);
  return (scelte.join("") + voc.join("") + "XXX").slice(0, 3);
}

function caratteroControllo(primi15) {
  let tot = 0;
  for (let i = 0; i < 15; i++) {
    const c = primi15[i];
    tot += i % 2 === 0 ? DISPARI[c] : pari(c);
  }
  return ALFABETO[tot % 26];
}

// Ritorna { livello: "ok" | "avviso" | "errore" | "", messaggio }
// "errore"  = il codice non puo' essere giusto (lunghezza o carattere di controllo)
// "avviso"  = il codice e' formalmente valido ma non sembra di questa persona
function verificaCf(cf, nome, cognome) {
  const v = String(cf || "").toUpperCase().replace(/\s/g, "");
  if (!v) return { livello: "", messaggio: "" };

  // Ai soggetti non residenti l'Agenzia assegna un codice numerico di 11
  // cifre: e' legittimo e non si verifica con questo algoritmo.
  if (/^\d{11}$/.test(v)) {
    return { livello: "ok", messaggio: "Codice numerico a 11 cifre da soggetto non residente: non verificabile." };
  }

  if (v.length !== 16) {
    return { livello: "errore", messaggio: `Sono ${v.length} caratteri invece di 16.` };
  }
  if (!/^[A-Z0-9]{16}$/.test(v)) {
    return { livello: "errore", messaggio: "Contiene caratteri non ammessi." };
  }

  const atteso = caratteroControllo(v.slice(0, 15));
  if (atteso !== v[15]) {
    return {
      livello: "errore",
      messaggio: `Carattere di controllo errato: l'ultima lettera dovrebbe essere ${atteso}, non ${v[15]}. Quasi sempre e' un carattere sbagliato o di troppo nel resto del codice.`,
    };
  }

  if (soloLettere(cognome) && soloLettere(nome)) {
    const attesoCognome = terna(cognome, false);
    const attesoNome = terna(nome, true);
    if (v.slice(0, 3) !== attesoCognome || v.slice(3, 6) !== attesoNome) {
      return {
        livello: "avviso",
        messaggio: `Il codice e' formalmente valido, ma le prime sei lettere (${v.slice(0, 6)}) non corrispondono a ${cognome} ${nome}: dovrebbero essere ${attesoCognome}${attesoNome}. Controlla che sia la persona giusta, oppure che il cognome in anagrafica sia quello di nascita.`,
      };
    }
  }

  return { livello: "ok", messaggio: "Codice fiscale valido." };
}

// --- Rinomina di una persona -------------------------------------------------
//
// In Cardine una persona non ha una chiave: nomine, visite mediche e corsi
// HACCP sono collegati all'anagrafica confrontando nome e cognome come
// stringa. Cambiare il nome solo qui in "Dipendenti" quindi non rinomina la
// persona, la sdoppia: le sue visite e i suoi attestati restano attaccati al
// nome vecchio e spariscono dalla sua scheda.
//
// work_safety_trainings non compare in questo elenco di proposito: gli
// attestati sono legati alla nomina per appointment_id, quindi seguono da soli.
const TABELLE_COLLEGATE = [
  { table: "work_safety_appointments", column: "person_name", label: "nomine e attestati di sicurezza" },
  { table: "medical_visits", column: "employee_name", label: "visite mediche" },
  { table: "training_records", column: "employee_name", label: "corsi HACCP" },
];

// Stessa normalizzazione degli spazi che useTable applica in scrittura: uno
// spazio invisibile in coda spezza il collegamento senza dare nessun errore.
function pulisci(s) {
  return String(s || "").trim().replace(/[ \t]+/g, " ");
}

function nomeCompleto(nome, cognome) {
  return `${pulisci(nome)} ${pulisci(cognome)}`.trim();
}

// Quante righe sono agganciate a questo nome. Si conta sui dati gia' caricati
// in pagina, cosi' il numero si puo' mostrare prima di salvare.
function conteggioCollegamenti(nome, { nomine = [], visite = [], corsiHaccp = [] }) {
  const n = pulisci(nome);
  return {
    nomine: nomine.filter((r) => pulisci(r.person_name) === n).length,
    visite: visite.filter((r) => pulisci(r.employee_name) === n).length,
    corsiHaccp: corsiHaccp.filter((r) => pulisci(r.employee_name) === n).length,
  };
}

async function spostaCollegamenti(companyId, da, a, soloQueste) {
  const elenco = soloQueste || TABELLE_COLLEGATE;
  const fatte = [];
  for (const t of elenco) {
    const { error } = await supabase
      .from(t.table)
      .update({ [t.column]: a })
      .eq("company_id", companyId)
      .eq(t.column, da);
    if (error) return { ok: false, errore: `${t.label}: ${error.message}`, fatte };
    fatte.push(t);
  }
  return { ok: true, fatte };
}

// Ordine voluto: prima si spostano i collegamenti, poi si cambia l'anagrafica.
// Se il primo passo fallisce non e' stato toccato niente. Se fallisce il
// secondo, i collegamenti tornano com'erano: meglio un salvataggio non
// riuscito che una persona spezzata in due.
async function rinominaPersona({ companyId, employeeId, nomeVecchio, nome, cognome, altriCampi = {} }) {
  const nuovo = nomeCompleto(nome, cognome);
  const vecchio = pulisci(nomeVecchio);
  if (!pulisci(nome) || !pulisci(cognome)) {
    return { ok: false, errore: "Nome e cognome non possono restare vuoti." };
  }

  const cambiaNome = nuovo !== vecchio;
  let spostati = { ok: true, fatte: [] };

  if (cambiaNome) {
    spostati = await spostaCollegamenti(companyId, vecchio, nuovo);
    if (!spostati.ok) return { ok: false, errore: spostati.errore };
  }

  const { error } = await supabase
    .from("employees")
    .update({ first_name: pulisci(nome), last_name: pulisci(cognome), ...altriCampi })
    .eq("id", employeeId)
    .eq("company_id", companyId);

  if (error) {
    if (cambiaNome) await spostaCollegamenti(companyId, nuovo, vecchio, spostati.fatte);
    return { ok: false, errore: error.message };
  }

  return { ok: true, nuovo, cambiaNome };
}

export default function Dipendenti() {
  // Il personale e' della societa', non dello stabilimento: con due punti
  // vendita legati, questi dati stanno sull'azienda madre.
  const { companyPersonale: company } = useAuth();
  const { items, add, remove, update, loading, reload } = useTable("employees", company?.id);
  const { items: appointments, add: addAppointment, reload: reloadAppointments } = useTable("work_safety_appointments", company?.id);
  // Servono solo per contare i collegamenti prima di rinominare una persona.
  const { items: medicalVisits, reload: reloadVisits } = useTable("medical_visits", company?.id);
  const { items: trainingRecords, reload: reloadCorsi } = useTable("training_records", company?.id);
  // Le ricevute dell'informativa privacy: una lettura sola per tutta la
  // pagina, invece di una per riga.
  const { items: firme, add: aggiungiFirma } = useTable("firme_lavoratore", company?.id);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [taxCode, setTaxCode] = useState("");
  const [jobRole, setJobRole] = useState("");
  const [department, setDepartment] = useState("");
  const [hireDate, setHireDate] = useState("");
  // Data e luogo di nascita servono agli attestati dei corsi, che si intestano
  // "nato a … il …". La data non si chiede: sta già dentro il codice fiscale e
  // si compila da sola quando lo si digita, così i due dati non possono
  // discordare. Il comune invece va scritto, perché nel codice è una sigla
  // catastale e tradurla richiederebbe la tabella di tutti i comuni.
  const [birthDate, setBirthDate] = useState("");
  const [birthPlace, setBirthPlace] = useState("");
  const [securityRole, setSecurityRole] = useState("Dipendente");
  const [nominaDate, setNominaDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  // --- Modifica di una persona gia' in elenco ---
  const [editId, setEditId] = useState(null);
  const [eNome, setENome] = useState("");
  const [eCognome, setECognome] = useState("");
  const [eCf, setECf] = useState("");
  const [eMansione, setEMansione] = useState("");
  const [eReparto, setEReparto] = useState("");
  const [eRuoloSicurezza, setERuoloSicurezza] = useState("Dipendente");
  // La cessazione: chi non lavora piu' qui. Non si cancella — i suoi
  // attestati e le sue visite restano agli atti e dimostrano che finche' c'e'
  // stato era in regola — ma da quella data in poi non genera piu' avvisi ne'
  // conteggi, perche' non e' piu' un obbligo di questa azienda.
  const [cessazione, setCessazione] = useState(null);   // { id, data }
  const [cessBusy, setCessBusy] = useState(false);
  const attivi = inForza(items);
  const usciti = cessati(items);

  const confermaCessazione = async () => {
    if (!cessazione?.data) return;
    setCessBusy(true);
    try {
      await update(cessazione.id, { ended_at: cessazione.data });
      setCessazione(null);
    } finally {
      setCessBusy(false);
    }
  };

  const [eBusy, setEBusy] = useState(false);
  const [eErr, setEErr] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    if (!firstName.trim() || !lastName.trim()) return;
    setBusy(true);
    await add({
      first_name: firstName,
      last_name: lastName,
      tax_code: taxCode ? taxCode.toUpperCase() : null,
      job_role: jobRole || null,
      department: department || null,
      birth_date: birthDate || null,
      birth_place: birthPlace.trim() || null,
      hire_date: hireDate || null,
      security_role: securityRole,
    });

    if (securityRole !== "Dipendente") {
      const nominaDateToUse = nominaDate || new Date().toISOString().slice(0, 10);
      // Se esiste un modello per questo ruolo (es. "RSPP Datore di Lavoro"), la
      // nomina viene generata da sola in Word e allegata subito: non blocca il
      // salvataggio se la generazione fallisce, in quel caso resta da allegare a mano.
      const nomina_attachment_path = await generateNominaAttachment({
        role: securityRole,
        company,
        personName: `${firstName} ${lastName}`,
        nominaDate: nominaDateToUse,
        rlsName: findRlsName(appointments),
        datoreName: findDatoreName(appointments, items),
      });
      await addAppointment({
        role: securityRole,
        person_name: `${firstName} ${lastName}`,
        nomina_issue_date: nominaDateToUse,
        issue_date: null,
        validity_years: null,
        expiry_date: null,
        nomina_attachment_path,
        attestato_attachment_path: null,
        note: "",
      });
    }

    // Avviso email al consulente: non blocca il salvataggio se fallisce, è solo un promemoria.
    try {
      const { data, error: fnError } = await supabase.functions.invoke("rapid-endpoint", {
        body: { company_id: company.id, first_name: firstName, last_name: lastName, job_role: jobRole || null },
      });
      if (fnError) console.error("Notifica nuovo dipendente - errore dalla function:", fnError);
      else console.log("Notifica nuovo dipendente - risposta:", data);
    } catch (err) {
      console.error("Notifica nuovo dipendente non inviata:", err);
    }

    setFirstName(""); setLastName(""); setTaxCode(""); setBirthDate(""); setBirthPlace(""); setJobRole(""); setDepartment(""); setHireDate(""); setSecurityRole("Dipendente");
    setNominaDate(new Date().toISOString().slice(0, 10));
    setBusy(false);
  };

  // Il controllo gira mentre si scrive: gli errori si vedono quando si e'
  // ancora davanti al documento da cui si sta copiando, non un mese dopo.
  const scriviCf = (valore) => {
    const v = valore.toUpperCase();
    setTaxCode(v);
    const nata = dataNascitaDaCf(v);
    if (nata && !birthDate) setBirthDate(nata);
  };

  const cfNuovo = verificaCf(taxCode, firstName, lastName);
  const cfModifica = verificaCf(eCf, eNome, eCognome);

  const apriModifica = (emp) => {
    setEditId(emp.id);
    setENome(emp.first_name || "");
    setECognome(emp.last_name || "");
    setECf(emp.tax_code || "");
    setEMansione(emp.job_role || "");
    setEReparto(emp.department || "");
    setERuoloSicurezza(emp.security_role || "Dipendente");
    setEErr("");
  };

  const chiudiModifica = () => { setEditId(null); setEErr(""); };

  const salvaModifica = async (emp) => {
    const vecchio = nomeCompleto(emp.first_name, emp.last_name);
    const nuovo = nomeCompleto(eNome, eCognome);
    if (!nuovo) { setEErr("Nome e cognome non possono restare vuoti."); return; }

    // Se il nome nuovo e' gia' di un'altra persona, rinominare unirebbe le due
    // posizioni senza dare errore: visite e attestati finirebbero mescolati.
    const collisione = items.some(
      (x) => x.id !== emp.id && nomeCompleto(x.first_name, x.last_name) === nuovo
    );
    if (collisione) {
      setEErr(`In elenco c'e' gia' ${nuovo}. Due persone non possono avere lo stesso nome: le loro visite e i loro attestati si mescolerebbero.`);
      return;
    }

    setEBusy(true);
    const esito = await rinominaPersona({
      companyId: company.id,
      employeeId: emp.id,
      nomeVecchio: vecchio,
      nome: eNome,
      cognome: eCognome,
      altriCampi: {
        tax_code: pulisci(eCf).toUpperCase() || null,
        job_role: pulisci(eMansione) || null,
        department: pulisci(eReparto) || null,
        // Il ruolo di sicurezza si corregge da qui. Prima si poteva solo
        // scegliere all'inserimento: un titolare registrato per sbaglio come
        // «Dipendente» restava tale, e da li' rientrava fra i lavoratori nel
        // quadro della formazione. E' successo su BELLO GIUSEPPE il
        // 25/10/2026, e si e' dovuto correggere con una query.
        security_role: eRuoloSicurezza || "Dipendente",
      },
    });
    setEBusy(false);

    if (!esito.ok) { setEErr(esito.errore); return; }
    await Promise.all([reload(), reloadAppointments(), reloadVisits(), reloadCorsi()]);
    chiudiModifica();
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Dipendenti</h2>
          <p className="sub">Anagrafica del personale, riusata nei menu a tendina delle schede che richiedono un nominativo (es. Sicurezza sul lavoro). Ogni nuovo inserimento avvisa via email il consulente.</p>
        </div>
      </div>

      <form onSubmit={submit} className="traccia-form">
        <div className="row-form">
          <input type="text" placeholder="Nome" required value={firstName} onChange={(e) => setFirstName(e.target.value)} className="note-input" />
          <input type="text" placeholder="Cognome" required value={lastName} onChange={(e) => setLastName(e.target.value)} className="note-input" />
          <input type="text" placeholder="Codice fiscale (opzionale)" value={taxCode}
            onChange={(e) => scriviCf(e.target.value)} maxLength={16}
            className="note-input" style={{ textTransform: "uppercase" }} />
        </div>
        {cfNuovo.livello && (
          <p className={"cf-esito cf-" + cfNuovo.livello}>{cfNuovo.messaggio}</p>
        )}
        <div className="row-form">
          <label className="field-label">Data di nascita
            <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} />
          </label>
          <input type="text" placeholder="Comune di nascita" value={birthPlace}
            onChange={(e) => setBirthPlace(e.target.value)} className="note-input" />
        </div>
        <div className="row-form">
          <input type="text" placeholder="Mansione (opzionale)" value={jobRole} onChange={(e) => setJobRole(e.target.value)} className="note-input" />
          <input type="text" placeholder="Reparto (opzionale)" value={department} onChange={(e) => setDepartment(e.target.value)} className="note-input" />
          <label className="field-label">Data assunzione (opzionale)
            <input type="date" value={hireDate} onChange={(e) => setHireDate(e.target.value)} />
          </label>
        </div>
        <label className="field-label">Ruolo di sicurezza
          <select value={securityRole} onChange={(e) => setSecurityRole(e.target.value)}>
            {SECURITY_ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        {securityRole !== "Dipendente" && (
          <>
            <label className="field-label">Data nomina
              <input type="date" value={nominaDate} onChange={(e) => setNominaDate(e.target.value)} />
            </label>
            <p className="sub" style={{ marginTop: -6 }}>
              Verrà creata automaticamente anche la relativa nomina in "Sicurezza sul lavoro → Allegati al DVR → Nomine", con questa data
              (utile per registrare nomine già fatte in passato, non solo quelle di oggi).
            </p>
          </>
        )}
        <button type="submit" className="btn-primary" disabled={busy || (securityRole !== "Dipendente" && !nominaDate)} style={{ alignSelf: "flex-start" }}>
          <Plus size={16} /> Aggiungi dipendente
        </button>
      </form>

      {loading ? (
        <p className="sub">Caricamento…</p>
      ) : items.length === 0 ? (
        <div className="empty"><p>Nessun dipendente registrato. Aggiungine uno per iniziare a usarlo nelle altre sezioni.</p></div>
      ) : (
        <ul className="log-list">
          {attivi.map((item) => {
            const inModifica = editId === item.id;
            const legami = inModifica
              ? conteggioCollegamenti(nomeCompleto(item.first_name, item.last_name),
                  { nomine: appointments, visite: medicalVisits, corsiHaccp: trainingRecords })
              : null;
            const totaleLegami = legami ? legami.nomine + legami.visite + legami.corsiHaccp : 0;
            const cambiaNome = inModifica
              && nomeCompleto(eNome, eCognome) !== nomeCompleto(item.first_name, item.last_name);

            return (
              <li key={item.id} className={"log-row" + (inModifica ? " editing log-row-wrap" : "") + (cessazione?.id === item.id ? " log-row-wrap" : "")}>
                <User size={15} color="#2F6F4E" />
                {inModifica ? (
                  <>
                    <input type="text" value={eNome} onChange={(e) => setENome(e.target.value)}
                      className="note-input edit-input" placeholder="Nome" aria-label="Nome" />
                    <input type="text" value={eCognome} onChange={(e) => setECognome(e.target.value)}
                      className="note-input edit-input" placeholder="Cognome" aria-label="Cognome" />
                    <input type="text" value={eCf} onChange={(e) => setECf(e.target.value.toUpperCase())}
                      maxLength={16} className="note-input edit-input" placeholder="Codice fiscale"
                      aria-label="Codice fiscale" style={{ textTransform: "uppercase" }} />
                    <input type="text" value={eMansione} onChange={(e) => setEMansione(e.target.value)}
                      className="note-input edit-input" placeholder="Mansione" aria-label="Mansione" />
                    <input type="text" value={eReparto} onChange={(e) => setEReparto(e.target.value)}
                      className="note-input edit-input" placeholder="Reparto" aria-label="Reparto" />
                    <select value={eRuoloSicurezza} aria-label="Ruolo di sicurezza"
                      onChange={(e) => setERuoloSicurezza(e.target.value)} className="edit-input">
                      {SECURITY_ROLE_OPTIONS.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                    <button className="icon-btn icon-btn-ok" onClick={() => salvaModifica(item)}
                      disabled={eBusy} aria-label="Salva"><Check size={15} /></button>
                    <button className="icon-btn" onClick={chiudiModifica} disabled={eBusy}
                      aria-label="Annulla"><X size={15} /></button>
                    <p className="dip-edit-note">
                      {eBusy
                        ? "Salvataggio in corso…"
                        : cambiaNome
                          ? (totaleLegami > 0
                              ? `Salvando, insieme al nome si spostano i suoi collegamenti — nomine e attestati di sicurezza: ${legami.nomine} · visite mediche: ${legami.visite} · corsi HACCP: ${legami.corsiHaccp} — così restano attaccati alla persona.`
                              : "Questa persona non ha ancora nomine, visite o corsi collegati.")
                          : "Le persone sono collegate a nomine, visite e corsi tramite nome e cognome: cambiandoli, i collegamenti vengono spostati insieme."}
                    </p>
                    {cfModifica.livello && cfModifica.livello !== "ok" && (
                      <p className={"cf-esito cf-" + cfModifica.livello}>{cfModifica.messaggio}</p>
                    )}
                    {eErr && <p className="dip-edit-err">{eErr}</p>}
                  </>
                ) : (
                  <>
                    <span className="log-main"><strong>{item.first_name} {item.last_name}</strong></span>
                    {item.tax_code
                      ? (() => {
                          const v = verificaCf(item.tax_code, item.first_name, item.last_name);
                          return (
                            <span className={"log-cf" + (v.livello === "errore" || v.livello === "avviso" ? " log-cf-dubbio" : "")}
                              title={v.messaggio}>
                              {item.tax_code}
                            </span>
                          );
                        })()
                      : <span className="log-cf log-cf-manca">codice fiscale mancante</span>}
                    {/* Il ruolo di sicurezza si legge dall'elenco.
                        Senza, dopo l'inserimento non si capiva piu' chi fosse
                        il datore di lavoro — e il datore e' l'unico che deve
                        restare fuori dalla formazione dei lavoratori e dalla
                        sorveglianza sanitaria, quindi e' proprio il dato che
                        si deve poter controllare a colpo d'occhio. */}
                    {item.security_role && item.security_role !== "Dipendente" && (
                      <span className={"lot-tag" + (DATORE_ROLES.includes(item.security_role) ? " pill-ok" : "")}>
                        {item.security_role}
                      </span>
                    )}
                    {item.job_role && <span className="log-unit">{item.job_role}</span>}
                    {item.department && <span className="log-note">{item.department}</span>}
                    <InformativaPrivacy item={item} company={company} firme={firme} aggiungi={aggiungiFirma} />
                    <button className="icon-btn" onClick={() => apriModifica(item)}
                      aria-label="Modifica nome e mansione"><Pencil size={14} /></button>
                    {/* Cessare non e' eliminare: la riga resta, con tutto il suo
                        storico, e smette soltanto di produrre obblighi. Il
                        cestino accanto cancella davvero, e serve solo quando una
                        persona e' stata inserita per sbaglio. */}
                    <button className="icon-btn" onClick={() => setCessazione({ id: item.id, data: new Date().toISOString().slice(0, 10) })}
                      aria-label="Non lavora piu' qui" title="Non lavora piu' qui"><UserMinus size={14} /></button>
                    <button className="icon-btn" onClick={() => remove(item.id)} aria-label="Elimina"><Trash2 size={14} /></button>
                  </>
                )}
                {cessazione?.id === item.id && (
                  <div style={{ flex: "1 1 100%", marginTop: 8, padding: "10px 12px", background: "#F3F6F2", border: "1px solid #D8DED6", borderRadius: 8 }}>
                    <p className="sub" style={{ margin: "0 0 6px" }}>
                      Da quando non lavora piu' qui. Attestati e visite restano agli atti; da questa
                      data in poi non compare piu' negli avvisi ne' nei conteggi.
                    </p>
                    <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                      <input type="date" value={cessazione.data} aria-label="Data di cessazione"
                        onChange={(e) => setCessazione({ ...cessazione, data: e.target.value })}
                        className="note-input edit-input" style={{ maxWidth: 180 }} />
                      <button className="btn-primary" disabled={cessBusy || !cessazione.data}
                        onClick={confermaCessazione}>{cessBusy ? "Salvo..." : "Conferma"}</button>
                      <button className="btn-primary" style={{ background: "#fff", color: "#6E7C73", border: "1px solid #D8DED6" }}
                        onClick={() => setCessazione(null)}>Annulla</button>
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {/* NON PIU' IN FORZA.
          In fondo e staccati, perche' non sono lavoro da fare: sono archivio.
          Restano raggiungibili perche' il giorno che un controllo chiede della
          formazione di due anni fa, l'attestato di chi nel frattempo se n'e'
          andato deve essere li', non da ricostruire. */}
      {usciti.length > 0 && (
        <div style={{ marginTop: 26 }}>
          <h3 style={{ marginBottom: 4 }}>Non piu' in forza</h3>
          <p className="sub" style={{ marginTop: 0 }}>
            Non generano avvisi ne' scadenze. I loro documenti restano dove sono, nelle rispettive
            schede, e si consultano come prima.
          </p>
          <ul className="log-list">
            {usciti.map((item) => (
              <li key={item.id} className="log-row" style={{ opacity: 0.75 }}>
                <User size={15} color="#6E7C73" />
                <span className="log-main"><strong>{item.first_name} {item.last_name}</strong></span>
                <span className="doc-type-tag">
                  Cessato il {String(item.ended_at).slice(0, 10).split("-").reverse().join("/")}
                </span>
                {item.job_role && <span className="log-unit">{item.job_role}</span>}
                <button className="icon-btn" onClick={() => update(item.id, { ended_at: null })}
                  aria-label="Rimetti in forza" title="E' tornato: rimettilo in forza"><UserCheck size={14} /></button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
