import React, { useState } from "react";
import { Plus, Trash2, Paperclip, FileText, Download, AlertTriangle, Award, HardHat, Wrench, Stethoscope, Network, Pencil, X, Check, ShieldAlert, GraduationCap, FileSignature, Wand2, PenLine, Lock, ShieldCheck, Users, Eye, HeartPulse, Flame, FolderOpen , Info} from "lucide-react";
import { useTable } from "../hooks/useTable";
import { useAuth } from "../AuthContext";
import { uploadAttachment, getAttachmentUrl } from "../hooks/useAttachment";
import { supabase } from "../supabaseClient";
import Organigramma from "./Organigramma";
import Conformita from "./Conformita";
import CorsoFormazione from "./CorsoFormazione";
import ArchivioCorsi from "./ChiusuraCorso";
import DocumentiSicurezza from "./DocumentiSicurezza";
import FirmaDocumento from "./FirmaDocumento";
import { generateNominaAttachment, findRlsName, findDatoreName } from "../utils/nominaTemplates";
import { inForza, nomiCessati, nonCessato } from "../utils/dipendenti";
import FascicoloSicurezza from "./FascicoloSicurezza";

// Il giudizio di idoneita' alla mansione (art. 41 c. 6 D.Lgs. 81/08).
//
// Valori chiusi, gli stessi ammessi dal vincolo sulla colonna
// medical_visits.giudizio: aggiungerne uno qui senza aggiungerlo la' fa
// respingere il salvataggio dal database.
//
// Non esiste una voce per il MOTIVO dell'inidoneita', e non va aggiunta: la
// diagnosi e' coperta dal segreto professionale (art. 25) e il datore di
// lavoro non puo' conoscerla. Il campo dice che cosa il lavoratore puo' fare,
// non perche'.
export const GIUDIZI = [
  { id: "idoneo", label: "Idoneo alla mansione", cls: "pill-ok" },
  { id: "idoneo_con_prescrizioni", label: "Idoneo con prescrizioni", cls: "pill-warn" },
  { id: "inidoneo_temporaneo", label: "Inidoneo temporaneamente", cls: "pill-alert" },
  { id: "inidoneo_permanente", label: "Inidoneo in modo permanente", cls: "pill-alert" },
];
export const etichettaGiudizio = (id) => GIUDIZI.find((g) => g.id === id) || null;

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const FUNZIONE_LETTURA = "clever-responder";

// Stessa conversione usata per bolle, etichette e registrazione sanitaria:
// i PDF passano interi, le foto si rimpiccioliscono a 2000 px prima di partire.
function fileInBase64(file) {
  return new Promise((resolve, reject) => {
    if (file.type === "application/pdf") {
      const r = new FileReader();
      r.onload = () => resolve({ data: String(r.result).split(",")[1], media_type: "application/pdf" });
      r.onerror = reject;
      r.readAsDataURL(file);
      return;
    }
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const lato = 2000;
      const scala = Math.min(1, lato / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scala);
      canvas.height = Math.round(img.height * scala);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve({ data: canvas.toDataURL("image/jpeg", 0.85).split(",")[1], media_type: "image/jpeg" });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Immagine non leggibile")); };
    img.src = url;
  });
}

const pulisciNome = (s) => String(s || "").trim().replace(/\s+/g, " ");
const stessoNome = (a, b) =>
  pulisciNome(a).toLowerCase().split(" ").sort().join(" ") ===
  pulisciNome(b).toLowerCase().split(" ").sort().join(" ");

// Dal titolo scritto sull'attestato all'incarico dell'app. Quello che non si
// riconosce resta "Altro": meglio una voce da correggere che una sbagliata.
export function incaricoDalCorso(titolo) {
  const t = String(titolo || "").toLowerCase();
  if (/primo soccorso/.test(t)) return "Addetto al Primo Soccorso";
  if (/antincendi|incendi/.test(t)) return "Addetto Antincendio";
  // "DL_RSPP" è come gli enti scrivono il corso del datore di lavoro che fa
  // da RSPP: senza questo finiva fra gli RSPP esterni. Vale anche il richiamo
  // all'art. 34, che è la norma di quel corso.
  // Molti attestati la sigla non la scrivono mai: "assunzione diretta del
  // Servizio di Prevenzione e Protezione" e' il modo in cui gli enti
  // descrivono il corso del datore di lavoro che fa da RSPP. Senza queste
  // due forme per esteso l'attestato finiva in "Altro", e l'incarico non
  // compariva piu' nella pagina dell'RSPP: "carico l'aggiornamento e non
  // lo riconosce".
  if (/rspp|responsabile del servizio di prevenzione|assunzione diretta del servizio di prevenzione/.test(t)) {
    return /datore|assunzione diretta|\bdl[\s_-]?rspp\b|art\.?\s*34/.test(t) ? "RSPP Datore di Lavoro" : "RSPP Esterno";
  }
  if (/\brls\b|rappresentante dei lavoratori/.test(t)) return "RLS";
  if (/preposto/.test(t)) return "Preposto";
  if (/\bdpi\b/.test(t)) return "Consegna DPI";
  if (/general|specific|lavorator/.test(t)) return "Formazione Generale e Specifica Lavoratori";
  return "Altro";
}

// Validità proposta quando l'attestato non la scrive. È una proposta, resta
// modificabile riga per riga: la periodicità dipende dall'accordo applicato.
export function anniProposti(incarico) {
  if (incarico === "Addetto al Primo Soccorso") return 3;
  if (incarico === "Preposto") return 2;
  if (incarico === "Altro") return "";
  return 5;
}

export const ROLE_OPTIONS = [
  "RSPP Datore di Lavoro",
  "RSPP Esterno",
  "Nomina Medico Competente",
  "Addetto al Primo Soccorso",
  "Addetto Antincendio",
  "Preposto",
  "RLS",
  "Consegna DPI",
  "Formazione Generale e Specifica Lavoratori",
  "Altro",
];

// I documenti che accompagnano il DVR e che in ispezione si chiedono sempre
// insieme alle nomine. Stanno tutti nella stessa sottosezione "Nomine"
// perché e' lo stesso fascicolo: chi lo esibisce lo sfoglia di seguito, non
// cerca in due posti. Le voci sono quelle previste dal D.Lgs. 81/08; la
// riunione periodica e' obbligatoria solo sopra i 15 lavoratori, per questo
// nell'elenco e' indicata come "se prevista".
export const ALLEGATO_TYPE_OPTIONS = [
  "Verbale di informazione dei lavoratori (art. 36)",
  "Verbale di formazione dei lavoratori (art. 37)",
  "Verbale di addestramento (art. 37, comma 5)",
  "Verbale di consegna dei DPI (art. 77)",
  "Verbale della riunione periodica, se prevista (art. 35)",
  "Verbale di sopralluogo annuale del medico competente (art. 25)",
  "Planimetria dei luoghi di lavoro",
  "Altro",
];

export const EQUIPMENT_TYPE_OPTIONS = [
  "Patentino Carrelli Elevatori (Muletto)",
  "Patentino Piattaforme Aeree (PLE)",
  "Patentino Gru / Mezzi Agricoli",
  "Verifica Periodica Impianto di Terra (D.P.R. 462/01)",
  "Manutenzione / Controllo Periodico Attrezzatura",
  "Altro",
];

export const COURSE_KIND_OPTIONS = ["Corso base", "Aggiornamento", "Altro"];

// Il medico competente è l'unico incarico che non appartiene a un lavoratore:
// non riceve formazione da aggiornare, ed è lui a svolgere le visite. Per
// questo si inserisce e si consulta dalla scheda "Visite Mediche" invece che
// da "Nomine e Attestati". Nel database resta una nomina come le altre, così
// l'organigramma continua a ritrovarlo senza modifiche.
export const MEDICO_ROLE = "Nomina Medico Competente";

// La formazione generale e specifica dei lavoratori sta tra gli "incarichi"
// solo per comodità: è l'unica voce che non è una nomina, ma un obbligo che
// riguarda ogni lavoratore. Per questo nella sua scheda non si mostrano né la
// data di nomina né il riquadro del verbale: non esistono, e mostrarli vuoti
// faceva sembrare che mancasse un documento.
export const FORMAZIONE_ROLE = "Formazione Generale e Specifica Lavoratori";

// Ruoli che identificano il datore di lavoro: e' escluso dagli elenchi dei
// lavoratori (sorveglianza sanitaria e formazione art. 37), perche' quegli
// obblighi riguardano i lavoratori, non lui.
export const DATORE_ROLES = ["Datore di Lavoro", "RSPP Datore di Lavoro"];

// Chi e' il datore di lavoro, riconosciuto una volta sola per tutta l'app.
//
// Il datore non e' un lavoratore ai sensi dell'art. 2 c. 1 lett. a del
// D.Lgs. 81/08: la formazione dell'art. 37 e la sorveglianza sanitaria non
// lo riguardano, e la sua formazione e' un'altra cosa — 16 ore da datore di
// lavoro, piu' il modulo RSPP se assume il ruolo.
//
// Riconoscerlo dal solo `security_role` dell'anagrafica non basta, e questo
// e' il difetto trovato il 25/10/2026 su BELLO GIUSEPPE: il titolare era
// escluso dall'elenco dei dipendenti ma rientrava dalle nomine, perche'
// qualcuno gli aveva intestato una nomina di formazione lavoratori. Nel
// quadro compariva fra i lavoratori con «mai svolto» — cioe' l'azienda
// dichiarava da sola un'inadempienza che non esiste.
//
// Qui si guarda da tutte e due le parti, e il confronto ignora l'ordine del
// nome perche' su attestati e nomine si trova sia "Bello Giuseppe" sia
// "Giuseppe Bello".
export function eDatoreDi(employees, appointments) {
  const chiave = (t) => String(t || "").trim().toLowerCase().split(/\s+/).sort().join(" ");
  const nomi = new Set();
  (appointments || [])
    .filter((a) => DATORE_ROLES.includes(a.role))
    .forEach((a) => { const k = chiave(a.person_name); if (k) nomi.add(k); });
  (employees || [])
    .filter((e) => DATORE_ROLES.includes(e.security_role))
    .forEach((e) => { const k = chiave(`${e.first_name || ""} ${e.last_name || ""}`); if (k) nomi.add(k); });
  return function (x) {
    if (!x) return false;
    if (typeof x === "string") return nomi.has(chiave(x));
    if (DATORE_ROLES.includes(x.security_role)) return true;
    return nomi.has(chiave(`${x.first_name || ""} ${x.last_name || ""}`));
  };
}

// La prima scheda: gli adempimenti nell'ordine del fascicolo, come li chiede
// un'ispezione. Sta davanti a tutte perche' e' quella da cui si capisce dove
// si e' messi, e da li' si entra nelle altre, che sono il banco di lavoro.
// LE PAGINE DELLA SICUREZZA, UNA PER VOCE DI MENU
//
// Dal 19/11/2026 ogni figura e ogni adempimento ha la sua pagina, aperta
// dalla tendina a sinistra. Non e' una riscrittura: sotto ci sono le stesse
// due schermate di prima — l'elenco degli incarichi e l'elenco degli
// allegati al DVR — filtrate su una cosa sola. Il dato resta dov'era; a
// cambiare e' che chi apre "Antincendio" vede gli addetti antincendio e
// nient'altro, e il modulo nasce gia' col ruolo giusto.
//
// "ruoli" dice quali incarichi mostrare; "chiave" quale verbale. Una pagina
// puo' avere tutti e due: la formazione dei lavoratori e' insieme un
// attestato intestato alla persona e un verbale della giornata.
const PAGINE_SICUREZZA = [
  {
    id: "rspp", label: "RSPP e nomina", icon: ShieldCheck,
    ruoli: ["RSPP Datore di Lavoro", "RSPP Esterno"],
    nota: "Responsabile del servizio di prevenzione e protezione. La designazione è un obbligo non delegabile del datore di lavoro (art. 17, comma 1, lett. b).",
  },
  {
    id: "rls", label: "RLS e nomina", icon: Users,
    ruoli: ["RLS"],
    nota: "Rappresentante dei lavoratori per la sicurezza (artt. 47 e 48). Se i lavoratori non lo hanno eletto serve il verbale di mancata elezione, e ci si rivolge all'RLS territoriale.",
  },
  {
    id: "primosoccorso", label: "Primo soccorso e nomine", icon: HeartPulse,
    ruoli: ["Addetto al Primo Soccorso"],
    nota: "Addetti al primo soccorso: almeno un lavoratore designato e formato (artt. 18 e 45, D.M. 388/2003).",
  },
  {
    id: "antincendio", label: "Antincendio e nomine", icon: Flame,
    ruoli: ["Addetto Antincendio"],
    nota: "Addetti alla prevenzione incendi e gestione delle emergenze (artt. 18 e 46, D.M. 2 settembre 2021).",
  },
  {
    id: "preposti", label: "Preposti e nomina", icon: HardHat,
    ruoli: ["Preposto"],
    nota: "Preposti: si individuano dove c'è chi sovrintende al lavoro altrui (art. 2, lett. e), con la formazione dell'art. 37, comma 7.",
  },
  {
    id: "informazione", label: "Informazione dei lavoratori", icon: Info,
    chiave: ["Verbale di informazione"],
    tipo: "Verbale di informazione dei lavoratori (art. 36)",
    nota: "Informazione su rischi, misure di prevenzione, procedure di emergenza e figure della sicurezza (art. 36). Qui si conserva il verbale firmato dai lavoratori.",
  },
  {
    id: "formazionelav", label: "Formazione dei lavoratori", icon: GraduationCap,
    ruoli: [FORMAZIONE_ROLE],
    // Il secondo prefisso e' la voce vecchia, "informazione E formazione",
    // con cui sono stati caricati i verbali fino a oggi: quelle righe
    // riguardano tutte e due le cose e vanno viste in tutte e due le pagine.
    // Non si rinominano: un documento firmato si chiama come si chiama.
    chiave: ["Verbale di formazione", "Verbale di informazione e formazione"],
    tipo: "Verbale di formazione dei lavoratori (art. 37)",
    nota: "Formazione generale e specifica dei lavoratori (art. 37, Accordo Stato-Regioni). Sopra gli attestati di ciascuno con la loro scadenza, sotto i verbali delle giornate di formazione.",
  },
  {
    id: "addestramento", label: "Addestramento", icon: Wrench,
    chiave: ["Verbale di addestramento"],
    tipo: "Verbale di addestramento (art. 37, comma 5)",
    nota: "L'addestramento è cosa diversa dalla formazione: si fa sul campo, sull'attrezzatura o sul DPI, e va tracciato da chi lo ha erogato (art. 37, comma 5).",
  },
  {
    id: "dpi", label: "Consegna dei DPI", icon: ShieldAlert,
    chiave: ["Verbale di consegna dei DPI"],
    tipo: "Verbale di consegna dei DPI (art. 77)",
    nota: "Consegna dei dispositivi di protezione individuale con l'addestramento al loro uso, firmata dal lavoratore (art. 77).",
  },
];

const FASCICOLO_SUB_TAB = { id: "fascicolo", label: "Fascicolo", icon: FolderOpen };
const ORGANIGRAMMA_SUB_TAB = { id: "organigramma", label: "Organigramma", icon: Network };
const CONFORMITA_SUB_TAB = { id: "conformita", label: "Conformità", icon: ShieldAlert };

const DVR_SUB_TABS = [
  { id: "dvr", label: "DVR", icon: FileText },
  { id: "allegati", label: "Allegati al DVR", icon: Paperclip },
];

// I corsi organizzati dall'azienda stanno prima delle nomine di proposito:
// nell'ordine di lavoro si eroga la formazione e poi si registra l'attestato,
// non il contrario.
const CORSI_SUB_TAB = { id: "corsi", label: "Corsi", icon: GraduationCap };
// Dal 05/10/2026 questa scheda tiene solo la formazione: incarichi, attestati
// e quadro. I documenti di nomina stanno in Allegati al DVR → Nomine, accanto
// a "Prepara un documento" che li genera. L'id resta "nomine" perché lo usano
// Panoramica e ricerca per arrivarci.
const NOMINE_SUB_TAB = { id: "nomine", label: "Attestati", icon: Award };

const EQUIPMENT_SUB_TAB = { id: "attrezzature", label: "Attrezzature", icon: Wrench };
const MEDICAL_SUB_TAB = { id: "visitemediche", label: "Visite Mediche", icon: Stethoscope };

// Un'icona e un colore per ogni tipo di incarico, così nella scheda Attestati
// si riconosce il corso a colpo d'occhio prima ancora di leggerne il nome.
// Solo icone già usate altrove nell'app: la versione di lucide-react del repo
// le ha di sicuro. I colori ricalcano quelli dei riquadri dell'organigramma.
export const CORSO_ICONE = {
  "RSPP Datore di Lavoro": { icon: ShieldCheck, tone: "rspp", label: "RSPP" },
  "RSPP Esterno": { icon: ShieldCheck, tone: "rspp", label: "RSPP" },
  "RLS": { icon: Users, tone: "rls", label: "RLS" },
  "Preposto": { icon: Eye, tone: "preposto", label: "Preposto" },
  "Addetto al Primo Soccorso": { icon: HeartPulse, tone: "soccorso", label: "Primo soccorso" },
  "Addetto Antincendio": { icon: Flame, tone: "antincendio", label: "Antincendio" },
  "Nomina Medico Competente": { icon: Stethoscope, tone: "medico", label: "Medico competente" },
  "Consegna DPI": { icon: HardHat, tone: "dpi", label: "DPI" },
  "Formazione Generale e Specifica Lavoratori": { icon: GraduationCap, tone: "formazione", label: "Formazione lavoratori" },
};
const CORSO_ICONA_ALTRO = { icon: Award, tone: "altro", label: "Altro" };
export const iconaCorso = (role) => CORSO_ICONE[role] || CORSO_ICONA_ALTRO;

// stato: "pill-ok" | "pill-warn" | "pill-alert" | null — il pallino in basso
// a destra dice se la formazione di quell'incarico è valida, in scadenza o
// scaduta/mancante.
export function CorsoIcona({ role, size = 16, stato, title }) {
  const { icon: Icona, tone, label } = iconaCorso(role);
  const pallino = stato === "pill-ok" ? "ok" : stato === "pill-warn" ? "warn" : stato === "pill-alert" ? "alert" : null;
  return (
    <span className={`corso-ico corso-ico-${tone}` + (size <= 14 ? " corso-ico-sm" : "")} title={title || label} aria-label={title || label}>
      <Icona size={size} strokeWidth={2.2} />
      {pallino && <span className={`corso-ico-dot corso-ico-dot-${pallino}`} />}
    </span>
  );
}

function fmtDate(d) {
  if (!d) return "";
  return new Date(d).toLocaleDateString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
}

export function addYears(dateStr, years) {
  if (!dateStr || !years) return "";
  const d = new Date(dateStr);
  d.setFullYear(d.getFullYear() + Number(years));
  return d.toISOString().slice(0, 10);
}

// La scadenza che conta davvero. Un attestato spesso non la scrive, e allora
// si ricava dalla data del corso piu' gli anni di validita'. Prima si guardava
// il solo campo expiry_date: un aggiornamento caricato senza scadenza non
// contava niente, e la persona continuava a risultare scoperta.
export function scadenzaEffettiva(t) {
  if (!t) return "";
  if (t.expiry_date) return t.expiry_date;
  if (t.issue_date && t.validity_years) return addYears(t.issue_date, t.validity_years);
  return "";
}

export function expiryInfo(expiryDate) {
  if (!expiryDate) return null;
  const end = new Date(expiryDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((end - today) / 86400000);
  const dateLabel = fmtDate(expiryDate);
  if (diffDays < 0) return { label: `Scaduto il ${dateLabel}`, cls: "pill-alert" };
  if (diffDays <= 60) return { label: `Scade il ${dateLabel} (tra ${diffDays}g)`, cls: "pill-warn" };
  return { label: `Valido fino al ${dateLabel}`, cls: "pill-ok" };
}

function AttachmentLink({ path }) {
  const [url, setUrl] = useState(null);
  if (!path) return <span className="none-label">Nessun file allegato</span>;
  if (!url) { getAttachmentUrl(path).then(setUrl); return <span className="none-label">Caricamento allegato…</span>; }
  return (
    <a className="attachment-link" href={url} target="_blank" rel="noreferrer">
      <FileText size={16} /><span className="attachment-name">{path.split("/").pop()}</span><Download size={14} />
    </a>
  );
}

// Un allegato al DVR, con accanto la sua copia firmata.
//
// Il documento che l'app genera e' una bozza: la si stampa, la firmano le
// persone che devono firmarla — il RLS, gli incaricati, i lavoratori presenti,
// il medico — e la scansione torna qui. Il cliente vede soltanto quella: la
// bozza non firmata nelle sue mani varrebbe come prova di niente, e in
// ispezione un documento senza firme fa piu' danno che la sua assenza.
// Finche' la copia firmata non c'e', il cliente sa che il documento esiste ed
// e' in lavorazione, ma non puo' scaricarlo.
function AllegatoDvr({ item, isConsultant, companyId, onAggiorna, onElimina }) {
  const [busy, setBusy] = useState(false);
  const [errore, setErrore] = useState("");

  const allega = async (e) => {
    const file = e.target.files?.[0] || null;
    setErrore("");
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) { setErrore("File troppo grande (limite 12 MB)."); e.target.value = ""; return; }
    setBusy(true);
    try {
      const path = await uploadAttachment(companyId, file);
      await onAggiorna(item.id, { signed_attachment_path: path });
    } catch (err) {
      setErrore("Caricamento non riuscito: " + (err?.message || err));
    } finally {
      setBusy(false);
      e.target.value = "";
    }
  };

  return (
    <li className="dish-row">
      <div className="dish-top">
        <strong>{item.title}</strong>
        {isConsultant && (
          <button className="icon-btn" onClick={() => onElimina(item.id)} aria-label="Elimina"><Trash2 size={14} /></button>
        )}
      </div>
      <div className="traccia-meta">
        <span className="log-time">{fmtDate(item.doc_date)}</span>
        {!item.signed_attachment_path && <span className="pill pill-warn">in attesa della copia firmata</span>}
      </div>
      {item.note && <p className="pest-note">{item.note}</p>}

      {isConsultant ? (
        <>
          <span className="none-label" style={{ marginTop: 4 }}>Bozza generata (non visibile al cliente)</span>
          <AttachmentLink path={item.attachment_path} />
          <span className="none-label" style={{ marginTop: 8 }}>Copia stampata e firmata</span>
          {item.signed_attachment_path ? (
            <div className="traccia-meta" style={{ gap: 8 }}>
              <AttachmentLink path={item.signed_attachment_path} />
              <button type="button" className="icon-btn" aria-label="Togli la copia firmata"
                onClick={() => onAggiorna(item.id, { signed_attachment_path: null })}>
                <Trash2 size={13} />
              </button>
            </div>
          ) : (
            <span className="none-label">nessuna copia firmata</span>
          )}
          {errore && <span className="file-error"><AlertTriangle size={13} /> {errore}</span>}
          <label className="link-btn" style={{ cursor: "pointer", margin: "4px 0 0" }}>
            <Paperclip size={14} /> {busy ? "Caricamento…" : (item.signed_attachment_path ? "Sostituisci la copia firmata" : "Allega firmato")}
            <input type="file" accept=".pdf,image/*" hidden onChange={allega} disabled={busy} />
          </label>
        </>
      ) : item.signed_attachment_path ? (
        <AttachmentLink path={item.signed_attachment_path} />
      ) : (
        <span className="none-label">In attesa della copia firmata.</span>
      )}
    </li>
  );
}

export default function SicurezzaLavoro({ subTab, setSubTab, onVaiAiDipendenti }) {
  // Il personale e' della societa', non dello stabilimento: con due punti
  // vendita legati, questi dati stanno sull'azienda madre.
  const { companyPersonale: company, consultantCompanies } = useAuth();
  // Organizzare un corso è lavoro del consulente: è lui che redige il progetto
  // formativo, mette il docente e firma gli attestati. Al cliente la scheda
  // resta visibile — i corsi fatti li deve poter esibire — ma il pulsante per
  // crearne uno no.
  const isConsultant = (consultantCompanies || []).length > 0;
  const { items: dvrDocs, add: addDvrDoc, remove: removeDvrDoc, update: updateDvrDoc, loading: dvrLoading } = useTable("dvr_documents", company?.id);
  // Documento aperto in firma: l'id della riga di dvr_documents.
  // Firma raccolta sul posto (tela di firma, foglio delle firme sul PDF):
  // spenta il 04/10/2026. Dal momento in cui i documenti escono già firmati
  // con l'immagine del firmatario, far firmare a mano sul tablet era una
  // seconda strada per la stessa cosa, mai usata.
  //
  // Il pannello NON è stato rimosso: restano il componente FirmaDocumento,
  // `src/utils/firmaPdf.js` e la tabella document_signatures con le firme già
  // raccolte, che devono restare verificabili. Si riaccende rimettendo questa
  // costante a true, e serve il giorno in cui qualcuno chiederà di far
  // sottoscrivere il DVR all'RLS in azienda: quella è una firma raccolta dalla
  // persona, e l'immagine apposta dal consulente non la sostituisce.
  const FIRMA_SUL_POSTO = false;
  const [firmaDvrId, setFirmaDvrId] = useState(null);
  const { items: appointments, add: addAppointment, remove: removeAppointment, update: updateAppointment, loading: appointmentsLoading, ultimoErrore: erroreIncarichi } = useTable("work_safety_appointments", company?.id);
  const { items: equipmentChecks, add: addEquipmentCheck, remove: removeEquipmentCheck, loading: equipmentLoading } = useTable("equipment_checks", company?.id);
  const { items: medicalVisits, add: addMedicalVisit, remove: removeMedicalVisit, loading: medicalLoading } = useTable("medical_visits", company?.id);
  const { items: employeesTutti, add: addEmployee } = useTable("employees", company?.id);
  // Il quadro della formazione, la sorveglianza sanitaria e i suggerimenti
  // dei nomi guardano solo chi e' in forza. I documenti dei cessati restano
  // dove sono: si consultano, ma non chiedono piu' niente.
  const employees = inForza(employeesTutti);
  const { items: trainings, add: addTraining, remove: removeTraining } = useTable("work_safety_trainings", company?.id);

  const showEquipmentTab = !!company?.active_equipment_checks;
  const showMedicalTab = !!company?.active_medical_surveillance;
  const visibleSubTabs = [
    FASCICOLO_SUB_TAB,
    ORGANIGRAMMA_SUB_TAB,
    ...DVR_SUB_TABS,
    CORSI_SUB_TAB,
    NOMINE_SUB_TAB,
    ...(showEquipmentTab ? [EQUIPMENT_SUB_TAB] : []),
    ...(showMedicalTab ? [MEDICAL_SUB_TAB] : []),
    CONFORMITA_SUB_TAB,
  ];

  React.useEffect(() => {
    if (subTab === "attrezzature" && !showEquipmentTab) {
      setSubTab("dvr");
    }
    if (subTab === "visitemediche" && !showMedicalTab) {
      setSubTab("dvr");
    }
  }, [showEquipmentTab, showMedicalTab, subTab]);

  const dvrItems = dvrDocs.filter((d) => d.kind === "dvr");
  const allegatiItems = dvrDocs.filter((d) => d.kind === "allegato");

  // La pagina aperta dalla tendina, quando e' una delle pagine per figura o
  // per verbale. Da qui in giu' due elenchi — incarichi e allegati — si
  // restringono a quello che quella pagina deve mostrare.
  const pagina = PAGINE_SICUREZZA.find((x) => x.id === subTab) || null;

  // Il verbale si riconosce dall'inizio del titolo, perche' il tipo scelto
  // nella tendina ci finisce davanti e il dettaglio si aggiunge in coda.
  // Il confronto e' sul prefisso corto ("Verbale di informazione") e non sul
  // testo intero: cosi' le righe scritte quando la voce si chiamava
  // "informazione e formazione" restano dove le cerca chi le ha caricate.
  const allegatiDellaPagina = pagina?.chiave
    ? allegatiItems.filter((d) => {
        const t = String(d.title || "").toLowerCase();
        return pagina.chiave.some((k) => t.startsWith(k.toLowerCase()));
      })
    : allegatiItems;

  // --- Informazione dei lavoratori, uno per uno (06/12/2026) ---
  // L'informazione dell'art. 36 si da' a ogni lavoratore e si dimostra per
  // ogni lavoratore: un verbale collettivo firmato da tutti va bene, ma chi
  // consegna foglio per foglio aveva una pagina che mostrava i documenti e
  // non le persone, e quindi non si vedeva chi mancava. Qui l'elenco parte
  // dal personale in forza.
  // Il legame fra foglio e persona sta nel titolo, dopo il trattino lungo:
  // cosi' non serve una colonna nuova e il filtro per prefisso che gia'
  // esiste continua a riconoscere questi documenti come verbali di
  // informazione.
  const nomeNormalizzato = (t) =>
    String(t || "").trim().toLowerCase().replace(/\s+/g, " ").split(" ").sort().join(" ");
  const nomeDalTitolo = (titolo) => {
    const parti = String(titolo || "").split("\u2014");
    return parti.length > 1 ? parti[parti.length - 1].trim() : "";
  };

  // Il datore di lavoro resta fuori, come dal quadro della formazione e dalle
  // visite mediche: l'informazione dell'art. 36 e' un obbligo verso i
  // lavoratori, e lui lavoratore non e' (art. 2 c. 1 lett. a). Elencarlo qui
  // con «da consegnare» sarebbe l'azienda che si autodenuncia per un
  // adempimento che non le compete. Vale anche quando fa da RSPP.
  const eDatoreInformazione = eDatoreDi(employees, appointments);
  const nomiInForza = employees
    .filter((e) => !eDatoreInformazione(e))
    .map((e) => `${e.first_name || ""} ${e.last_name || ""}`.trim())
    .filter(Boolean);
  const chiaviInForza = new Set(nomiInForza.map(nomeNormalizzato));

  const lavoratoriInformazione = [...new Set(nomiInForza)]
    .sort((a, b) => a.localeCompare(b, "it"))
    .map((nome) => ({
      nome,
      doc: allegatiDellaPagina
        .filter((d) => nomeNormalizzato(nomeDalTitolo(d.title)) === nomeNormalizzato(nome))
        .sort((a, b) => new Date(b.doc_date || 0) - new Date(a.doc_date || 0))[0] || null,
    }));

  // Nell'elenco sotto restano i verbali collettivi: i fogli intestati a una
  // persona si vedono gia' accanto al suo nome, e mostrarli due volte
  // farebbe sembrare che siano il doppio.
  const allegatiVisibili =
    pagina?.id === "informazione"
      ? allegatiDellaPagina.filter((d) => !chiaviInForza.has(nomeNormalizzato(nomeDalTitolo(d.title))))
      : allegatiDellaPagina;

  const [infoPer, setInfoPer] = useState(null);
  const [infoFile, setInfoFile] = useState(null);
  const [infoDate, setInfoDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [infoBusy, setInfoBusy] = useState(false);
  const [infoError, setInfoError] = useState("");

  const apriInformazionePer = (nome) => {
    setInfoPer(nome);
    setInfoFile(null);
    setInfoDate(new Date().toISOString().slice(0, 10));
    setInfoError("");
  };

  const salvaInformazione = async (nome) => {
    if (!infoFile) { setInfoError("Scegli il file del verbale firmato da " + nome + "."); return; }
    setInfoBusy(true);
    setInfoError("");
    try {
      const attachment_path = await uploadAttachment(company.id, infoFile);
      await addDvrDoc({
        kind: "allegato",
        title: `${pagina.tipo} \u2014 ${nome}`,
        doc_date: infoDate,
        attachment_path,
        note: null,
      });
      setInfoPer(null);
      setInfoFile(null);
    } catch (err) {
      setInfoError("Errore durante il caricamento: " + err.message);
    } finally {
      setInfoBusy(false);
    }
  };

  // --- Form DVR / Allegati (condiviso) ---
  const [docTitle, setDocTitle] = useState("");
  const [docDate, setDocDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [docFile, setDocFile] = useState(null);
  const [docNote, setDocNote] = useState("");
  const [docError, setDocError] = useState("");
  const [docBusy, setDocBusy] = useState(false);

  const onDocFileChange = (e) => {
    const f = e.target.files?.[0] || null;
    setDocError("");
    if (f && f.size > MAX_FILE_BYTES) { setDocError("File troppo grande (limite 8 MB)."); setDocFile(null); e.target.value = ""; return; }
    setDocFile(f);
  };

  const submitDoc = (kind) => async (e) => {
    e.preventDefault();
    if (!docTitle.trim()) return;
    setDocBusy(true);
    setDocError("");
    try {
      let attachment_path = null;
      if (docFile) attachment_path = await uploadAttachment(company.id, docFile);
      await addDvrDoc({ kind, title: docTitle, doc_date: docDate, attachment_path, note: docNote });
      setDocTitle(""); setDocNote(""); setDocFile(null);
      setDocDate(new Date().toISOString().slice(0, 10));
      const input = document.getElementById(`${kind}-file-input`);
      if (input) input.value = "";
    } catch (err) {
      setDocError("Errore durante il caricamento: " + err.message);
    } finally {
      setDocBusy(false);
    }
  };

  // I corsi di un incarico, dal più recente. La validità dell'incarico è
  // quella dell'ultimo corso fatto: è l'aggiornamento più recente a dire se
  // la persona è ancora in regola, non la nomina, che di suo non scade.
  const trainingsFor = (appointmentId) =>
    trainings
      .filter((t) => t.appointment_id === appointmentId)
      .sort((a, b) => new Date(b.issue_date || 0) - new Date(a.issue_date || 0));

  const latestTraining = (appointmentId) => {
    const tutti = trainingsFor(appointmentId);
    if (tutti.length === 0) return null;
    const conScadenza = tutti.filter((t) => scadenzaEffettiva(t));
    // Nessun corso porta una scadenza: vale comunque il piu' recente, cosi'
    // l'incarico smette di risultare «mai svolto» e si legge «senza scadenza»,
    // che e' la cosa da andare a correggere.
    if (conScadenza.length === 0) return tutti[0];
    // fra i corsi con scadenza vale quello che scade più tardi
    return conScadenza.reduce((best, t) =>
      !best || new Date(scadenzaEffettiva(t)) > new Date(scadenzaEffettiva(best)) ? t : best, null);
  };

  const appointmentStatus = (appointmentId) => {
    const t = latestTraining(appointmentId);
    return t ? expiryInfo(scadenzaEffettiva(t)) : null;
  };

  // --- Form Nomine e Attestati ---
  const [role, setRole] = useState(ROLE_OPTIONS[0]);
  const [personName, setPersonName] = useState("");
  const [nominaIssueDate, setNominaIssueDate] = useState("");
  const [issueDate, setIssueDate] = useState("");
  const [validityYears, setValidityYears] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [apptNominaFile, setApptNominaFile] = useState(null);
  const [apptAttestatoFile, setApptAttestatoFile] = useState(null);
  const [apptNote, setApptNote] = useState("");
  const [apptError, setApptError] = useState("");
  const [apptBusy, setApptBusy] = useState(false);
  // Lettura dell'attestato: un documento può contenere un solo attestato
  // (allora compila il modulo) oppure l'elenco di più partecipanti (allora
  // si registrano tutti insieme, senza riscrivere nome per nome).
  const [leggendoAttestato, setLeggendoAttestato] = useState(false);
  const [lettiDaAttestato, setLettiDaAttestato] = useState([]);
  const [avvisoLettura, setAvvisoLettura] = useState("");
  const [batchBusy, setBatchBusy] = useState(false);
  // Il modulo di inserimento si apre nel punto in cui serve:
  // null = chiuso, "" = nuovo nominativo libero, altrimenti il nome della
  // persona a cui si sta aggiungendo un incarico.
  const [addingFor, setAddingFor] = useState(null);
  // "elenco" = le schede per persona; "quadro" = lo schema riassuntivo.
  const [nomineView, setNomineView] = useState("elenco");

  // Aprendo una pagina di verbale il titolo nasce gia' col tipo giusto:
  // quello che resta da scrivere e' il dettaglio — la data, il reparto —
  // che si aggiunge in coda.
  React.useEffect(() => {
    if (pagina?.tipo) setDocTitle(pagina.tipo);
    else if (pagina) setDocTitle("");
  }, [subTab]);   // eslint-disable-line react-hooks/exhaustive-deps

  // Dentro una pagina di ruolo l'incarico lo decide la pagina, non il lettore
  // dell'attestato: quando il documento non viene riconosciuto il lettore
  // torna "Altro", e l'incarico finiva registrato come "Altro" mentre la
  // pagina diceva Preposto. La riga c'era ma la persona non compariva piu' da
  // nessuna parte, e sembrava che il salvataggio non funzionasse.
  const incaricoDaLettura = (letto) =>
    (pagina?.ruoli && !pagina.ruoli.includes(letto)) ? pagina.ruoli[0] : letto;
  const notaIncaricoForzato = (letto) =>
    (pagina?.ruoli && !pagina.ruoli.includes(letto))
      ? ` L'attestato non e' stato riconosciuto come corso da ${pagina.ruoli[0].toLowerCase()}: l'incarico resta ${pagina.ruoli[0]}, controlla il documento.`
      : "";

  const openAddFor = (name) => {
    setAddingFor(name);
    setPersonName(name || "");
    // Sulla pagina di una figura l'incarico e' gia' deciso: chi apre
    // "Antincendio" sta aggiungendo un addetto antincendio, e sceglierlo di
    // nuovo in una tendina di dieci voci e' solo un modo per sbagliarlo.
    setRole(pagina?.ruoli ? pagina.ruoli[0] : ROLE_OPTIONS[0]);
    setNominaIssueDate(""); setIssueDate(""); setValidityYears(""); setExpiryDate("");
    setApptNominaFile(null); setApptAttestatoFile(null); setApptNote(""); setApptError("");
    setLettiDaAttestato([]); setAvvisoLettura("");
  };

  const handleIssueChange = (value) => {
    setIssueDate(value);
    if (validityYears) setExpiryDate(addYears(value, validityYears));
  };
  const handleYearsChange = (value) => {
    setValidityYears(value);
    if (issueDate) setExpiryDate(addYears(issueDate, value));
  };

  const onApptNominaFileChange = (e) => {
    const f = e.target.files?.[0] || null;
    setApptError("");
    if (f && f.size > MAX_FILE_BYTES) { setApptError("File troppo grande (limite 8 MB)."); setApptNominaFile(null); e.target.value = ""; return; }
    setApptNominaFile(f);
  };

  const onApptAttestatoFileChange = async (e) => {
    const f = e.target.files?.[0] || null;
    setApptError("");
    setAvvisoLettura("");
    setLettiDaAttestato([]);
    if (f && f.size > MAX_FILE_BYTES) { setApptError("File troppo grande (limite 8 MB)."); setApptAttestatoFile(null); e.target.value = ""; return; }
    setApptAttestatoFile(f);
    if (!f) return;

    setLeggendoAttestato(true);
    try {
      const { data: b64, media_type } = await fileInBase64(f);
      const { data, error: err } = await supabase.functions.invoke(FUNZIONE_LETTURA, {
        body: { file_base64: b64, media_type, tipo: "attestato", company_id: company?.id },
      });
      if (err) throw new Error(err.message || "Lettura non riuscita");
      if (data?.errore) throw new Error(data.errore);

      const grezzi = Array.isArray(data?.attestati) ? data.attestati : [data];
      const righe = grezzi
        .map((a) => {
          const persona = pulisciNome([a?.nome, a?.cognome].filter(Boolean).join(" "));
          const gia = employees
            .map((x) => `${x.first_name} ${x.last_name}`.trim())
            .find((n2) => stessoNome(n2, persona));
          const incarico = incaricoDalCorso(a?.corso);
          const anni = a?.validita_anni ? String(a.validita_anni) : String(anniProposti(incarico));
          return {
            scelto: true,
            nome: gia || persona,
            corso: a?.corso || "",
            aggiornamento: !!a?.aggiornamento,
            incarico,
            data: a?.data_rilascio || "",
            anni,
            scadenza: a?.data_scadenza || addYears(a?.data_rilascio, anni) || "",
            ente: a?.ente || "",
          };
        })
        .filter((r) => r.nome || r.corso);

      if (righe.length === 0) {
        setApptError("Dall'attestato non è stato letto niente di utilizzabile: compila a mano.");
      } else if (righe.length === 1 && !addingFor) {
        // Un solo attestato: riempie il modulo che è già aperto.
        const r = righe[0];
        if (r.nome) setPersonName(r.nome);
        setRole(incaricoDaLettura(r.incarico));
        setIssueDate(r.data);
        setValidityYears(r.anni);
        setExpiryDate(r.scadenza);
        setAvvisoLettura(`Letto dall'attestato: ${[r.nome, r.corso].filter(Boolean).join(" — ")}. Controlla incarico e validità prima di registrare.` + notaIncaricoForzato(r.incarico));
      } else if (righe.length === 1 && addingFor) {
        const r = righe[0];
        setRole(incaricoDaLettura(r.incarico));
        setIssueDate(r.data);
        setValidityYears(r.anni);
        setExpiryDate(r.scadenza);
        setAvvisoLettura(`Letto dall'attestato: ${r.corso || "corso"}. Il nominativo resta ${addingFor}.` + notaIncaricoForzato(r.incarico));
      } else {
        setLettiDaAttestato(righe.map((r) => ({ ...r, incarico: incaricoDaLettura(r.incarico) })));
        setAvvisoLettura(`Nel documento ci sono ${righe.length} attestati: controllali e registrali tutti insieme.`);
      }
    } catch (e2) {
      setApptError("Lettura non riuscita: " + e2.message + " — puoi comunque compilare a mano.");
    } finally {
      setLeggendoAttestato(false);
    }
  };

  const cambiaRigaLetta = (i, campo, valore) => {
    setLettiDaAttestato((righe) => righe.map((r, k) => {
      if (k !== i) return r;
      const agg = { ...r, [campo]: valore };
      if (campo === "incarico" && !r.scadenzaManuale) agg.anni = String(anniProposti(valore));
      if (campo === "scadenza") agg.scadenzaManuale = true;
      if (campo !== "scadenza" && (agg.data && agg.anni)) agg.scadenza = addYears(agg.data, agg.anni);
      return agg;
    }));
  };

  // Registrazione in blocco: una scheda per persona, con lo stesso file
  // allegato a ciascun corso. Chi non è nell'elenco del personale ci entra,
  // così la persona esiste anche per la sorveglianza sanitaria e per l'HACCP.
  const registraAttestatiLetti = async () => {
    const scelti = lettiDaAttestato.filter((r) => r.scelto && r.nome.trim());
    if (scelti.length === 0) return;
    setBatchBusy(true);
    setApptError("");
    try {
      const attachment_path = apptAttestatoFile ? await uploadAttachment(company.id, apptAttestatoFile) : null;
      for (const r of scelti) {
        const inElenco = employees.some((x) => stessoNome(`${x.first_name} ${x.last_name}`, r.nome));
        if (!inElenco) {
          const pezzi = pulisciNome(r.nome).split(" ");
          await addEmployee({
            first_name: pezzi[0],
            last_name: pezzi.slice(1).join(" ") || pezzi[0],
            security_role: "Dipendente",
          });
        }
        const created = await addAppointment({
          role: r.incarico,
          person_name: pulisciNome(r.nome),
          nomina_issue_date: null,
          issue_date: null,
          validity_years: null,
          expiry_date: null,
          nomina_attachment_path: null,
          attestato_attachment_path: null,
          note: r.ente ? `Ente formatore: ${r.ente}` : "",
        });
        if (created?.id) {
          await addTraining({
            appointment_id: created.id,
            course_kind: r.aggiornamento ? "Aggiornamento" : "Corso base",
            issue_date: r.data || null,
            validity_years: r.anni === "" ? null : Number(r.anni),
            expiry_date: r.scadenza || null,
            attachment_path,
            note: r.corso || null,
          });
        }
      }
      setLettiDaAttestato([]);
      setAvvisoLettura(`Registrati ${scelti.length} attestati.`);
      setApptAttestatoFile(null);
      const attestatoInput = document.getElementById("nomine-attestato-file-input");
      if (attestatoInput) attestatoInput.value = "";
      setAddingFor(null);
    } catch (err) {
      setApptError("Registrazione non riuscita: " + err.message);
    } finally {
      setBatchBusy(false);
    }
  };

  const submitAppointment = async (e) => {
    e.preventDefault();
    if (!personName.trim()) return;
    // La nomina non si compila più da qui: senza un dato del corso la scheda
    // nascerebbe vuota. Un incarico senza corso si assegna dall'Organigramma.
    if (!nominaIssueDate && !issueDate && !expiryDate && !apptAttestatoFile) {
      setApptError("Inserisci almeno la data del corso, la scadenza o l'attestato.");
      return;
    }
    setApptBusy(true);
    setApptError("");
    try {
      // Questa persona ha gia' questo incarico? Allora l'attestato che si sta
      // registrando e' un corso in piu' della stessa storia, non un incarico
      // nuovo: si accoda. Senza questo controllo ogni tentativo creava una
      // nomina doppia — su OMEI ne erano rimaste cinque identiche, una per
      // ogni volta che il modulo era stato ripresentato.
      const esistente = appointments.find(
        (a) => a.role === role && nomeNormalizzato(a.person_name) === nomeNormalizzato(personName)
      );
      if (esistente) {
        if (!issueDate && !expiryDate && !apptAttestatoFile) {
          setApptError(`${personName} ha gia' l'incarico «${role}». Per rinnovarlo allega l'attestato o scrivi la data del corso.`);
          return;
        }
        let path = null;
        if (apptAttestatoFile) path = await uploadAttachment(company.id, apptAttestatoFile);
        const giaFatti = trainingsFor(esistente.id).length;
        const salvato = await addTraining({
          appointment_id: esistente.id,
          course_kind: giaFatti > 0 ? "Aggiornamento" : "Corso base",
          issue_date: issueDate || null,
          validity_years: validityYears === "" ? null : Number(validityYears),
          expiry_date: expiryDate || null,
          attachment_path: path,
          note: apptNote || null,
        });
        if (!salvato) {
          setApptError("L'attestato non e' stato registrato. I dati sono rimasti qui: riprova.");
          return;
        }
        setPersonName(""); setNominaIssueDate(""); setIssueDate(""); setValidityYears(""); setExpiryDate("");
        setApptNominaFile(null); setApptAttestatoFile(null); setApptNote("");
        setAddingFor(null);
        return;
      }

      let nomina_attachment_path = null;
      let attestato_attachment_path = null;
      if (apptNominaFile) {
        nomina_attachment_path = await uploadAttachment(company.id, apptNominaFile);
      } else {
        // Nessun file allegato a mano: se esiste un modello per questo ruolo
        // (es. "RSPP Datore di Lavoro"), la nomina viene generata da sola in
        // Word con i dati dell'azienda. Non blocca il salvataggio se fallisce.
        nomina_attachment_path = await generateNominaAttachment({
          role,
          company,
          personName,
          nominaDate: nominaIssueDate || issueDate,
          rlsName: findRlsName(appointments),
          datoreName: findDatoreName(appointments, employees),
        });
      }
      if (apptAttestatoFile) attestato_attachment_path = await uploadAttachment(company.id, apptAttestatoFile);
      // La nomina custodisce solo se stessa. Il corso, se è stato compilato,
      // diventa subito il primo della lista degli attestati di questo incarico.
      const created = await addAppointment({
        role,
        person_name: personName,
        nomina_issue_date: nominaIssueDate || null,
        issue_date: null,
        validity_years: null,
        expiry_date: null,
        nomina_attachment_path,
        attestato_attachment_path: null,
        note: apptNote,
      });

      // Se il database rifiuta la riga, add() torna false. Prima si
      // proseguiva lo stesso: il modulo si svuotava e l'incarico non
      // compariva da nessuna parte — "lo carico e poi scompare". Adesso
      // il motivo si legge e il modulo resta compilato, cosi' si riprova
      // senza riscrivere tutto.
      if (!created) {
        setApptError(
          "L'incarico non e' stato registrato" +
          (erroreIncarichi.current ? ": " + erroreIncarichi.current : ".") +
          " I dati che hai scritto sono rimasti qui: riprova, e se l'errore torna mandalo al consulente."
        );
        return;
      }

      if (created?.id && (issueDate || expiryDate || attestato_attachment_path)) {
        await addTraining({
          appointment_id: created.id,
          course_kind: "Corso base",
          issue_date: issueDate || null,
          validity_years: validityYears === "" ? null : Number(validityYears),
          expiry_date: expiryDate || null,
          attachment_path: attestato_attachment_path,
          note: null,
        });
      }
      setPersonName(""); setNominaIssueDate(""); setIssueDate(""); setValidityYears(""); setExpiryDate(""); setApptNominaFile(null); setApptAttestatoFile(null); setApptNote("");
      const nominaInput = document.getElementById("nomine-nomina-file-input");
      if (nominaInput) nominaInput.value = "";
      const attestatoInput = document.getElementById("nomine-attestato-file-input");
      if (attestatoInput) attestatoInput.value = "";
      setAddingFor(null);
    } catch (err) {
      setApptError("Errore durante il caricamento: " + err.message);
    } finally {
      setApptBusy(false);
    }
  };

  // --- Corsi di formazione di un incarico ---
  const [trainingFor, setTrainingFor] = useState(null); // id dell'incarico aperto
  const [trKind, setTrKind] = useState(COURSE_KIND_OPTIONS[0]);
  const [trIssueDate, setTrIssueDate] = useState("");
  const [trValidityYears, setTrValidityYears] = useState("");
  const [trExpiryDate, setTrExpiryDate] = useState("");
  const [trFile, setTrFile] = useState(null);
  const [trNote, setTrNote] = useState("");
  const [trError, setTrError] = useState("");
  const [trBusy, setTrBusy] = useState(false);

  const openTrainingFor = (appointmentId) => {
    const incarico = appointments.find((x) => x.id === appointmentId);
    // Il secondo corso di un incarico e' quasi sempre l'aggiornamento, e gli
    // anni di validita' si propongono come nel modulo della nomina: senza, chi
    // scrive la sola data del corso salva un attestato senza scadenza, che non
    // rinnova niente. Restano tutti e due modificabili.
    const giaFatti = trainingsFor(appointmentId).length;
    setTrainingFor(appointmentId);
    setTrKind(giaFatti > 0 ? "Aggiornamento" : COURSE_KIND_OPTIONS[0]);
    setTrIssueDate("");
    setTrValidityYears(incarico ? String(anniProposti(incarico.role)) : "");
    setTrExpiryDate("");
    setTrFile(null); setTrNote(""); setTrError("");
  };

  const handleTrIssueChange = (value) => {
    setTrIssueDate(value);
    if (trValidityYears) setTrExpiryDate(addYears(value, trValidityYears));
  };
  const handleTrYearsChange = (value) => {
    setTrValidityYears(value);
    if (trIssueDate) setTrExpiryDate(addYears(trIssueDate, value));
  };

  const onTrFileChange = (e) => {
    const f = e.target.files?.[0] || null;
    setTrError("");
    if (f && f.size > MAX_FILE_BYTES) { setTrError("File troppo grande (limite 8 MB)."); setTrFile(null); e.target.value = ""; return; }
    setTrFile(f);
  };

  const submitTraining = async (appointmentId) => {
    if (!trIssueDate && !trExpiryDate && !trFile) {
      setTrError("Inserisci almeno la data del corso o la scadenza.");
      return;
    }
    setTrBusy(true);
    setTrError("");
    try {
      let attachment_path = null;
      if (trFile) attachment_path = await uploadAttachment(company.id, trFile);
      await addTraining({
        appointment_id: appointmentId,
        course_kind: trKind,
        issue_date: trIssueDate || null,
        validity_years: trValidityYears === "" ? null : Number(trValidityYears),
        expiry_date: trExpiryDate || null,
        attachment_path,
        note: trNote || null,
      });
      setTrainingFor(null);
    } catch (err) {
      setTrError("Errore durante il caricamento: " + err.message);
    } finally {
      setTrBusy(false);
    }
  };

  // --- Modifica di una nomina/attestato già registrato ---
  const [editingApptId, setEditingApptId] = useState(null);
  const [editNominaIssueDate, setEditNominaIssueDate] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editNominaFile, setEditNominaFile] = useState(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState("");

  const startEditAppointment = (item) => {
    setEditingApptId(item.id);
    setEditNominaIssueDate(item.nomina_issue_date || "");
    setEditNote(item.note || "");
    setEditNominaFile(null);
    setEditError("");
  };
  const cancelEditAppointment = () => setEditingApptId(null);

  const saveEditAppointment = async (item) => {
    setEditBusy(true);
    setEditError("");
    try {
      let nomina_attachment_path = item.nomina_attachment_path;
      if (editNominaFile) nomina_attachment_path = await uploadAttachment(company.id, editNominaFile);
      await updateAppointment(item.id, {
        nomina_issue_date: editNominaIssueDate || null,
        note: editNote,
        nomina_attachment_path,
      });
      setEditingApptId(null);
    } catch (err) {
      setEditError("Errore durante il salvataggio: " + err.message);
    } finally {
      setEditBusy(false);
    }
  };

  const expiringSoon = appointments.filter((a) => {
    const info = appointmentStatus(a.id);
    return info && (info.cls === "pill-warn" || info.cls === "pill-alert");
  }).length;

  // Le nomine si leggono per persona, non in ordine cronologico: chi ricopre
  // più ruoli deve comparire una volta sola, con sotto tutti i suoi documenti.
  //
  // L'ordine non è alfabetico ma per peso dell'incarico: prima chi ha una
  // responsabilità di sistema (RSPP), poi chi ricopre un incarico operativo,
  // e in fondo chi ha soltanto la formazione da lavoratore. In un'azienda da
  // venti dipendenti l'elenco alfabetico costringe a cercare le figure
  // chiave in mezzo a tutti gli altri. Dentro ciascuna fascia resta
  // l'ordine alfabetico.
  const ROLE_RANK = {
    "RSPP Datore di Lavoro": 0,
    "RSPP Esterno": 0,
    "RLS": 1,
    "Preposto": 2,
    "Addetto al Primo Soccorso": 3,
    "Addetto Antincendio": 4,
    "Consegna DPI": 5,
    "Formazione Generale e Specifica Lavoratori": 9,
  };

  const appointmentGroups = (() => {
    const map = new Map();
    appointments.filter((a) => a.role !== MEDICO_ROLE).forEach((a) => {
      const name = (a.person_name || "").trim() || "Senza nominativo";
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(a);
    });
    return [...map.entries()]
      .map(([name, items]) => ({
        name,
        items,
        // La persona vale per il suo incarico più importante: chi è preposto
        // e ha anche la formazione lavoratori sta tra i preposti, non in fondo.
        rank: Math.min(...items.map((a) => (a.role in ROLE_RANK ? ROLE_RANK[a.role] : 6))),
      }))
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "it"));
  })();

  // Gli incarichi di questa pagina: su "RSPP" si vede chi e' RSPP, non tutti.
  // La persona resta la riga — un preposto che e' anche addetto antincendio
  // compare in tutte e due le pagine, con l'incarico che quella pagina
  // riguarda e non con gli altri, che hanno la loro.
  const gruppiDellaPagina = (() => {
    if (!pagina?.ruoli) return appointmentGroups;
    return appointmentGroups
      .map((g) => ({ ...g, items: g.items.filter((a) => pagina.ruoli.includes(a.role)) }))
      .filter((g) => g.items.length > 0);
  })();

  // --- Allegati al DVR → Nomine (dal 05/10/2026) ---
  // Una riga per incarico, con il suo documento di nomina. La formazione
  // lavoratori non è una nomina e resta fuori; il medico competente invece
  // entra, perché la sua è una nomina vera e propria.
  const nomineDocumenti = appointments
    .filter((a) => a.role !== FORMAZIONE_ROLE)
    .map((a) => ({ ...a, rank: a.role === MEDICO_ROLE ? 0.5 : (a.role in ROLE_RANK ? ROLE_RANK[a.role] : 6) }))
    .sort((a, b) => a.rank - b.rank
      || (a.role || "").localeCompare(b.role || "", "it")
      || (a.person_name || "").localeCompare(b.person_name || "", "it"));
  const nomineSenzaDocumento = nomineDocumenti.filter((a) => !a.nomina_attachment_path).length;

  const elencoNomine = () => (
    <>
      <p className="sub" style={{ margin: "4px 0 12px" }}>
        Un documento per ogni incarico. Un incarico nuovo si assegna dall'<strong>Organigramma</strong>,
        oppure nasce da solo con <strong>Prepara un documento</strong>; i corsi e le scadenze stanno
        nella scheda <strong>Attestati</strong>.
      </p>
      {appointmentsLoading ? (
        <p className="sub">Caricamento…</p>
      ) : nomineDocumenti.length === 0 ? (
        <div className="empty"><p>Nessuna nomina registrata.</p></div>
      ) : (
        <ul className="dish-list">
          {nomineDocumenti.map((item) => {
            const isEditing = editingApptId === item.id;
            return (
              <li key={item.id} className={"dish-row" + (!isEditing && !item.nomina_attachment_path ? " row-warn" : "")}>
                <div className="dish-top">
                  <div>
                    <strong className="corso-ico-titolo"><CorsoIcona role={item.role} /> {item.role}</strong>
                    <span className="lot-tag">{(item.person_name || "").trim() || "Senza nominativo"}</span>
                  </div>
                  {!isEditing && (
                    <button className="icon-btn" onClick={() => startEditAppointment(item)} aria-label="Modifica"><Pencil size={14} /></button>
                  )}
                </div>
                {isEditing ? (
                  <div className="nc-edit-block">
                    <label className="field-label">Data nomina
                      <input type="date" value={editNominaIssueDate} onChange={(e) => setEditNominaIssueDate(e.target.value)} />
                    </label>
                    <label className="file-drop" htmlFor={`edit-nomina-${item.id}`} style={{ marginTop: 8 }}>
                      <Paperclip size={15} />
                      <span>{editNominaFile ? editNominaFile.name : (item.nomina_attachment_path ? "Sostituisci il documento di nomina" : "Allega la nomina (PDF o immagine)")}</span>
                      <input id={`edit-nomina-${item.id}`} type="file" accept=".pdf,image/*" onChange={(e) => setEditNominaFile(e.target.files?.[0] || null)} hidden />
                    </label>
                    <input type="text" placeholder="Nota (opzionale)" value={editNote} onChange={(e) => setEditNote(e.target.value)} className="full-input" style={{ marginTop: 8 }} />
                    {editError && <span className="file-error"><AlertTriangle size={13} /> {editError}</span>}
                    <div className="row-form" style={{ margin: "10px 0 0" }}>
                      <button type="button" className="btn-primary" onClick={() => saveEditAppointment(item)} disabled={editBusy}>
                        <Check size={14} /> Salva
                      </button>
                      <button type="button" className="icon-btn" onClick={cancelEditAppointment} aria-label="Annulla"><X size={14} /> Annulla</button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="traccia-meta">
                      {item.nomina_issue_date
                        ? <span className="doc-type-tag">Nomina del {fmtDate(item.nomina_issue_date)}</span>
                        : <span className="pill pill-warn">Data della nomina mancante</span>}
                      {!item.nomina_attachment_path && <span className="pill pill-warn">Documento non allegato</span>}
                    </div>
                    {item.note && <p className="pest-note">{item.note}</p>}
                    {item.nomina_attachment_path && <AttachmentLink path={item.nomina_attachment_path} />}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );

  // Quadro della formazione: la stessa grafica dell'organigramma da esporre,
  // ma a uso interno, con dentro le scadenze. Serve a riassumere in una sola
  // immagine chi è coperto, chi sta per scadere e chi non ha mai fatto il
  // corso — cosa che nell'elenco per persona si capisce solo scorrendo tutte
  // le schede una a una.
  //
  // I riquadri sono ridisegnati qui e non riusati da Organigramma di
  // proposito: quello è il documento che il cliente affigge in bacheca e non
  // deve riportare le scadenze, questo è lo strumento di lavoro del
  // consulente. Le due viste sono destinate a divergere.
  const quadroRighe = (roles) => {
    const wanted = new Set(Array.isArray(roles) ? roles : [roles]);
    return appointments
      .filter((a) => wanted.has(a.role))
      .map((a) => {
        const t = latestTraining(a.id);
        const scad = scadenzaEffettiva(t);
        const info = scad ? expiryInfo(scad) : null;
        return {
          key: a.id,
          name: (a.person_name || "").trim(),
          cls: !t ? "pill-alert" : info ? info.cls : "pill-warn",
          label: !t ? "mai svolto" : info ? fmtDate(scad) : "senza scadenza",
        };
      })
      .sort((x, y) => x.name.localeCompare(y.name, "it"));
  };

  // La formazione dei lavoratori e' l'unico riquadro che non puo' partire dalle
  // nomine: un lavoratore che il corso non l'ha mai fatto non ha alcuna riga in
  // work_safety_appointments, e cosi' spariva dal quadro proprio nel caso in cui
  // serviva vederlo. Qui si parte dall'anagrafica e vi si uniscono i nominativi
  // presenti solo nelle nomine (esterni, o persone tolte dall'elenco).
  const quadroRigheFormazione = () => {
    const perNome = new Map();
    // Un riconoscitore solo, usato su tutte e due le strade da cui un nome
    // puo' entrare qui: l'anagrafica e le nomine. Prima il filtro stava solo
    // sulla prima, e il datore rientrava dalla seconda.
    const eDatore = eDatoreDi(employees, appointments);
    employees
      .filter((e) => !eDatore(e))
      .forEach((e) => {
        const nome = `${e.first_name} ${e.last_name}`.trim();
        if (nome && !perNome.has(nome)) perNome.set(nome, { key: "emp-" + e.id, name: nome, appts: [] });
      });
    appointments
      .filter((a) => a.role === FORMAZIONE_ROLE)
      .forEach((a) => {
        const nome = (a.person_name || "").trim();
        if (!nome) return;
        // Il datore non entra mai fra i lavoratori, nemmeno se gli hanno
        // intestato per sbaglio una nomina di formazione lavoratori.
        if (eDatore(nome)) return;
        if (!perNome.has(nome)) perNome.set(nome, { key: "app-" + a.id, name: nome, appts: [] });
        perNome.get(nome).appts.push(a);
      });
    return [...perNome.values()]
      .map(({ key, name, appts }) => {
        // fra piu' nomine per la stessa persona vale l'attestato che scade piu' tardi
        const t = appts
          .map((a) => latestTraining(a.id))
          .filter(Boolean)
          .reduce((best, x) => (!best || new Date(scadenzaEffettiva(x)) > new Date(scadenzaEffettiva(best)) ? x : best), null);
        const scad = scadenzaEffettiva(t);
        const info = scad ? expiryInfo(scad) : null;
        return {
          key,
          name,
          cls: !t ? "pill-alert" : info ? info.cls : "pill-warn",
          label: !t ? "mai svolto" : info ? fmtDate(scad) : "senza scadenza",
        };
      })
      .sort((x, y) => x.name.localeCompare(y.name, "it"));
  };

  // Il datore di lavoro e il medico competente compaiono senza scadenza: il
  // primo perché la sua formazione è già nel riquadro RSPP, il secondo perché
  // non ha corsi da aggiornare.
  const quadroNomi = (roles, securityRoles) => {
    const wanted = new Set(Array.isArray(roles) ? roles : [roles]);
    const daNomine = appointments.filter((a) => wanted.has(a.role)).map((a) => (a.person_name || "").trim());
    const daAnagrafica = (securityRoles || []).length
      ? employees.filter((e) => securityRoles.includes(e.security_role)).map((e) => `${e.first_name} ${e.last_name}`.trim())
      : [];
    return [...new Set([...daNomine, ...daAnagrafica])].filter(Boolean).sort((a, b) => a.localeCompare(b, "it"));
  };

  const QuadroBox = ({ icon: Icon, title, note, righe, nomi, tone }) => (
    <div className={"org-box org-box-" + tone}>
      <p className="org-box-title"><Icon size={15} /> {title}</p>
      {note && <p className="org-box-note">{note}</p>}
      {nomi ? (
        nomi.length > 0
          ? <ul className="org-names quadro-names">{nomi.map((n) => <li key={n}><span className="quadro-nome">{n}</span></li>)}</ul>
          : <p className="org-empty">Da nominare</p>
      ) : righe.length > 0 ? (
        <ul className="org-names quadro-names">
          {righe.map((r) => (
            <li key={r.key} className="quadro-riga">
              <span className="quadro-nome">{r.name}</span>
              <span className={"pill " + r.cls}>{r.label}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="org-empty">Da nominare</p>
      )}
    </div>
  );

  // Un solo modulo di inserimento, riusato in due punti: in cima quando si
  // registra un incarico per un nominativo nuovo, e dentro la scheda della
  // persona quando se ne aggiunge uno a chi è già in elenco. In quel secondo
  // caso il nominativo è già deciso e non va più scelto.
  const appointmentForm = (lockedName) => (
    <form onSubmit={submitAppointment} className="traccia-form">
      {lockedName ? (
        <p className="sub" style={{ margin: 0 }}>
          Nuovo incarico per <strong>{lockedName}</strong>
        </p>
      ) : (
        <div className="row-form" style={{ marginTop: 0 }}>
          {employees.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                const emp = employees.find((x) => x.id === e.target.value);
                if (emp) setPersonName(`${emp.first_name} ${emp.last_name}`);
              }}
            >
              <option value="">Scegli dall'elenco dipendenti…</option>
              {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.first_name} {emp.last_name}</option>)}
            </select>
          )}
          <input type="text" placeholder="Nominativo" required value={personName} onChange={(e) => setPersonName(e.target.value)} className="note-input" />
        </div>
      )}

      <label className="field-label">Incarico
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          {/* L'incarico letto dall'attestato entra sempre fra le voci, anche
              quando non appartiene a questa pagina. Senza, la tendina
              mostrava la prima voce e il valore salvato era un altro:
              si vedeva "RSPP Datore di Lavoro" e si registrava "Altro". */}
          {(() => {
            const base = pagina?.ruoli || ROLE_OPTIONS.filter((r) => r !== MEDICO_ROLE);
            const opzioni = base.includes(role) ? base : [...base, role];
            return opzioni.map((r) => <option key={r} value={r}>{r}</option>);
          })()}
        </select>
      </label>

      <fieldset className="config-group">
        <legend>Corso di formazione</legend>
        <div className="row-form" style={{ margin: "0 0 8px" }}>
          <label className="field-label">Data corso
            <input type="date" value={issueDate} onChange={(e) => handleIssueChange(e.target.value)} />
          </label>
          <label className="field-label">Anni di validità (opzionale)
            <input type="number" min="0" step="1" placeholder="es. 5" value={validityYears} onChange={(e) => handleYearsChange(e.target.value)} className="num" />
          </label>
          <label className="field-label">Data scadenza corso
            <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
          </label>
        </div>
        <label className="file-drop" htmlFor="nomine-attestato-file-input">
          <Paperclip size={15} />
          <span>{leggendoAttestato ? "Lettura dell'attestato in corso…" : apptAttestatoFile ? apptAttestatoFile.name : "Allega attestato/i di formazione (PDF o foto) — lo leggo io"}</span>
          <input id="nomine-attestato-file-input" type="file" accept=".pdf,image/*" onChange={onApptAttestatoFileChange} hidden disabled={leggendoAttestato} />
        </label>
        {avvisoLettura && <span className="file-ok"><Wand2 size={13} /> {avvisoLettura}</span>}

        {lettiDaAttestato.length > 0 && (
          <div className="letti-box">
            <p className="sub" style={{ margin: "0 0 8px" }}>
              Un incarico per ciascuno, con l'attestato allegato a tutti. Chi non è nell'elenco del
              personale ci viene aggiunto. Gli anni di validità sono una proposta: controllali.
            </p>
            <ul className="log-list">
              {lettiDaAttestato.map((r, i) => (
                <li key={i} className="letto-riga">
                  <input type="checkbox" checked={r.scelto} onChange={(e) => cambiaRigaLetta(i, "scelto", e.target.checked)} />
                  <input type="text" value={r.nome} onChange={(e) => cambiaRigaLetta(i, "nome", e.target.value)} className="note-input" placeholder="Nome e cognome" />
                  <select value={r.incarico} onChange={(e) => cambiaRigaLetta(i, "incarico", e.target.value)}>
                    {ROLE_OPTIONS.filter((x) => x !== MEDICO_ROLE).map((x) => <option key={x} value={x}>{x}</option>)}
                  </select>
                  <input type="date" value={r.data} onChange={(e) => cambiaRigaLetta(i, "data", e.target.value)} />
                  <input type="number" min="0" step="1" value={r.anni} onChange={(e) => cambiaRigaLetta(i, "anni", e.target.value)} className="num" title="Anni di validità" />
                  <input type="date" value={r.scadenza} onChange={(e) => cambiaRigaLetta(i, "scadenza", e.target.value)} title="Scadenza" />
                  {r.corso && <span className="lot-tag">{r.corso}{r.aggiornamento ? " — aggiornamento" : ""}</span>}
                </li>
              ))}
            </ul>
            <div className="row-form" style={{ margin: "8px 0 0" }}>
              <button type="button" className="btn-primary" disabled={batchBusy} onClick={registraAttestatiLetti}>
                <Plus size={16} /> {batchBusy ? "Registrazione…" : `Registra ${lettiDaAttestato.filter((r) => r.scelto).length} attestati`}
              </button>
              <button type="button" className="link-btn" onClick={() => { setLettiDaAttestato([]); setAvvisoLettura(""); }}>Scarta la lettura</button>
            </div>
          </div>
        )}
      </fieldset>

      <p className="sub" style={{ marginTop: -6 }}>Compila almeno la data del corso, la scadenza o l'attestato. Data e documento della nomina si registrano in Allegati al DVR → Nomine.</p>
      <input type="text" placeholder="Nota (opzionale)" value={apptNote} onChange={(e) => setApptNote(e.target.value)} className="full-input" />
      {apptError && <span className="file-error"><AlertTriangle size={13} /> {apptError}</span>}
      <div className="row-form" style={{ margin: "4px 0 0" }}>
        <button type="submit" className="btn-primary" disabled={apptBusy}>
          <Plus size={16} /> {apptBusy ? "Salvataggio…" : "Registra incarico"}
        </button>
        <button type="button" className="link-btn" onClick={() => setAddingFor(null)}>Annulla</button>
      </div>
    </form>
  );

  // --- Form Attrezzature e Verifiche ---
  const [equipType, setEquipType] = useState(EQUIPMENT_TYPE_OPTIONS[0]);
  const [equipLabel, setEquipLabel] = useState("");
  const [equipTechnician, setEquipTechnician] = useState("");
  const [equipIssueDate, setEquipIssueDate] = useState("");
  const [equipValidityYears, setEquipValidityYears] = useState("");
  const [equipExpiryDate, setEquipExpiryDate] = useState("");
  const [equipFile, setEquipFile] = useState(null);
  const [equipNote, setEquipNote] = useState("");
  const [equipError, setEquipError] = useState("");
  const [equipBusy, setEquipBusy] = useState(false);

  const handleEquipIssueChange = (value) => {
    setEquipIssueDate(value);
    if (equipValidityYears) setEquipExpiryDate(addYears(value, equipValidityYears));
  };
  const handleEquipYearsChange = (value) => {
    setEquipValidityYears(value);
    if (equipIssueDate) setEquipExpiryDate(addYears(equipIssueDate, value));
  };

  const onEquipFileChange = (e) => {
    const f = e.target.files?.[0] || null;
    setEquipError("");
    if (f && f.size > MAX_FILE_BYTES) { setEquipError("File troppo grande (limite 8 MB)."); setEquipFile(null); e.target.value = ""; return; }
    setEquipFile(f);
  };

  const submitEquipment = async (e) => {
    e.preventDefault();
    if (!equipIssueDate) return;
    setEquipBusy(true);
    setEquipError("");
    try {
      let attachment_path = null;
      if (equipFile) attachment_path = await uploadAttachment(company.id, equipFile);
      await addEquipmentCheck({
        equipment_type: equipType,
        label: equipLabel,
        technician: equipTechnician,
        issue_date: equipIssueDate,
        validity_years: equipValidityYears === "" ? null : Number(equipValidityYears),
        expiry_date: equipExpiryDate || null,
        attachment_path,
        note: equipNote,
      });
      setEquipLabel(""); setEquipTechnician(""); setEquipIssueDate(""); setEquipValidityYears(""); setEquipExpiryDate(""); setEquipFile(null); setEquipNote("");
      const input = document.getElementById("attrezzature-file-input");
      if (input) input.value = "";
    } catch (err) {
      setEquipError("Errore durante il caricamento: " + err.message);
    } finally {
      setEquipBusy(false);
    }
  };

  const equipmentExpiringSoon = equipmentChecks.filter((a) => {
    const info = expiryInfo(a.expiry_date);
    return info && (info.cls === "pill-warn" || info.cls === "pill-alert");
  }).length;

  // --- Form Visite Mediche ---
  const [medEmployeeName, setMedEmployeeName] = useState("");
  const [medJobRole, setMedJobRole] = useState("");
  const [medVisitDate, setMedVisitDate] = useState("");
  const [medValidityYears, setMedValidityYears] = useState("");
  const [medExpiryDate, setMedExpiryDate] = useState("");
  const [medFile, setMedFile] = useState(null);
  const [medNote, setMedNote] = useState("");
  const [medGiudizio, setMedGiudizio] = useState("");
  const [medError, setMedError] = useState("");
  const [mcOpen, setMcOpen] = useState(false);
  const [mcName, setMcName] = useState("");
  const [mcDate, setMcDate] = useState("");
  const [mcFile, setMcFile] = useState(null);
  const [mcError, setMcError] = useState("");
  const [mcBusy, setMcBusy] = useState(false);
  const [medBusy, setMedBusy] = useState(false);

  // La visita si registra dalla riga del lavoratore, non da un form in fondo
  // alla pagina: si apre un riquadro sotto il nome, come per gli attestati.
  // `visitFor` tiene l'id del dipendente aperto; `otherVisitOpen` è la via di
  // servizio per chi non compare in elenco (il datore di lavoro, o una persona
  // non ancora in organigramma).
  const [corsoAperto, setCorsoAperto] = useState(false);
  const [documentiAperti, setDocumentiAperti] = useState(false);
  const [visitFor, setVisitFor] = useState(null);
  const [otherVisitOpen, setOtherVisitOpen] = useState(false);

  const resetCampiVisita = () => {
    setMedVisitDate(""); setMedValidityYears(""); setMedExpiryDate("");
    setMedFile(null); setMedNote(""); setMedGiudizio(""); setMedError("");
    document.querySelectorAll('input[id^="med-file-"]').forEach((i) => { i.value = ""; });
  };

  const openVisitFor = (emp) => {
    setOtherVisitOpen(false);
    setVisitFor(emp.id);
    setMedEmployeeName(`${emp.first_name} ${emp.last_name}`.trim());
    setMedJobRole(emp.job_role || "");
    resetCampiVisita();
  };

  const openOtherVisit = () => {
    setVisitFor(null);
    setOtherVisitOpen(true);
    setMedEmployeeName(""); setMedJobRole("");
    resetCampiVisita();
  };

  const closeVisitForm = () => {
    setVisitFor(null); setOtherVisitOpen(false); setMedError("");
  };

  const handleMedVisitChange = (value) => {
    setMedVisitDate(value);
    if (medValidityYears) setMedExpiryDate(addYears(value, medValidityYears));
  };
  const handleMedYearsChange = (value) => {
    setMedValidityYears(value);
    if (medVisitDate) setMedExpiryDate(addYears(medVisitDate, value));
  };

  const medicoCompetente = appointments.find((a) => a.role === MEDICO_ROLE) || null;

  const onMcFileChange = (e) => {
    const f = e.target.files?.[0] || null;
    setMcError("");
    if (f && f.size > MAX_FILE_BYTES) { setMcError("File troppo grande (limite 8 MB)."); setMcFile(null); e.target.value = ""; return; }
    setMcFile(f);
  };

  const submitMedicoCompetente = async () => {
    if (!mcName.trim()) { setMcError("Indica il nome del medico competente."); return; }
    setMcBusy(true);
    setMcError("");
    try {
      let nomina_attachment_path = null;
      if (mcFile) nomina_attachment_path = await uploadAttachment(company.id, mcFile);
      // Nessuna data corso e nessuna scadenza: per il medico competente non
      // esiste un attestato che scade, e inventarne una farebbe comparire
      // avvisi inesistenti in Panoramica e nell'email delle scadenze.
      await addAppointment({
        role: MEDICO_ROLE,
        person_name: mcName,
        nomina_issue_date: mcDate || null,
        nomina_attachment_path,
      });
      setMcName(""); setMcDate(""); setMcFile(null); setMcOpen(false);
    } catch (err) {
      setMcError(err.message || "Errore nel salvataggio.");
    } finally {
      setMcBusy(false);
    }
  };

  const onMedFileChange = (e) => {
    const f = e.target.files?.[0] || null;
    setMedError("");
    if (f && f.size > MAX_FILE_BYTES) { setMedError("File troppo grande (limite 8 MB)."); setMedFile(null); e.target.value = ""; return; }
    setMedFile(f);
  };

  const submitMedicalVisit = async (e) => {
    if (e) e.preventDefault();
    if (!medEmployeeName.trim() || !medVisitDate) return;
    setMedBusy(true);
    setMedError("");
    try {
      const typedName = medEmployeeName.trim();
      // Qui si guarda l'elenco INTERO, cessati compresi: se la persona c'e'
      // gia' ma e' stata cessata, va rimessa in forza dalla sua scheda, non
      // creata una seconda volta. Due righe con lo stesso nome spezzerebbero
      // tutti i collegamenti, che in quest'app si reggono sul nome.
      const alreadyInOrganigramma = employeesTutti.some(
        (emp) => `${emp.first_name} ${emp.last_name}`.trim() === typedName
      );
      if (!alreadyInOrganigramma) {
        const [firstName, ...rest] = typedName.split(" ");
        const lastName = rest.join(" ") || "";
        await addEmployee({
          first_name: firstName,
          last_name: lastName,
          job_role: medJobRole || null,
          department: null,
          security_role: "Dipendente",
        });

        // Avviso email al consulente: non blocca il salvataggio se fallisce, è solo un promemoria.
        try {
          const { data, error: fnError } = await supabase.functions.invoke("rapid-endpoint", {
            body: { company_id: company.id, first_name: firstName, last_name: lastName, job_role: medJobRole || null },
          });
          if (fnError) console.error("Notifica nuovo dipendente - errore dalla function:", fnError);
          else console.log("Notifica nuovo dipendente - risposta:", data);
        } catch (err) {
          console.error("Notifica nuovo dipendente non inviata:", err);
        }
      }

      let attachment_path = null;
      if (medFile) attachment_path = await uploadAttachment(company.id, medFile);
      await addMedicalVisit({
        employee_name: medEmployeeName,
        job_role: medJobRole,
        visit_date: medVisitDate,
        validity_years: medValidityYears === "" ? null : Number(medValidityYears),
        expiry_date: medExpiryDate || null,
        attachment_path,
        giudizio: medGiudizio || null,
        note: medNote,
      });
      setMedEmployeeName(""); setMedJobRole("");
      resetCampiVisita();
      setVisitFor(null); setOtherVisitOpen(false);
    } catch (err) {
      setMedError("Errore durante il caricamento: " + err.message);
    } finally {
      setMedBusy(false);
    }
  };

  // I campi sono gli stessi nel riquadro accanto al lavoratore e in quello per
  // chi non è in elenco: si scrivono una volta sola. È una funzione che
  // restituisce JSX, non un componente: chiamandola direttamente i campi non
  // vengono rimontati a ogni battuta e non si perde il fuoco.
  const campiVisita = (idSuffix, chiediNome) => (
    <>
      {chiediNome && (
        <div className="row-form" style={{ margin: "0 0 8px" }}>
          <input type="text" placeholder="Nome e Cognome" value={medEmployeeName} onChange={(e) => setMedEmployeeName(e.target.value)} className="note-input" />
          <input type="text" placeholder="Mansione" value={medJobRole} onChange={(e) => setMedJobRole(e.target.value)} className="note-input" />
        </div>
      )}
      <div className="row-form" style={{ margin: "0 0 8px" }}>
        <label className="field-label">Data della visita
          <input type="date" value={medVisitDate} onChange={(e) => handleMedVisitChange(e.target.value)} />
        </label>
        <label className="field-label">Anni di validità
          <input type="number" min="0" step="1" placeholder="es. 2" value={medValidityYears} onChange={(e) => handleMedYearsChange(e.target.value)} className="num" />
        </label>
        <label className="field-label">Prossima visita
          <input type="date" value={medExpiryDate} onChange={(e) => setMedExpiryDate(e.target.value)} />
        </label>
      </div>
      {/* Il giudizio in un campo a scelta chiusa, non nella nota.
          Finche' era testo libero ci si affidava alla disciplina di chi
          compila; con quattro voci il dato e' quello che il datore puo'
          conoscere, e nulla di piu'. La quinta voce non esiste apposta: il
          PERCHE' di un'inidoneita' resta al medico competente. */}
      <label className="field-label" style={{ margin: "0 0 8px" }}>Giudizio di idoneità
        <select value={medGiudizio} onChange={(e) => setMedGiudizio(e.target.value)}>
          <option value="">— non indicato —</option>
          {GIUDIZI.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
      </label>
      <label className="file-drop" htmlFor={`med-file-${idSuffix}`}>
        <Paperclip size={15} /><span>{medFile ? medFile.name : "Allega giudizio di idoneità (PDF o immagine)"}</span>
        <input id={`med-file-${idSuffix}`} type="file" accept=".pdf,image/*" onChange={onMedFileChange} hidden />
      </label>
      {/* Il giudizio di idoneita' e' l'unico dato sanitario che il datore di
          lavoro puo' conoscere (artt. 25 e 41 D.Lgs. 81/08). Diagnosi,
          patologie e dettaglio delle prescrizioni restano al medico
          competente: qui l'avviso sta sotto l'allegato e sopra la nota,
          perche' sono i due punti da cui entrerebbero. */}
      <p className="sub" style={{ margin: "8px 0 0", fontSize: 12.5 }}>
        Solo il <strong>giudizio di idoneità</strong>: idoneo, idoneo con prescrizioni, inidoneo.
        Niente diagnosi, patologie o referti — restano al medico competente.
      </p>
      <input type="text" placeholder="Nota (es. mansione o sede della visita)" value={medNote} onChange={(e) => setMedNote(e.target.value)} className="full-input" style={{ marginTop: 8 }} />
      {medError && <span className="file-error"><AlertTriangle size={13} /> {medError}</span>}
      <div className="row-form" style={{ margin: "10px 0 0" }}>
        <button type="button" className="btn-primary" onClick={() => submitMedicalVisit()} disabled={medBusy || !medEmployeeName.trim() || !medVisitDate}>
          <Plus size={14} /> {medBusy ? "Salvataggio…" : "Registra visita"}
        </button>
        <button type="button" className="link-btn" onClick={closeVisitForm}>Annulla</button>
      </div>
    </>
  );

  const medicalExpiringSoon = medicalVisits.filter((a) => {
    const info = expiryInfo(a.expiry_date);
    return info && (info.cls === "pill-warn" || info.cls === "pill-alert");
  }).length;

  // Tutti i lavoratori sono soggetti a sorveglianza sanitaria tranne il datore
  // di lavoro.
  //
  // Qui il filtro guardava il solo ruolo "RSPP Datore di Lavoro", e quindi
  // lasciava dentro il datore che in anagrafica ha "Datore di Lavoro" — o che
  // come datore risulta soltanto dalle nomine. Si usa lo stesso riconoscitore
  // del quadro della formazione: il datore di lavoro non è un lavoratore, e
  // deve essere lo stesso in ogni schermata, altrimenti una lo chiede e
  // l'altra no.
  const eDatoreSorveglianza = eDatoreDi(employees, appointments);
  const medicalComplianceList = employees
    .filter((emp) => !eDatoreSorveglianza(emp))
    .map((emp) => {
      const fullName = `${emp.first_name} ${emp.last_name}`;
      const visits = medicalVisits
        .filter((v) => v.employee_name === fullName)
        .sort((a, b) => new Date(b.visit_date || 0) - new Date(a.visit_date || 0));
      const latest = visits.reduce((best, v) => {
        if (!v.visit_date) return best;
        if (!best || new Date(v.visit_date) > new Date(best.visit_date)) return v;
        return best;
      }, null);
      const info = latest ? expiryInfo(latest.expiry_date) : null;
      let status;
      if (!latest) {
        status = { label: "Nessuna visita registrata", cls: "pill-alert" };
      } else if (info) {
        status = { label: info.label, cls: info.cls };
      } else {
        status = { label: "Registrata (senza scadenza)", cls: "pill-ok" };
      }
      return { emp, fullName, status, visits };
    });

  // "Altre visite" sono solo quelle il cui nominativo non compare nell'elenco
  // qui sopra: persone esterne, cessate, oppure il datore di lavoro, che
  // dall'elenco per dipendente e' escluso. Cosi' nessuna visita compare due volte.
  const nomiInElenco = new Set(medicalComplianceList.map((r) => r.fullName));
  const altreVisite = medicalVisits.filter((v) => !nomiInElenco.has(v.employee_name));

  // Il quadro della formazione, scritto una volta sola.
  //
  // Si vede in due posti — qui negli Attestati, dove lo si costruisce, e nel
  // Fascicolo, dove serve per leggere le scadenze dei corsi a colpo d'occhio.
  // Sono la stessa cosa, non due copie: il giorno che si aggiunge un riquadro
  // o si cambia una regola, cambia in tutti e due i posti insieme.
  const quadroFormazione = (
    <div className="org-chart">
      <div className="org-chart-head">
        <h3>{company?.name || "Azienda"}</h3>
        <p className="org-intro">
          Quadro della formazione — scadenza dell'attestato più recente per ciascun incarico.
          Documento a uso interno, non destinato all'affissione.
        </p>
      </div>

      <div className="org-top">
        <p className="org-box-title"><HardHat size={15} /> DATORE DI LAVORO / LEGALE RAPPRESENTANTE</p>
        {quadroNomi(["RSPP Datore di Lavoro"], ["Datore di Lavoro", "RSPP Datore di Lavoro"]).length > 0 ? (
          <ul className="org-names quadro-names">
            {quadroNomi(["RSPP Datore di Lavoro"], ["Datore di Lavoro", "RSPP Datore di Lavoro"]).map((n) => (
              <li key={n}><span className="quadro-nome">{n}</span></li>
            ))}
          </ul>
        ) : <p className="org-empty">Da nominare</p>}
      </div>

      <div className="org-row org-row-2">
        <QuadroBox icon={Award} tone="rspp" title="RESPONSABILE DEL SERVIZIO DI PREVENZIONE E PROTEZIONE (RSPP)"
          righe={quadroRighe(["RSPP Datore di Lavoro", "RSPP Esterno"])} />
        <QuadroBox icon={Stethoscope} tone="medico" title="MEDICO COMPETENTE"
          nomi={quadroNomi([MEDICO_ROLE])} />
      </div>

      <div className="org-row org-row-3">
        <QuadroBox icon={Award} tone="soccorso" title="ADDETTI AL PRIMO SOCCORSO"
          righe={quadroRighe(["Addetto al Primo Soccorso"])} />
        <QuadroBox icon={Award} tone="rls" title="RAPPRESENTANTE DEI LAVORATORI PER LA SICUREZZA (RLS)"
          righe={quadroRighe(["RLS"])} />
        <QuadroBox icon={Award} tone="antincendio" title="ADDETTI ALLA PREVENZIONE INCENDI"
          righe={quadroRighe(["Addetto Antincendio"])} />
      </div>

      <div className="org-row org-row-2">
        <QuadroBox icon={HardHat} tone="neutro" title="PREPOSTI" note="art. 37 D.Lgs. 81/08"
          righe={quadroRighe(["Preposto"])} />
        <QuadroBox icon={Award} tone="neutro" title="FORMAZIONE DEI LAVORATORI"
          note="art. 37 D.Lgs. 81/08 — tutti i lavoratori in anagrafica"
          righe={quadroRigheFormazione()} />
      </div>

      <div className="quadro-legenda">
        <span className="pill pill-ok">valido</span>
        <span className="pill pill-warn">in scadenza entro 60 giorni</span>
        <span className="pill pill-alert">scaduto, oppure lavoratore senza attestato</span>
      </div>

      <div className="quadro-azione">
        <button type="button" className="btn-primary" onClick={() => setSubTab("corsi")}>
          <GraduationCap size={15} /> Vai ai corsi
        </button>
        <span className="sub">
          Chi è in rosso qui sopra è chi va formato: nella scheda <strong>Corsi</strong> lo
          trovi già spuntato.
        </span>
      </div>
    </div>
  );

  // conScadenza: la pillola della scadenza si ripete solo dove serve. Sulla riga
  // del lavoratore c'e' gia' quella della visita piu' recente, quindi la si mostra
  // nel dettaglio solo se le visite sono piu' d'una.
  const dettaglioVisita = (item, conScadenza) => {
    const info = expiryInfo(item.expiry_date);
    return (
      <div key={item.id} className="med-visit-detail">
        <div className="traccia-meta">
          <span className="doc-type-tag">Visita del {fmtDate(item.visit_date)}</span>
          {conScadenza && info && <span className={"pill " + info.cls}>{info.label}</span>}
          {etichettaGiudizio(item.giudizio) && (
            <span className={"pill " + etichettaGiudizio(item.giudizio).cls}>
              {etichettaGiudizio(item.giudizio).label}
            </span>
          )}
          <button className="icon-btn" onClick={() => removeMedicalVisit(item.id)} aria-label="Elimina visita"><Trash2 size={14} /></button>
        </div>
        {item.note && <p className="pest-note">{item.note}</p>}
        <AttachmentLink path={item.attachment_path} />
      </div>
    );
  };

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Sicurezza sul lavoro</h2>
          <p className="sub">Documento di Valutazione dei Rischi, allegati, nomine e attestati (D.Lgs. 81/08).</p>
        </div>
        {(expiringSoon + equipmentExpiringSoon + medicalExpiringSoon) > 0 && (
          <div className="pill pill-alert"><HardHat size={14} /> {expiringSoon + equipmentExpiringSoon + medicalExpiringSoon} in scadenza o scaduti</div>
        )}
      </div>

      {/* La riga delle sotto-schede non c'e' piu'. Ogni voce ha la sua
          pagina nella tendina a sinistra: sul telefono quella riga usciva
          tagliata e si doveva trascinare di lato per trovare quello che
          serviva, e chi non conosce la materia non sapeva nemmeno che cosa
          cercare. La tendina si legge dall'alto in basso nell'ordine in cui
          il fascicolo si compone. */}

      {/* Le nomine, gli attestati e le visite di chi non e' piu' in forza
          restano consultabili nelle loro schede, ma nel fascicolo non entrano:
          li' si guarda cosa l'azienda deve avere oggi. Il filtro e' lo stesso
          usato in Panoramica e nell'email mensile. */}
      {subTab === "fascicolo" && (() => {
        const usciti = nomiCessati(employeesTutti);
        return (
          <FascicoloSicurezza
            employees={employees}
            appointments={appointments.filter((a) => nonCessato(a.person_name, usciti))}
            trainings={trainings}
            medicalVisits={medicalVisits.filter((v) => nonCessato(v.employee_name, usciti))}
            equipmentChecks={equipmentChecks}
            dvrDocs={dvrDocs}
            quadro={quadroFormazione}
            vaiA={setSubTab}
          />
        );
      })()}

      {/* Il titolo di quello che si sta guardando. Senza la riga delle
          schede, e' questo a dire dove si e' — e la riga sotto dice, in una
          frase, che obbligo si sta assolvendo: e' la domanda che fa chi non
          e' del mestiere, e la risposta non deve stare in un manuale. */}
      {pagina && (
        <div className="tr-head" style={{ marginTop: 4, marginBottom: 10, display: "block" }}>
          <span className="appt-section-label"><pagina.icon size={15} /> {pagina.label}</span>
          {pagina.nota && <p className="sub" style={{ margin: "4px 0 0" }}>{pagina.nota}</p>}
        </div>
      )}

      {pagina?.id === "informazione" && (
        <div style={{ marginBottom: 18 }}>
          <div className="tr-head" style={{ display: "block", marginBottom: 8 }}>
            <span className="appt-section-label"><Users size={15} /> Un verbale per ogni lavoratore</span>
            <p className="sub" style={{ margin: "4px 0 0" }}>
              L'informazione e' individuale: si da' a ogni lavoratore e si dimostra per ogni lavoratore.
              Qui c'e' il personale in forza; il verbale collettivo firmato da tutti resta valido e si
              carica nel riquadro sotto.
            </p>
          </div>
          {lavoratoriInformazione.length === 0 ? (
            <div className="empty"><p>Nessun lavoratore in anagrafica: inseriscili in Dipendenti.</p></div>
          ) : (
            <ul className="dish-list">
              {lavoratoriInformazione.map((r) => (
                <li key={r.nome} className="dish-row">
                  <div className="dish-top">
                    <strong>{r.nome}</strong>
                    <span className={"pill " + (r.doc ? "pill-ok" : "pill-alert")}>
                      {r.doc ? fmtDate(r.doc.doc_date) : "da consegnare"}
                    </span>
                  </div>
                  {r.doc && <AttachmentLink path={r.doc.attachment_path} />}
                  {infoPer === r.nome ? (
                    <div className="nc-edit-block">
                      <div className="row-form" style={{ margin: "0 0 8px" }}>
                        <label className="field-label">Data della consegna
                          <input type="date" value={infoDate} onChange={(e) => setInfoDate(e.target.value)} />
                        </label>
                      </div>
                      <label className="file-drop" htmlFor={`info-file-${r.nome}`}>
                        <Paperclip size={15} /><span>{infoFile ? infoFile.name : "Allega il verbale firmato (PDF o immagine)"}</span>
                        <input
                          id={`info-file-${r.nome}`} type="file" accept=".pdf,image/*" hidden
                          onChange={(e) => {
                            const f = e.target.files?.[0] || null;
                            setInfoError("");
                            if (f && f.size > MAX_FILE_BYTES) {
                              setInfoError("File troppo grande (limite 8 MB).");
                              setInfoFile(null);
                              e.target.value = "";
                              return;
                            }
                            setInfoFile(f);
                          }}
                        />
                      </label>
                      {infoError && <span className="file-error"><AlertTriangle size={13} /> {infoError}</span>}
                      <div className="row-form" style={{ margin: "10px 0 0" }}>
                        <button type="button" className="btn-primary" disabled={infoBusy} onClick={() => salvaInformazione(r.nome)}>
                          <Plus size={14} /> {infoBusy ? "Salvataggio\u2026" : "Salva il verbale"}
                        </button>
                        <button type="button" className="link-btn" onClick={() => setInfoPer(null)}>Annulla</button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="link-btn" onClick={() => apriInformazionePer(r.nome)}>
                      <Plus size={14} /> {r.doc ? "Carica una nuova consegna" : "Carica il verbale di " + r.nome}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {subTab === "organigramma" && <Organigramma onVaiAiDipendenti={onVaiAiDipendenti} />}

      {(subTab === "dvr" || subTab === "allegati" || subTab === "nominedoc" || (pagina && pagina.chiave)) && (
        <>
          {/* Dal 23/10/2026 "Allegati al DVR" ha una sola sottosezione, Nomine:
              prima erano due linguette e il fascicolo da esibire stava diviso
              fra le due. Le nomine sono le stesse righe degli incarichi
              (work_safety_appointments): qui se ne vede e se ne cura solo il
              documento, la formazione resta nella scheda Attestati. Sotto le
              nomine stanno gli altri verbali — informazione dei lavoratori,
              consegna dei DPI, riunione periodica, sopralluogo annuale del
              medico competente — che in ispezione si chiedono insieme. L'id
              "nominedoc" resta valido perché lo usa la ricerca documenti. */}
          {/* I documenti accessori si preparano qui, dove poi finiscono: nomine,
              designazioni e verbali generati dall'app si registrano da soli fra
              gli allegati al DVR e fra le nomine. Tenerli in una scheda a parte
              costringeva a cercarli altrove rispetto a dove atterrano. */}
          {/* Preparare nomine, designazioni e verbali è lavoro del consulente:
              li redige lui, li firma e se ne assume la responsabilità tecnica.
              Al cliente la scheda resta, perché i documenti già fatti li deve
              poter consultare ed esibire, ma non il pulsante per crearne. */}
          {(subTab === "allegati" || subTab === "nominedoc") && isConsultant && (
            <>
              <div className="quadro-azione" style={{ marginTop: 4 }}>
                <button type="button" className="btn-primary" onClick={() => setDocumentiAperti(!documentiAperti)}>
                  <FileSignature size={15} /> {documentiAperti ? "Chiudi" : "Prepara un documento"}
                </button>
                <span className="sub">
                  Nomine, designazioni e verbali compilati con i dati di questa azienda.
                </span>
              </div>
              {documentiAperti && (
                <DocumentiSicurezza
                  employees={employees}
                  appointments={appointments}
                  onCreaNomina={addAppointment}
                  onAggiornaNomina={updateAppointment}
                  onCreaAllegato={addDvrDoc}
                />
              )}
            </>
          )}

          {(subTab === "allegati" || subTab === "nominedoc") && (
            <>
              <div className="tr-head" style={{ marginTop: 14 }}>
                <span className="appt-section-label"><FileSignature size={15} /> Nomine</span>
                {nomineSenzaDocumento > 0 && (
                  <span className="pill pill-warn">{nomineSenzaDocumento} senza documento</span>
                )}
              </div>
              {elencoNomine()}
              <div className="tr-head" style={{ marginTop: 22 }}>
                <span className="appt-section-label"><Paperclip size={15} /> Altri verbali e allegati</span>
              </div>
              <p className="sub" style={{ margin: "4px 0 12px" }}>
                Informazione dei lavoratori, consegna dei DPI, riunione periodica se prevista,
                sopralluogo annuale del medico competente, planimetrie: tutto ciò che accompagna
                il DVR e che in ispezione si esibisce insieme alle nomine.
              </p>
            </>
          )}

          <>
          <form onSubmit={submitDoc(subTab === "dvr" ? "dvr" : "allegato")} className="traccia-form">
            {/* Sulla pagina di un verbale il tipo e' gia' quello: si sceglie
                solo quando si sta caricando negli "Altri allegati". */}
            {(subTab === "allegati" || subTab === "nominedoc") && (
              <select
                value={ALLEGATO_TYPE_OPTIONS.includes(docTitle) ? docTitle : "Altro"}
                onChange={(e) => setDocTitle(e.target.value === "Altro" ? "" : e.target.value)}
              >
                {ALLEGATO_TYPE_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            )}
            <div className="row-form">
              <input
                type="text"
                placeholder={subTab === "dvr" ? "Titolo (es. DVR 2026, Aggiornamento DVR...)" : "Titolo / dettaglio (es. aggiungi la data o il reparto)"}
                required
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                className="note-input"
              />
              <label className="field-label">Data
                <input type="date" value={docDate} onChange={(e) => setDocDate(e.target.value)} />
              </label>
            </div>
            <input type="text" placeholder="Nota (opzionale)" value={docNote} onChange={(e) => setDocNote(e.target.value)} className="full-input" />
            <label className="file-drop" htmlFor={`${subTab === "dvr" ? "dvr" : "allegato"}-file-input`}>
              <Paperclip size={15} /><span>{docFile ? docFile.name : "Allega documento (PDF o immagine)"}</span>
              <input id={`${subTab === "dvr" ? "dvr" : "allegato"}-file-input`} type="file" accept=".pdf,image/*" onChange={onDocFileChange} hidden />
            </label>
            {docError && <span className="file-error"><AlertTriangle size={13} /> {docError}</span>}
            <button type="submit" className="btn-primary" disabled={docBusy} style={{ alignSelf: "flex-start" }}>
              <Plus size={16} /> {docBusy ? "Salvataggio…" : "Registra"}
            </button>
          </form>

          {(subTab === "dvr" ? dvrLoading : dvrLoading) ? (
            <p className="sub">Caricamento…</p>
          ) : (subTab === "dvr" ? dvrItems : allegatiVisibili).length === 0 ? (
            <div className="empty"><p>{subTab === "dvr"
              ? "Nessuna versione del DVR registrata."
              : pagina
                ? "Nessun verbale ancora caricato per questo adempimento."
                : "Nessun altro verbale o allegato registrato."}</p></div>
          ) : (
            <ul className="dish-list">
              {subTab !== "dvr" && allegatiVisibili.map((item) => (
                <AllegatoDvr
                  key={item.id}
                  item={item}
                  isConsultant={isConsultant}
                  companyId={company?.id}
                  onAggiorna={updateDvrDoc}
                  onElimina={removeDvrDoc}
                />
              ))}
              {subTab === "dvr" && dvrItems.map((item) => (
                <li key={item.id} className="dish-row">
                  <div className="dish-top">
                    <strong>{item.title}</strong>
                    <button className="icon-btn" onClick={() => removeDvrDoc(item.id)} aria-label="Elimina"><Trash2 size={14} /></button>
                  </div>
                  <div className="traccia-meta">
                    <span className="log-time">{fmtDate(item.doc_date)}</span>
                  </div>
                  {item.note && <p className="pest-note">{item.note}</p>}
                  <AttachmentLink path={item.attachment_path} />
                  {FIRMA_SUL_POSTO && item.attachment_path && (
                    <button
                      type="button" className="link-btn"
                      onClick={() => setFirmaDvrId(firmaDvrId === item.id ? null : item.id)}
                    >
                      <PenLine size={14} /> {firmaDvrId === item.id ? "Chiudi la firma" : "Firma il documento"}
                    </button>
                  )}
                  {FIRMA_SUL_POSTO && firmaDvrId === item.id && (
                    <FirmaDocumento
                      percorso={item.attachment_path}
                      titolo={item.title}
                      tabella="dvr_documents"
                      rigaId={item.id}
                      nomiSuggeriti={employees.map((e) => `${e.first_name} ${e.last_name}`.trim())}
                      onFirmato={(nuovo) => updateDvrDoc(item.id, { attachment_path: nuovo })}
                      onChiudi={() => setFirmaDvrId(null)}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
          </>
        </>
      )}

      {(subTab === "nomine" || (pagina && pagina.ruoli)) && (
        <>
          {/* Il quadro d'insieme vale per il quadro generale degli
              attestati. Dentro la pagina di una singola figura non serve: li'
              si guarda chi ricopre quel ruolo, non tutta l'azienda. */}
          {!pagina && (
            <div className="config-subtabs">
              <button
                type="button"
                className={"config-subtab" + (nomineView === "elenco" ? " active" : "")}
                onClick={() => setNomineView("elenco")}
              >
                <Award size={15} /> Elenco per persona
              </button>
              <button
                type="button"
                className={"config-subtab" + (nomineView === "quadro" ? " active" : "")}
                onClick={() => setNomineView("quadro")}
              >
                <Network size={15} /> Quadro della formazione
              </button>
            </div>
          )}

          {!pagina && nomineView === "quadro" && quadroFormazione}

          {(pagina || nomineView === "elenco") && (
          <>
          <button
            type="button"
            className="btn-primary"
            onClick={() => (addingFor === "" ? setAddingFor(null) : openAddFor(""))}
            style={{ marginBottom: 16 }}
          >
            <Plus size={16} /> {pagina ? "Designa una persona per questo ruolo" : "Nuovo incarico o attestato"}
          </button>

          {addingFor === "" && appointmentForm(null)}

          <div className="corso-legenda">
            {[...new Map(Object.values(CORSO_ICONE).filter((c) => c.tone !== "medico").map((c) => [c.tone, c])).values()].map((c) => (
              <span key={c.tone} className="corso-legenda-voce">
                <span className={`corso-ico corso-ico-sm corso-ico-${c.tone}`}><c.icon size={13} strokeWidth={2.2} /></span>
                {c.label}
              </span>
            ))}
            <span className="corso-legenda-voce corso-legenda-stati">
              <span className="corso-ico-dot corso-ico-dot-ok corso-ico-dot-inline" /> valido
              <span className="corso-ico-dot corso-ico-dot-warn corso-ico-dot-inline" /> in scadenza
              <span className="corso-ico-dot corso-ico-dot-alert corso-ico-dot-inline" /> scaduto o mancante
            </span>
          </div>

          {appointmentsLoading ? (
            <p className="sub">Caricamento…</p>
          ) : gruppiDellaPagina.length === 0 ? (
            <div className="empty"><p>
              {pagina ? "Nessuno è stato ancora designato per questo ruolo." : "Nessun incarico o attestato registrato."}
            </p></div>
          ) : (
            <ul className="dish-list">
              {gruppiDellaPagina.map((group) => (
                <li key={group.name} className="dish-row">
                  <div className="dish-top">
                    <div>
                      <strong>{group.name}</strong>
                      <span className="lot-tag">
                        {group.items.length} {group.items.length === 1 ? "incarico" : "incarichi"}
                      </span>
                      <div className="corso-ico-row">
                        {group.items.map((a) => {
                          const st = appointmentStatus(a.id);
                          const ultimo = latestTraining(a.id);
                          const stato = st ? st.cls : "pill-alert";
                          const scadU = scadenzaEffettiva(ultimo);
                          const quando = !ultimo ? "nessun corso registrato"
                            : !scadU ? "svolto, scadenza da indicare"
                            : stato === "pill-alert" ? "scaduto il " + fmtDate(scadU)
                            : stato === "pill-warn" ? "in scadenza il " + fmtDate(scadU)
                            : "valido fino al " + fmtDate(scadU);
                          return <CorsoIcona key={a.id} role={a.role} size={14} stato={stato} title={`${a.role} — ${quando}`} />;
                        })}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => (addingFor === group.name ? setAddingFor(null) : openAddFor(group.name))}
                    >
                      {addingFor === group.name ? "Annulla" : "+ Aggiungi incarico"}
                    </button>
                  </div>

                  {addingFor === group.name && appointmentForm(group.name)}

                  <ul className="appt-list">
                    {group.items.map((item) => {
                      const info = appointmentStatus(item.id);
                      const corsi = trainingsFor(item.id);
                      const isEditing = editingApptId === item.id;
                      const isFormazione = item.role === FORMAZIONE_ROLE;

                      return (
                        <li key={item.id} className={"appt-item" + (!isEditing && info?.cls === "pill-alert" ? " row-warn" : "")}>
                          <div className="appt-top">
                            <p className="appt-role"><CorsoIcona role={item.role} /> {item.role}</p>
                            {!isEditing && (
                              <div>
                                <button className="icon-btn" onClick={() => startEditAppointment(item)} aria-label="Modifica"><Pencil size={14} /></button>
                                <button className="icon-btn" onClick={() => removeAppointment(item.id)} aria-label="Elimina"><Trash2 size={14} /></button>
                              </div>
                            )}
                          </div>

                          {isEditing ? (
                            <div className="nc-edit-block">
                              {/* Qui si corregge solo la nota: data e documento della
                                  nomina si curano in Allegati al DVR → Nomine. */}
                              <input type="text" placeholder="Nota (opzionale)" value={editNote} onChange={(e) => setEditNote(e.target.value)} className="full-input" />
                              {editError && <span className="file-error"><AlertTriangle size={13} /> {editError}</span>}
                              <div className="row-form" style={{ margin: "10px 0 0" }}>
                                <button type="button" className="btn-primary" onClick={() => saveEditAppointment(item)} disabled={editBusy}>
                                  <Check size={14} /> Salva
                                </button>
                                <button type="button" className="icon-btn" onClick={cancelEditAppointment} aria-label="Annulla"><X size={14} /> Annulla</button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="traccia-meta">
                                {/* La nomina non scade: resta valida finché non viene
                                    revocata. Quello che scade è la formazione, e questa
                                    pill riassume la scadenza dell'attestato più recente.
                                    Il testo lo dice esplicitamente, altrimenti si legge
                                    come se a scadere fosse l'incarico. */}
                                {(() => {
                                  const ultimo = latestTraining(item.id);
                                  if (!info || !ultimo) return <span className="pill pill-alert">Nessun corso registrato</span>;
                                  const testo =
                                    info.cls === "pill-alert" ? "Formazione scaduta il " :
                                    info.cls === "pill-warn"  ? "Formazione in scadenza il " :
                                                                "Formazione valida fino al ";
                                  return <span className={"pill " + info.cls}>{testo}{fmtDate(scadenzaEffettiva(ultimo))}</span>;
                                })()}
                              </div>
                              {item.note && <p className="pest-note">{item.note}</p>}
                            </>
                          )}

                          {/* Gli attestati restano visibili e modificabili anche mentre
                              si sta correggendo la nomina: sono due cose indipendenti. */}
                          <div className="tr-head">
                            <span className="appt-section-label">
                              Attestati di formazione{corsi.length > 0 ? ` (${corsi.length})` : ""}
                            </span>
                            <button
                              type="button"
                              className="link-btn"
                              onClick={() => (trainingFor === item.id ? setTrainingFor(null) : openTrainingFor(item.id))}
                            >
                              {trainingFor === item.id ? "Annulla" : "+ Aggiungi attestato"}
                            </button>
                          </div>

                          {trainingFor === item.id && (
                            <div className="nc-edit-block">
                              <div className="row-form" style={{ margin: "0 0 8px" }}>
                                <label className="field-label">Tipo
                                  <select value={trKind} onChange={(e) => setTrKind(e.target.value)}>
                                    {COURSE_KIND_OPTIONS.map((k) => <option key={k} value={k}>{k}</option>)}
                                  </select>
                                </label>
                                <label className="field-label">Data corso
                                  <input type="date" value={trIssueDate} onChange={(e) => handleTrIssueChange(e.target.value)} />
                                </label>
                                <label className="field-label">Anni di validità
                                  <input type="number" min="0" step="1" placeholder="es. 5" value={trValidityYears} onChange={(e) => handleTrYearsChange(e.target.value)} className="num" />
                                </label>
                                <label className="field-label">Scadenza
                                  <input type="date" value={trExpiryDate} onChange={(e) => setTrExpiryDate(e.target.value)} />
                                </label>
                              </div>
                              <label className="file-drop" htmlFor={`tr-file-${item.id}`}>
                                <Paperclip size={15} /><span>{trFile ? trFile.name : "Allega attestato (PDF o immagine)"}</span>
                                <input id={`tr-file-${item.id}`} type="file" accept=".pdf,image/*" onChange={onTrFileChange} hidden />
                              </label>
                              <input type="text" placeholder="Nota (opzionale)" value={trNote} onChange={(e) => setTrNote(e.target.value)} className="full-input" style={{ marginTop: 8 }} />
                              {trError && <span className="file-error"><AlertTriangle size={13} /> {trError}</span>}
                              <div className="row-form" style={{ margin: "10px 0 0" }}>
                                <button type="button" className="btn-primary" onClick={() => submitTraining(item.id)} disabled={trBusy}>
                                  <Plus size={14} /> {trBusy ? "Salvataggio…" : "Salva attestato"}
                                </button>
                                <button type="button" className="link-btn" onClick={() => setTrainingFor(null)}>Annulla</button>
                              </div>
                            </div>
                          )}

                          {corsi.length === 0 ? (
                            <p className="none-label" style={{ margin: "4px 0 0" }}>Nessun attestato registrato</p>
                          ) : (
                            <ul className="tr-list">
                              {corsi.map((t) => {
                                const tScad = scadenzaEffettiva(t);
                                const tInfo = tScad ? expiryInfo(tScad) : null;
                                return (
                                  <li key={t.id} className="tr-item">
                                    <div className="tr-item-top">
                                      <span className="tr-kind">{t.course_kind}</span>
                                      {t.issue_date && <span className="doc-type-tag">del {fmtDate(t.issue_date)}</span>}
                                      {tInfo
                                        ? <span className={"pill " + tInfo.cls}>{tInfo.label}</span>
                                        : <span className="pill pill-warn">senza scadenza</span>}
                                      <button className="icon-btn" onClick={() => removeTraining(t.id)} aria-label="Elimina attestato"><Trash2 size={13} /></button>
                                    </div>
                                    {t.note && <p className="pest-note" style={{ margin: "4px 0 0" }}>{t.note}</p>}
                                    <AttachmentLink path={t.attachment_path} />
                                  </li>
                                );
                              })}
                            </ul>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
          )}
          </>
          )}
        </>
      )}

      {subTab === "corsi" && (
        <>
          <div className="panel-head">
            <div>
              <h3 style={{ margin: "0 0 6px" }}>Corsi organizzati dall'azienda</h3>
              <p className="sub" style={{ margin: 0 }}>
                L'azienda può formare i propri lavoratori con un docente qualificato
                (art. 37 D.Lgs. 81/08 e Accordo Stato-Regioni del 17/04/2025). Da qui escono il
                progetto formativo, il registro presenze, il verbale di verifica finale e gli
                attestati; alla chiusura del corso gli attestati si registrano da soli.
              </p>
            </div>
          </div>

          {isConsultant ? (
            <div className="quadro-azione" style={{ marginTop: 4 }}>
              <button type="button" className="btn-primary" onClick={() => setCorsoAperto(!corsoAperto)}>
                <Plus size={15} /> {corsoAperto ? "Chiudi" : "Organizza un nuovo corso"}
              </button>
              <span className="sub">
                Chi non ha mai fatto il corso o ce l'ha scaduto è già spuntato.
              </span>
            </div>
          ) : (
            <p className="sub" style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
              <Lock size={13} /> I corsi li organizza il consulente: qui trovi quelli già svolti, con i
              documenti e gli attestati.
            </p>
          )}

          {isConsultant && corsoAperto && (
            <CorsoFormazione
              righeFormazione={quadroRigheFormazione()}
              employees={employees}
              onChiudi={() => setCorsoAperto(false)}
            />
          )}

          <ArchivioCorsi formazioneRole={FORMAZIONE_ROLE} />
        </>
      )}

      {subTab === "conformita" && <Conformita />}

      {subTab === "attrezzature" && (
        <>
          <form onSubmit={submitEquipment} className="traccia-form">
            <div className="row-form">
              <select value={equipType} onChange={(e) => setEquipType(e.target.value)}>
                {EQUIPMENT_TYPE_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input type="text" placeholder="Identificativo (es. Carrello reparto magazzino)" value={equipLabel} onChange={(e) => setEquipLabel(e.target.value)} className="note-input" />
            </div>
            {employees.length > 0 && (
              <select
                value=""
                onChange={(e) => {
                  const emp = employees.find((x) => x.id === e.target.value);
                  if (emp) setEquipTechnician(`${emp.first_name} ${emp.last_name}`);
                }}
              >
                <option value="">Scegli dall'elenco dipendenti…</option>
                {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.first_name} {emp.last_name}</option>)}
              </select>
            )}
            <input type="text" placeholder="Nominativo / Ditta esecutrice (opzionale)" value={equipTechnician} onChange={(e) => setEquipTechnician(e.target.value)} className="full-input" />
            <div className="row-form">
              <label className="field-label">Data verifica / rilascio
                <input type="date" required value={equipIssueDate} onChange={(e) => handleEquipIssueChange(e.target.value)} />
              </label>
              <label className="field-label">Anni di validità (opzionale)
                <input type="number" min="0" step="1" placeholder="es. 5" value={equipValidityYears} onChange={(e) => handleEquipYearsChange(e.target.value)} className="num" />
              </label>
              <label className="field-label">Data prossima scadenza
                <input type="date" value={equipExpiryDate} onChange={(e) => setEquipExpiryDate(e.target.value)} />
              </label>
            </div>
            <input type="text" placeholder="Nota (opzionale)" value={equipNote} onChange={(e) => setEquipNote(e.target.value)} className="full-input" />
            <label className="file-drop" htmlFor="attrezzature-file-input">
              <Paperclip size={15} /><span>{equipFile ? equipFile.name : "Allega verbale / patentino (PDF o immagine)"}</span>
              <input id="attrezzature-file-input" type="file" accept=".pdf,image/*" onChange={onEquipFileChange} hidden />
            </label>
            {equipError && <span className="file-error"><AlertTriangle size={13} /> {equipError}</span>}
            <button type="submit" className="btn-primary" disabled={equipBusy} style={{ alignSelf: "flex-start" }}>
              <Plus size={16} /> {equipBusy ? "Salvataggio…" : "Registra"}
            </button>
          </form>

          {equipmentLoading ? (
            <p className="sub">Caricamento…</p>
          ) : equipmentChecks.length === 0 ? (
            <div className="empty"><p>Nessuna attrezzatura o verifica registrata.</p></div>
          ) : (
            <ul className="dish-list">
              {equipmentChecks.map((item) => {
                const info = expiryInfo(item.expiry_date);
                return (
                  <li key={item.id} className={"dish-row" + (info?.cls === "pill-alert" ? " row-warn" : "")}>
                    <div className="dish-top">
                      <div>
                        <strong>{item.equipment_type}</strong>
                        {item.label && <span className="lot-tag">{item.label}</span>}
                      </div>
                      <button className="icon-btn" onClick={() => removeEquipmentCheck(item.id)} aria-label="Elimina"><Trash2 size={14} /></button>
                    </div>
                    <div className="traccia-meta">
                      <span className="doc-type-tag">Verificata il {fmtDate(item.issue_date)}</span>
                      {item.technician && <span className="doc-type-tag">{item.technician}</span>}
                      {info && <span className={"pill " + info.cls}>{info.label}</span>}
                    </div>
                    {item.note && <p className="pest-note">{item.note}</p>}
                    <AttachmentLink path={item.attachment_path} />
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      {subTab === "visitemediche" && (
        <>
          <div className="tr-head">
            <span className="appt-section-label">Medico competente</span>
            {!medicoCompetente && !mcOpen && (
              <button type="button" className="link-btn" onClick={() => setMcOpen(true)}>+ Nomina medico competente</button>
            )}
          </div>

          {medicoCompetente ? (
            <ul className="appt-list" style={{ marginBottom: 20 }}>
              <li className="appt-item">
                <div className="appt-top">
                  <p className="appt-role">{medicoCompetente.person_name}</p>
                  <button className="icon-btn" onClick={() => removeAppointment(medicoCompetente.id)} aria-label="Elimina nomina"><Trash2 size={14} /></button>
                </div>
                <div className="traccia-meta">
                  {medicoCompetente.nomina_issue_date
                    ? <span className="doc-type-tag">Nomina del {fmtDate(medicoCompetente.nomina_issue_date)}</span>
                    : <span className="none-label">Data nomina non indicata</span>}
                </div>
                <AttachmentLink path={medicoCompetente.nomina_attachment_path} />
              </li>
            </ul>
          ) : !mcOpen ? (
            <p className="none-label" style={{ margin: "4px 0 20px" }}>Nessun medico competente nominato</p>
          ) : null}

          {mcOpen && !medicoCompetente && (
            <div className="nc-edit-block" style={{ marginBottom: 20 }}>
              <div className="row-form">
                <input type="text" placeholder="Nome e cognome del medico competente" value={mcName} onChange={(e) => setMcName(e.target.value)} className="note-input" />
                <label className="field-label">Data nomina
                  <input type="date" value={mcDate} onChange={(e) => setMcDate(e.target.value)} />
                </label>
              </div>
              <label className="file-drop" htmlFor="mc-file-input">
                <Paperclip size={15} /><span>{mcFile ? mcFile.name : "Allega lettera di incarico (PDF o immagine)"}</span>
                <input id="mc-file-input" type="file" accept=".pdf,image/*" onChange={onMcFileChange} hidden />
              </label>
              {mcError && <span className="file-error"><AlertTriangle size={13} /> {mcError}</span>}
              <div className="row-form" style={{ margin: "10px 0 0" }}>
                <button type="button" className="btn-primary" onClick={submitMedicoCompetente} disabled={mcBusy}>
                  <Plus size={14} /> {mcBusy ? "Salvataggio…" : "Salva nomina"}
                </button>
                <button type="button" className="link-btn" onClick={() => { setMcOpen(false); setMcError(""); }}>Annulla</button>
              </div>
            </div>
          )}

          {medicalComplianceList.length > 0 && (
            <div className="panel-head" style={{ marginBottom: 12 }}>
              <div>
                <h3 style={{ margin: "0 0 6px" }}>Situazione visite mediche per dipendente</h3>
                <p className="sub" style={{ margin: 0 }}>
                  Tutti i lavoratori, tranne il datore di lavoro, sono soggetti per legge a sorveglianza sanitaria.
                </p>
              </div>
            </div>
          )}
          {medicalComplianceList.length > 0 && (
            <ul className="dish-list" style={{ marginBottom: 20 }}>
              {medicalComplianceList.map(({ emp, fullName, status, visits }) => (
                <li key={emp.id} className="dish-row">
                  <div className="dish-top">
                    <div>
                      <strong>{fullName}</strong>
                      {emp.job_role && <span className="lot-tag">{emp.job_role}</span>}
                    </div>
                    <div className="med-row-actions">
                      <span className={"pill " + status.cls}>{status.label}</span>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => (visitFor === emp.id ? closeVisitForm() : openVisitFor(emp))}
                      >
                        {visitFor === emp.id ? "Annulla" : "+ Visita medica"}
                      </button>
                    </div>
                  </div>
                  {visits.map((v) => dettaglioVisita(v, visits.length > 1))}
                  {visitFor === emp.id && (
                    <div className="nc-edit-block">{campiVisita(emp.id, false)}</div>
                  )}
                </li>
              ))}
            </ul>
          )}

          <div className="tr-head" style={{ marginBottom: 12 }}>
            <span className="appt-section-label">Altre visite</span>
            {!otherVisitOpen && (
              <button type="button" className="link-btn" onClick={openOtherVisit}>
                + Registra visita per una persona non in elenco
              </button>
            )}
          </div>
          {otherVisitOpen && (
            <div className="nc-edit-block" style={{ marginBottom: 20 }}>
              {campiVisita("altro", true)}
            </div>
          )}

          {medicalLoading ? (
            <p className="sub">Caricamento…</p>
          ) : altreVisite.length === 0 ? (
            <p className="none-label" style={{ margin: "4px 0 0" }}>
              Nessuna visita fuori elenco: sono tutte abbinate al lavoratore qui sopra.
            </p>
          ) : (
            <ul className="dish-list">
              {altreVisite.map((item) => (
                <li key={item.id} className="dish-row">
                  <div className="dish-top">
                    <div>
                      <strong>{item.employee_name}</strong>
                      {item.job_role && <span className="lot-tag">{item.job_role}</span>}
                    </div>
                  </div>
                  {dettaglioVisita(item, true)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
