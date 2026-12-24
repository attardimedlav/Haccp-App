import React, { useState, useEffect } from "react";
import { CheckCircle2, CalendarClock, Download, Wrench, Droplets, SprayCan, Settings2, RefreshCw, Lock, Users, BookOpen, Layers, ListOrdered, FileText, Paperclip, KeyRound, PenLine, Trash2, ClipboardCheck, Printer, AlertTriangle } from "lucide-react";
import { useAuth } from "../AuthContext";
import { useTable } from "../hooks/useTable";
import { downloadReminderICS, elencoPromemoria } from "../hooks/useReminders";
import { uploadAttachment, getAttachmentUrl } from "../hooks/useAttachment";
import { supabase } from "../supabaseClient";
import { fotoInFirma } from "../utils/firmaImmagine";
import { getSubscriptionStatus, pillClassFor } from "../subscriptionStatus";
import { GIORNI } from "../utils/chiusure";
import Attrezzature from "./Attrezzature";
import AvvisiPush from "./AvvisiPush";
import Sanificanti from "./Sanificanti";
import PianoPulizie from "./PianoPulizie";
import PreparazioneManuale from "./PreparazioneManuale";
import ArchivioFirme from "./ArchivioFirme";
import Dipendenti from "./Dipendenti";
import CatalogoCicli from "./CatalogoCicli";
import CicliAzienda from "./CicliAzienda";
import AccessoAzienda from "./AccessoAzienda";
import { scaricaProceduraRegistrazioni } from "../utils/proceduraRegistrazioniDocx";

// L'ordine segue quello in cui si apre un cliente nuovo: prima le credenziali
// con cui entrerà, poi i suoi dati, poi le persone. Il resto — attrezzature,
// sanificanti, piano pulizie — viene dopo, perché sono scelte che si fanno col
// sopralluogo davanti. La firma del datore non è più una scheda a sé: sta in
// Generale, accanto al responsabile HACCP, perché spesso sono la stessa persona.
// Le schede riservate al consulente: il piano di pulizia e la preparazione
// del manuale sono lavoro suo — decidere le frequenze e sapere cosa manca
// prima di generare il documento è consulenza, non compilazione. Al cliente
// restano i dati della sua attività, le persone e le attrezzature.
const SUB_TABS_CONSULENTE = new Set(["cicli", "cicli-azienda", "pulizie", "preparazione"]);

const SUB_TABS = [
  { id: "generale", label: "Generale", icon: Settings2 },
  // Il catalogo dei cicli sta qui, subito dopo Generale, perché è il primo
  // lavoro di chi redige il manuale: i cicli di lavorazione e le procedure
  // sono la materia dei capitoli 5, 6, 7 e 8. Prima era una voce di menu a sé,
  // accanto all'elenco dei clienti, e chi preparava un manuale doveva uscire
  // dall'azienda su cui stava lavorando per raggiungerla.
  { id: "cicli", label: "Catalogo cicli", icon: Layers },
  // Il catalogo e' la biblioteca, uguale per tutti; questa e' la scelta per
  // questo cliente. Due schede vicine e distinte: nella prima si scrivono i
  // cicli, nella seconda si decide quali di quei cicli descrivono davvero il
  // lavoro di questa azienda e in che ordine finiscono nel manuale.
  { id: "cicli-azienda", label: "Cicli dell'azienda", icon: ListOrdered },
  { id: "dipendenti", label: "Dipendenti", icon: Users },
  { id: "attrezzature", label: "Attrezzature", icon: Wrench },
  { id: "sanificanti", label: "Sanificanti", icon: Droplets },
  { id: "pulizie", label: "Piano pulizie", icon: SprayCan },
  { id: "preparazione", label: "Preparazione manuale", icon: ClipboardCheck },
];

// Solo il consulente crea le credenziali con cui l'azienda entra nell'app.
const TAB_ACCESSO = { id: "accesso", label: "Accesso", icon: KeyRound };

// Stessa conversione usata per bolle, etichette e registrazione sanitaria: i
// PDF passano interi, le foto si rimpiccioliscono a 2000 px prima di partire.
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

function addOneYear(dateStr) {
  if (!dateStr) return "";
  const d = new Date(dateStr);
  d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

// I documenti contrattuali e il loro stato di accettazione.
//
// Dal 24/12/2026 l'accettazione la presta il cliente dalla schermata che
// precede l'applicazione, e lascia una riga in `legal_acceptances` con la
// versione del testo, la sua impronta, l'utenza e il momento. Qui si legge
// soltanto: nessun pulsante per segnare come accettato, perche' un consulente
// che spunta al posto del cliente e' esattamente il difetto che questo lavoro
// ha tolto di mezzo.
function DocumentiLegali({ company }) {
  const [attivi, setAttivi] = useState([]);
  const [accettazioni, setAccettazioni] = useState([]);
  const [caricato, setCaricato] = useState(false);
  const [apri, setApri] = useState(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      if (!company?.id) return;
      try {
        const [{ data: docs }, { data: acc }] = await Promise.all([
          supabase.from("legal_documents")
            .select("id, kind, version, title, body, published_on").eq("active", true),
          supabase.from("legal_acceptances")
            .select("document_id, accepted_at, accepted_name, accepted_email, clausole_specifiche, sha256")
            // L'accettazione e' della societa': se questo e' un secondo
            // stabilimento, sta sulla madre.
            .eq("company_id", company.parent_company_id || company.id),
        ]);
        if (!vivo) return;
        setAttivi(docs || []);
        setAccettazioni(acc || []);
      } catch (_e) { /* tabelle non ancora create: si mostra solo lo storico */ }
      if (vivo) setCaricato(true);
    })();
    return () => { vivo = false; };
  }, [company?.id]);

  const data = (v) => (v ? new Date(v).toLocaleDateString("it-IT") : "");

  return (
    <div className="documenti-legali-elenco">
      {attivi.map((d) => {
        const a = accettazioni.find((x) => x.document_id === d.id);
        return (
          <div key={d.id} className={"documento-legale-riga" + (a ? "" : " documento-legale-manca")}>
            <strong>{d.title}</strong>
            <span>versione {d.version}</span>
            {a ? (
              <>
                <span>— accettato il <strong>{data(a.accepted_at)}</strong></span>
                <p className="sub">
                  da {a.accepted_name || "utenza del cliente"}{a.accepted_email ? ` (${a.accepted_email})` : ""}
                  {a.clausole_specifiche ? " · clausole degli artt. 1341-1342 approvate separatamente" : ""}
                  {a.sha256 ? ` · impronta ${String(a.sha256).slice(0, 12)}…` : ""}
                </p>
              </>
            ) : (
              <p className="sub">
                In attesa di accettazione: comparirà al cliente al primo accesso.
              </p>
            )}
            <button
              type="button"
              className="link-button"
              onClick={() => setApri(apri === d.id ? null : d.id)}
            >
              {apri === d.id ? "chiudi" : "leggi il testo"}
            </button>
            {apri === d.id && (
              <div className="accettazione-legale-testo" style={{ width: "100%", marginTop: 8 }}>
                <pre style={{ whiteSpace: "pre-wrap", font: "inherit", margin: 0 }}>{d.body}</pre>
              </div>
            )}
          </div>
        );
      })}
      {caricato && attivi.length === 0 && (
        <p className="sub">Nessun documento contrattuale pubblicato.</p>
      )}
    </div>
  );
}

export default function Configurazione({ onVai, subTabIniziale }) {
  const { company, updateCompany, error, homeCompanyId, consultantCompanies } = useAuth();
  const [name, setName] = useState("");
  const [consultantName, setConsultantName] = useState("");
  const [consultantEmail, setConsultantEmail] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [sedeLegale, setSedeLegale] = useState("");
  const [sedeOperativa, setSedeOperativa] = useState("");
  const [piva, setPiva] = useState("");
  const [pec, setPec] = useState("");
  const [formaGiuridica, setFormaGiuridica] = useState("");
  const [numeroRea, setNumeroRea] = useState("");
  const [codiceAteco, setCodiceAteco] = useState("");
  // La visura camerale: il documento allegato all'azienda e la sua data. I
  // campi dell'anagrafica stanno tutti lì sopra, e battuti a mano uno per uno
  // è il punto in cui si sbaglia una cifra della P.IVA o un numero REA.
  const [visuraPath, setVisuraPath] = useState("");
  const [visuraData, setVisuraData] = useState("");
  const [visuraBusy, setVisuraBusy] = useState(false);
  const [visuraErrore, setVisuraErrore] = useState("");
  const [visuraLetti, setVisuraLetti] = useState([]);
  const [tipologiaAttivita, setTipologiaAttivita] = useState("");
  const [hasWaterTank, setHasWaterTank] = useState(false);
  const [hasWaterFilter, setHasWaterFilter] = useState(false);
  const [servesRawFish, setServesRawFish] = useState(false);
  const [activeHaccp, setActiveHaccp] = useState(true);
  const [activeTraceability, setActiveTraceability] = useState(true);
  const [hasBlastChiller, setHasBlastChiller] = useState(false);
  const [hasIceMachine, setHasIceMachine] = useState(false);
  const [hasFryer, setHasFryer] = useState(false);
  const [sellsToBusinesses, setSellsToBusinesses] = useState(false);
  // Il pasto che viaggia ha due lati, e sono due mestieri diversi: chi lo
  // produce e lo porta, e chi lo riceve e lo serve. Un cliente puo' fare
  // tutte e due le cose — una cucina che serve la propria struttura e in
  // piu' consegna fuori — quindi sono due caselle, non una scelta.
  const [cateringEsterno, setCateringEsterno] = useState(false);
  const [pastiProntiEsterni, setPastiProntiEsterni] = useState(false);
  const [rteProduction, setRteProduction] = useState(false);
  const [closingWeekdays, setClosingWeekdays] = useState([]);
  const [registrationsStart, setRegistrationsStart] = useState("");
  const [reminderHour, setReminderHour] = useState(8);
  // La seconda fascia: le temperature si leggono all'apertura, le pulizie si
  // registrano alla chiusura. Con un orario solo una delle due arriva sempre
  // nel momento sbagliato.
  const [reminderHourEvening, setReminderHourEvening] = useState(20);
  // La misura del rotolo di etichette che l'azienda ha comprato. Il
  // cartellino nasce di questa dimensione: se non corrisponde, il browser lo
  // riscala e l'etichetta esce tagliata o piccola in mezzo alla carta.
  const [labelWidth, setLabelWidth] = useState(62);
  const [labelHeight, setLabelHeight] = useState(29);
  // Il rotolo dell'etichetta di vendita e' un altro, piu' grande: deve
  // ospitare ingredienti e allergeni con i caratteri alti almeno quanto vuole
  // il Reg. 1169/2011. Vuoto vuol dire "non ce l'ho": l'etichetta di vendita
  // resta un foglio, e non si inventa una misura al posto del cliente.
  const [labelSaleWidth, setLabelSaleWidth] = useState("");
  const [labelSaleHeight, setLabelSaleHeight] = useState("");

  // Per quanto tempo si tiene un prodotto lavorato in azienda.
  //
  // Finora il cartellino del raffreddamento rimandava al manuale, e chi lo
  // legge in cella il manuale non ce l'ha in mano. La durata non la puo'
  // sapere l'app: la stabilisce l'OSA nel proprio manuale, e qui si scrive
  // una volta sola perche' l'etichetta ne faccia la data. Lasciati vuoti, i
  // cartellini continuano a rimandare al manuale come prima: meglio un rinvio
  // che una scadenza inventata da noi.
  const [cookedShelfLife, setCookedShelfLife] = useState("");
  const [frozenShelfLife, setFrozenShelfLife] = useState("");

  // I dati che servono a costruire i promemoria del calendario: il piano
  // di pulizia, le vasche, il piano analitico con i referti e le
  // manutenzioni gia' programmate. Si leggono qui perche' e' qui che si
  // scarica il file, e perche' un promemoria inventato dal codice invece
  // che letto dall'azienda e' esattamente l'errore che aveva prima.
  const piano = useTable("cleaning_plan", company?.id);
  // La planimetria del monitoraggio infestanti serve anche qui: e' lo stesso
  // disegno, e chiederla due volte sarebbe chiederla due volte.
  const { items: planimetrie } = useTable("pest_plans", company?.id);
  const vasche = useTable("water_tanks", company?.id);
  const controlliVasche = useTable("water_controls", company?.id);
  const analisi = useTable("analysis_plan", company?.id);
  const referti = useTable("analysis_results", company?.id);
  const manutenzioni = useTable("maintenance_logs", company?.id);
  const [hasHood, setHasHood] = useState(true);
  const [iceMachineDays, setIceMachineDays] = useState("30");
  const [manualSource, setManualSource] = useState("app");
  const [manualPath, setManualPath] = useState("");
  const [manualNote, setManualNote] = useState("");
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState("");
  const [recordsMode, setRecordsMode] = useState("app");
  const [activeWorkSafety, setActiveWorkSafety] = useState(false);
  const [activeEquipmentChecks, setActiveEquipmentChecks] = useState(false);
  const [activeMedicalSurveillance, setActiveMedicalSurveillance] = useState(false);
  // DUE RUOLI, DUE NOMI.
  //
  // Il titolare e' l'Operatore del Settore Alimentare del Reg. CE 852/2004:
  // adotta il manuale, risponde, firma la dichiarazione di adozione. Il
  // responsabile del piano applica e fa applicare, verifica le registrazioni,
  // tiene i rapporti con l'Autorita' competente. Nelle piccole imprese sono la
  // stessa persona, e va benissimo — ma non sempre, e finora il manuale
  // stampava lo stesso nome nelle due righe della tabella dei ruoli anche
  // quando il responsabile era un dipendente.
  const [ownerName, setOwnerName] = useState("");

  // LA DESCRIZIONE DEI LOCALI
  //
  // Il 5.2 del manuale dichiarava i requisiti dell'Allegato II del
  // Reg. CE 852/2004 e rimandava alla planimetria, ma non diceva mai com'e'
  // fatto QUESTO locale. Il testo lo scrive il consulente; la relazione
  // tecnica dell'ingegnere e la planimetria lo propongono.
  const [premises, setPremises] = useState("");
  const [premisesBusy, setPremisesBusy] = useState(false);
  const [premisesErrore, setPremisesErrore] = useState("");
  const [premisesNota, setPremisesNota] = useState("");
  const [haccpManager, setHaccpManager] = useState("");
  // Firma del responsabile: si allega come qualunque altro allegato, nello
  // storage dell'azienda; qui resta il percorso, e l'anteprima e' il PNG
  // appena elaborato oppure un link temporaneo al file gia' caricato.
  const [firmaPath, setFirmaPath] = useState("");
  const [firmaAnteprima, setFirmaAnteprima] = useState("");
  const [firmaBusy, setFirmaBusy] = useState(false);
  const [firmaErrore, setFirmaErrore] = useState("");
  // Autorizzazione del firmatario: senza, la firma non si carica e non si
  // appone. Apporre la firma di un'altra persona regge solo se quella
  // persona lo ha consentito, e la data serve a dire da quando.
  const [firmaConsensoAl, setFirmaConsensoAl] = useState("");
  const [firmaConsensoNota, setFirmaConsensoNota] = useState("");
  const [subscriptionStart, setSubscriptionStart] = useState("");
  const [subscriptionEnd, setSubscriptionEnd] = useState("");
  const [subscriptionAmount, setSubscriptionAmount] = useState("");
  const [subscriptionStatus, setSubscriptionStatus] = useState("attivo");
  const [subscriptionNote, setSubscriptionNote] = useState("");
  const [tosAcceptedAt, setTosAcceptedAt] = useState("");
  const [dpaSignedAt, setDpaSignedAt] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [subTab, setSubTab] = useState(subTabIniziale || "generale");
  // Chi arriva da un rimando — per esempio dall'organigramma — deve trovarsi
  // già sulla scheda giusta, anche se la Configurazione era rimasta aperta
  // altrove dalla volta prima.
  useEffect(() => { if (subTabIniziale) setSubTab(subTabIniziale); }, [subTabIniziale]);

  // Solo chi entra come consulente in un'azienda cliente (non la propria) può gestire l'abbonamento.
  const canManageSubscription = !!(company && homeCompanyId && company.id !== homeCompanyId);

  // Tracciabilita', abbattitore e macchina del ghiaccio li attiva solo il
  // consulente, anche sulla propria azienda (serve per provarli): sono moduli
  // che richiedono un'impostazione fatta da chi conosce l'attivita'.
  const isConsultant = (consultantCompanies || []).length > 0;

  // Rete di sicurezza: se per qualunque motivo un cliente si ritrova su una
  // scheda riservata — un rimando, uno stato rimasto da prima — torna su
  // Generale invece di vedere una pagina che non gli compete.
  //
  // Sta QUI e non accanto agli altri effetti perché legge isConsultant: un
  // useEffect che nomina una costante dichiarata più sotto non è un dettaglio
  // di stile, è un errore che blocca il disegno dell'intera pagina — pagina
  // bianca, senza messaggi.
  useEffect(() => {
    if (!isConsultant && SUB_TABS_CONSULENTE.has(subTab)) setSubTab("generale");
  }, [isConsultant, subTab]);

  useEffect(() => {
    if (company) {
      setName(company.name || "");
      setConsultantName(company.consultant_name || "");
      setConsultantEmail(company.consultant_email || "");
      setOwnerEmail(company.owner_email || "");
      setSedeLegale(company.sede_legale || "");
      setSedeOperativa(company.sede_operativa || "");
      setPiva(company.piva || "");
      setPec(company.pec || "");
      setFormaGiuridica(company.forma_giuridica || "");
      setNumeroRea(company.numero_rea || "");
      setCodiceAteco(company.codice_ateco || "");
      setVisuraPath(company.chamber_doc_path || "");
      setVisuraData(company.chamber_doc_date || "");
      setTipologiaAttivita(company.tipologia_attivita || "");
      setHasWaterTank(!!company.has_water_tank);
      setHasWaterFilter(!!company.has_water_filter);
      setServesRawFish(!!company.serves_raw_fish);
      setActiveTraceability(company.active_traceability !== false);
      setHasBlastChiller(!!company.has_blast_chiller);
      setHasIceMachine(!!company.has_ice_machine);
      setHasFryer(!!company.has_fryer);
      setSellsToBusinesses(!!company.sells_to_businesses);
      setCateringEsterno(!!company.catering_esterno);
      setPastiProntiEsterni(!!company.pasti_pronti_esterni);
      setRteProduction(!!company.rte_production);
      setClosingWeekdays(Array.isArray(company.closing_weekdays) ? company.closing_weekdays.map(Number) : []);
      setRegistrationsStart(company.registrations_start ? String(company.registrations_start).slice(0, 10) : "");
      setReminderHour(Number(company.reminder_hour) || 8);
      setReminderHourEvening(Number(company.reminder_hour_evening) || 20);
      setLabelWidth(Number(company.label_width_mm) || 62);
      setLabelHeight(Number(company.label_height_mm) || 29);
      setLabelSaleWidth(company.label_sale_width_mm ? String(company.label_sale_width_mm) : "");
      setLabelSaleHeight(company.label_sale_height_mm ? String(company.label_sale_height_mm) : "");
      setCookedShelfLife(company.cooked_shelf_life_days ? String(company.cooked_shelf_life_days) : "");
      setFrozenShelfLife(company.frozen_shelf_life_months ? String(company.frozen_shelf_life_months) : "");
      setHasHood(company.has_hood !== false);
      setIceMachineDays(String(company.ice_machine_cleaning_days || 30));
      setManualSource(company.haccp_manual_source === "esterno" ? "esterno" : "app");
      setManualPath(company.haccp_manual_path || "");
      setManualNote(company.haccp_manual_note || "");
      setRecordsMode(company.haccp_records_mode === "cartaceo" ? "cartaceo" : "app");
      // Di default il modulo HACCP è attivo: lo consideriamo spento solo se
      // qualcuno lo ha esplicitamente disattivato (valore false), non se la
      // colonna è semplicemente vuota/non ancora impostata.
      setActiveHaccp(company.active_haccp !== false);
      setActiveWorkSafety(!!company.active_work_safety);
      setActiveEquipmentChecks(!!company.active_equipment_checks);
      setActiveMedicalSurveillance(!!company.active_medical_surveillance);
      setOwnerName(company.owner_name || company.haccp_manager || "");
      setPremises(company.premises_description || "");
      setHaccpManager(company.haccp_manager || "");
      setFirmaPath(company.haccp_signature_path || "");
      setFirmaConsensoAl(company.haccp_signature_consent_at || "");
      setFirmaConsensoNota(company.haccp_signature_consent_note || "");
      setSubscriptionStart(company.subscription_start || "");
      setSubscriptionEnd(company.subscription_end || "");
      setSubscriptionAmount(
        company.subscription_amount === null || company.subscription_amount === undefined
          ? ""
          : String(company.subscription_amount)
      );
      setSubscriptionStatus(company.subscription_status || "attivo");
      setSubscriptionNote(company.subscription_note || "");
      setTosAcceptedAt(company.tos_accepted_at || "");
      setDpaSignedAt(company.dpa_signed_at || "");
    }
  }, [company]);

  const buildPayload = (overrides = {}) => ({
    name,
    consultant_name: consultantName,
    consultant_email: consultantEmail,
    owner_email: ownerEmail,
    sede_legale: sedeLegale,
    sede_operativa: sedeOperativa,
    piva: piva,
    pec: pec,
    forma_giuridica: formaGiuridica,
    numero_rea: numeroRea,
    codice_ateco: codiceAteco,
    chamber_doc_path: visuraPath || null,
    chamber_doc_date: visuraData || null,
    tipologia_attivita: tipologiaAttivita,
    has_water_tank: hasWaterTank,
    has_water_filter: hasWaterFilter,
    serves_raw_fish: servesRawFish,
    active_traceability: activeTraceability,
    has_blast_chiller: hasBlastChiller,
    has_ice_machine: hasIceMachine,
    has_fryer: hasFryer,
    sells_to_businesses: sellsToBusinesses,
    catering_esterno: cateringEsterno,
    pasti_pronti_esterni: pastiProntiEsterni,
    rte_production: rteProduction,
    closing_weekdays: closingWeekdays,
    registrations_start: registrationsStart || null,
    reminder_hour: Number(reminderHour) || 8,
    reminder_hour_evening: Number(reminderHourEvening) || 20,
    label_width_mm: Math.max(10, Math.min(120, Number(labelWidth) || 62)),
    label_height_mm: Math.max(10, Math.min(200, Number(labelHeight) || 29)),
    label_sale_width_mm: Number(labelSaleWidth) ? Math.max(10, Math.min(120, Number(labelSaleWidth))) : null,
    label_sale_height_mm: Number(labelSaleHeight) ? Math.max(10, Math.min(200, Number(labelSaleHeight))) : null,
    cooked_shelf_life_days: Number(cookedShelfLife) ? Math.max(1, Math.min(10, Number(cookedShelfLife))) : null,
    frozen_shelf_life_months: Number(frozenShelfLife) ? Math.max(1, Math.min(24, Number(frozenShelfLife))) : null,
    has_hood: hasHood,
    ice_machine_cleaning_days: Math.max(1, parseInt(iceMachineDays, 10) || 30),
    haccp_manual_source: manualSource,
    haccp_manual_path: manualPath || null,
    haccp_manual_note: manualNote || null,
    haccp_records_mode: recordsMode,
    active_haccp: activeHaccp,
    active_work_safety: activeWorkSafety,
    active_equipment_checks: activeEquipmentChecks,
    active_medical_surveillance: activeMedicalSurveillance,
    owner_name: ownerName.trim() || null,
    premises_description: premises.trim() || null,
    haccp_manager: haccpManager,
    haccp_signature_path: firmaPath || null,
    haccp_signature_consent_at: firmaConsensoAl || null,
    haccp_signature_consent_note: firmaConsensoNota || null,
    subscription_start: subscriptionStart || null,
    subscription_end: subscriptionEnd || null,
    subscription_amount: subscriptionAmount === "" ? null : Number(subscriptionAmount),
    subscription_status: subscriptionStatus,
    subscription_note: subscriptionNote,
    tos_accepted_at: tosAcceptedAt || null,
    dpa_signed_at: dpaSignedAt || null,
    ...overrides,
  });

  // Manuale HACCP già esistente: il file viene caricato subito nello storage
  // dell'azienda; il percorso resta in stato e viene salvato con il resto della
  // configurazione al Salva.
  // La foto della firma non si carica com'e': la carta diventa trasparente,
  // il tratto viene isolato e ritagliato, e quello che finisce nello storage
  // e' un PNG della misura che il manuale si aspetta. Senza questo passaggio
  // nel documento comparirebbe il rettangolo grigio del foglio fotografato.
  const onFirmaFile = async (e) => {
    const f = e.target.files?.[0] || null;
    setFirmaErrore("");
    if (!f) return;
    if (f.size > 12 * 1024 * 1024) {
      setFirmaErrore("Foto troppo grande (limite 12 MB).");
      e.target.value = "";
      return;
    }
    if (!firmaConsensoAl) {
      setFirmaErrore("Prima serve la dichiarazione di autorizzazione del responsabile, qui sotto.");
      e.target.value = "";
      return;
    }
    setFirmaBusy(true);
    try {
      const firma = await fotoInFirma(f);
      const path = await uploadAttachment(company.id, firma.file);
      setFirmaPath(path);
      setFirmaAnteprima(firma.dataUrl);
      await updateCompany(buildPayload({ haccp_signature_path: path }));
    } catch (err) {
      setFirmaErrore(err.message || "Non è stato possibile elaborare la foto.");
    } finally {
      setFirmaBusy(false);
      e.target.value = "";
    }
  };

  // Togliendo l'autorizzazione si toglie anche la firma: tenerla caricata
  // ma inutilizzabile sarebbe uno stato che nessuno capisce guardando la
  // pagina, e il primo a non capirlo sarebbe chi genera il manuale.
  const cambiaConsenso = async (dato) => {
    if (!dato && firmaPath) {
      if (!window.confirm("Togliendo l'autorizzazione si toglie anche la firma caricata. Procedere?")) return;
      setFirmaPath("");
      setFirmaAnteprima("");
      setFirmaConsensoAl("");
      await updateCompany(buildPayload({ haccp_signature_path: null, haccp_signature_consent_at: null }));
      return;
    }
    setFirmaConsensoAl(dato);
    await updateCompany(buildPayload({ haccp_signature_consent_at: dato || null }));
  };

  const togliFirma = async () => {
    if (!window.confirm("Togliere la firma del responsabile? I manuali già generati non cambiano.")) return;
    setFirmaPath("");
    setFirmaAnteprima("");
    await updateCompany(buildPayload({ haccp_signature_path: null }));
  };

  // anteprima del file già caricato in una sessione precedente
  useEffect(() => {
    let vivo = true;
    if (firmaPath && !firmaAnteprima) {
      getAttachmentUrl(firmaPath).then((url) => { if (vivo && url) setFirmaAnteprima(url); });
    }
    return () => { vivo = false; };
  }, [firmaPath]);   // eslint-disable-line react-hooks/exhaustive-deps

  const onManualFile = async (e) => {
    const f = e.target.files?.[0] || null;
    setManualError("");
    if (!f) return;
    if (f.size > 12 * 1024 * 1024) {
      setManualError("File troppo grande (limite 12 MB).");
      e.target.value = "";
      return;
    }
    setManualBusy(true);
    try {
      const path = await uploadAttachment(company.id, f);
      setManualPath(path);
      const ok = await updateCompany(buildPayload({
        haccp_manual_source: "esterno",
        haccp_manual_path: path,
        haccp_manual_updated_at: new Date().toISOString(),
      }));
      if (ok) { setSaved(true); setTimeout(() => setSaved(false), 2500); }
    } catch (err) {
      setManualError("Errore durante il caricamento: " + err.message);
    } finally {
      setManualBusy(false);
      e.target.value = "";
    }
  };

  // La visura si carica una volta e resta attaccata all'azienda. Il documento
  // viene salvato subito — altrimenti il file resterebbe nello storage senza
  // che nessuno sappia di chi è — mentre i campi letti restano nel modulo da
  // controllare: la visura propone, il consulente conferma col Salva.
  // La descrizione dei locali, letta da un documento.
  //
  // Due fonti, e dicono cose diverse. Dalla PLANIMETRIA si leggono i vani,
  // la loro destinazione, come comunicano fra loro, dove stanno porte e
  // attrezzature: e' la meta' che oggi manca del tutto. Dalla RELAZIONE
  // TECNICA dell'ingegnere vengono i materiali delle superfici,
  // l'aerazione, l'acqua e gli scarichi, che da un disegno non si possono
  // dedurre — e inventarli vorrebbe dire scrivere nel manuale cose non
  // vere. Quello che il documento non dice resta marcato DA COMPLETARE,
  // perche' un buco visibile si chiede al cliente, uno riempito a caso no.
  const leggiLocali = async (file) => {
    setPremisesErrore("");
    setPremisesNota("");
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) {
      setPremisesErrore("File troppo grande (limite 12 MB).");
      return;
    }
    setPremisesBusy(true);
    try {
      const { data: b64, media_type } = await fileInBase64(file);
      const { data, error: err } = await supabase.functions.invoke("clever-responder", {
        body: { file_base64: b64, media_type, tipo: "locali", company_id: company?.id },
      });
      if (err) {
        // supabase-js nasconde il motivo vero dietro "non-2xx status code":
        // il messaggio utile sta nel corpo della risposta.
        let dettaglio = err.message || "Lettura non riuscita";
        try {
          const corpo = await err.context?.json?.();
          if (corpo?.errore) dettaglio = corpo.errore;
        } catch { /* il corpo non c'era */ }
        throw new Error(dettaglio);
      }
      if (data?.errore) throw new Error(data.errore);
      const testo = String(data?.descrizione || "").trim();
      if (!testo) throw new Error("Dal documento non e' stata ricavata nessuna descrizione: scrivila a mano.");
      setPremises(testo);
      const mancanti = Array.isArray(data?.mancanti) ? data.mancanti.filter(Boolean) : [];
      setPremisesNota(mancanti.length
        ? "Testo proposto. Dal documento non risultano: " + mancanti.join(", ") + ". Nel testo sono segnati DA COMPLETARE: chiedili al cliente, poi salva."
        : "Testo proposto. Rileggilo, correggilo dove serve e premi Salva.");
    } catch (e2) {
      setPremisesErrore("Lettura non riuscita: " + (e2?.message || e2));
    } finally {
      setPremisesBusy(false);
    }
  };

  const onLocaliFile = async (e) => {
    const f = e.target.files?.[0] || null;
    await leggiLocali(f);
    e.target.value = "";
  };

  // La planimetria che sta gia' nell'app: quella caricata per il monitoraggio
  // infestanti e' lo stesso disegno. Farla ricaricare sarebbe chiedere due
  // volte la stessa cosa.
  const planimetriaInApp = [...planimetrie]
    .sort((a, b) => String(b.plan_date || "").localeCompare(String(a.plan_date || "")))
    .find((x) => x.attachment_path);

  const leggiDallaPlanimetria = async () => {
    setPremisesErrore("");
    setPremisesNota("");
    if (!planimetriaInApp) return;
    setPremisesBusy(true);
    try {
      const url = await getAttachmentUrl(planimetriaInApp.attachment_path);
      if (!url) throw new Error("La planimetria non e' raggiungibile.");
      const risposta = await fetch(url);
      const blob = await risposta.blob();
      const nome = planimetriaInApp.attachment_path.split("/").pop();
      setPremisesBusy(false);
      await leggiLocali(new File([blob], nome, { type: blob.type || "application/pdf" }));
    } catch (e2) {
      setPremisesErrore("Lettura non riuscita: " + (e2?.message || e2));
      setPremisesBusy(false);
    }
  };

  const onVisuraFile = async (e) => {
    const f = e.target.files?.[0] || null;
    setVisuraErrore("");
    setVisuraLetti([]);
    if (!f) return;
    if (f.size > 12 * 1024 * 1024) {
      setVisuraErrore("File troppo grande (limite 12 MB).");
      e.target.value = "";
      return;
    }
    setVisuraBusy(true);
    try {
      const path = await uploadAttachment(company.id, f);
      setVisuraPath(path);

      let dataVisura = "";
      const letti = [];
      try {
        const { data: b64, media_type } = await fileInBase64(f);
        const { data, error: err } = await supabase.functions.invoke("clever-responder", {
          body: { file_base64: b64, media_type, tipo: "visura", company_id: company?.id },
        });
        if (err) throw new Error(err.message || "Lettura non riuscita");
        if (data?.errore) throw new Error(data.errore);
        const metti = (valore, set, etichetta) => {
          const v = String(valore || "").trim();
          if (!v) return;
          set(v);
          letti.push(etichetta);
        };
        metti(data?.denominazione, setName, "ragione sociale");
        metti(data?.forma_giuridica, setFormaGiuridica, "forma giuridica");
        metti(data?.piva, setPiva, "P.IVA");
        metti(data?.numero_rea, setNumeroRea, "numero REA");
        metti(data?.sede_legale, setSedeLegale, "sede legale");
        metti(data?.sede_operativa, setSedeOperativa, "sede operativa");
        metti(data?.pec, setPec, "PEC");
        metti(data?.codice_ateco, setCodiceAteco, "codice ATECO");
        metti(data?.attivita, setTipologiaAttivita, "tipologia di attività");
        // Dalla visura esce il legale rappresentante, che e' il TITOLARE.
        // Finora finiva nel campo del responsabile dell'autocontrollo, ed e'
        // il motivo per cui i due nomi erano diventati uno solo.
        metti(data?.legale_rappresentante, setOwnerName, "legale rappresentante");
        if (data?.data_visura) { dataVisura = String(data.data_visura); setVisuraData(dataVisura); }
        setVisuraLetti(letti);
        if (letti.length === 0) {
          setVisuraErrore("Il documento è allegato, ma dalla visura non è stato letto nessun campo: compila a mano.");
        }
      } catch (e2) {
        // Il documento è salvato comunque: la lettura è un aiuto, non la
        // condizione per allegare la visura.
        setVisuraErrore("Documento allegato. Lettura automatica non riuscita (" + e2.message + "): compila i campi a mano.");
      }

      const ok = await updateCompany(buildPayload({
        chamber_doc_path: path,
        chamber_doc_date: dataVisura || visuraData || null,
      }));
      if (ok) { setSaved(true); setTimeout(() => setSaved(false), 2500); }
    } catch (err) {
      setVisuraErrore("Errore durante il caricamento: " + err.message);
    } finally {
      setVisuraBusy(false);
      e.target.value = "";
    }
  };

  const apriVisura = async () => {
    if (!visuraPath) return;
    const url = await getAttachmentUrl(visuraPath);
    if (url) window.open(url, "_blank", "noopener");
  };

  const apriManuale = async () => {
    if (!manualPath) return;
    const url = await getAttachmentUrl(manualPath);
    if (url) window.open(url, "_blank", "noopener");
  };

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await updateCompany(buildPayload());
    setBusy(false);
    if (ok) { setSaved(true); setTimeout(() => setSaved(false), 2500); }
  };

  // Quando cambia la data di inizio, la scadenza si ricalcola sempre da sola: +1 anno.
  const handleStartChange = (value) => {
    setSubscriptionStart(value);
    setSubscriptionEnd(addOneYear(value));
  };

  const renewFromToday = async () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const newEnd = addOneYear(todayStr);
    setBusy(true);
    const ok = await updateCompany(buildPayload({
      subscription_start: todayStr,
      subscription_end: newEnd,
      subscription_status: "attivo",
    }));
    setBusy(false);
    if (ok) {
      setSubscriptionStart(todayStr);
      setSubscriptionEnd(newEnd);
      setSubscriptionStatus("attivo");
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    }
  };

  // I due pulsanti che segnavano termini e atto di nomina come accettati sono
  // stati tolti il 24/12/2026: accetta il cliente dalla sua schermata, e il
  // consulente non puo' farlo al posto suo. Le due date restano in anagrafica
  // come storico delle registrazioni precedenti.

  const subStatus = getSubscriptionStatus(company);

  // L'elenco mostrato e il file scaricato nascono dalla stessa funzione:
  // due elenchi separati, col tempo, finirebbero per dire cose diverse.
  // Si legge l'ora dal campo in pagina, non da quella salvata, cosi'
  // l'elenco cambia mentre la si modifica.
  const datiCalendario = {
    azienda: {
      ...(company || {}),
      closing_weekdays: closingWeekdays,
      reminder_hour: Number(reminderHour) || 8,
      reminder_hour_evening: Number(reminderHourEvening) || 20,
    },
    piano: piano.items,
    vasche: vasche.items,
    controlliVasche: controlliVasche.items,
    analisi: analisi.items,
    referti: referti.items,
    manutenzioni: manutenzioni.items,
  };
  const datiPromemoria = elencoPromemoria(datiCalendario);

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2>Configurazione</h2>
          <p className="sub">Dati dell'attività, del consulente HACCP e impostazioni generali.</p>
        </div>
      </div>

      <div className="config-subtabs">
        {(isConsultant
          ? [TAB_ACCESSO, ...SUB_TABS]
          : SUB_TABS.filter((t) => !SUB_TABS_CONSULENTE.has(t.id))
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            className={"config-subtab" + (subTab === t.id ? " active" : "")}
            onClick={() => setSubTab(t.id)}
          >
            <t.icon size={15} /> {t.label}
          </button>
        ))}
      </div>

      {subTab === "cicli" && isConsultant && <CatalogoCicli />}
      {subTab === "cicli-azienda" && isConsultant && <CicliAzienda />}
      {subTab === "attrezzature" && <Attrezzature />}
      {subTab === "sanificanti" && <Sanificanti />}
      {subTab === "pulizie" && <PianoPulizie />}
      {subTab === "preparazione" && (
        <PreparazioneManuale
          onVai={(dove) => {
            // Le sotto-schede si cambiano qui dentro; per le schede vere
            // dell'app serve App, che possiede lo stato della navigazione.
            if (dove.tipo === "sub") { setSubTab(dove.id); window.scrollTo({ top: 0, behavior: "smooth" }); }
            else if (onVai) onVai(dove.id);
          }}
        />
      )}
      {subTab === "dipendenti" && <Dipendenti />}
      {subTab === "accesso" && isConsultant && <AccessoAzienda />}

      {subTab === "generale" && (
        <>
          <form onSubmit={submit} className="config-form">
            <fieldset className="config-group">
              <legend>Attività</legend>

              {/* La visura camerale sta PRIMA dei campi, non in fondo alla
                  pagina: è il documento da cui quei campi si copiano, e
                  chiederla dopo averli battuti a mano non serve a nessuno. */}
              <div style={{ marginBottom: 14, padding: "12px 14px", border: "1px solid #E1E5DF", borderRadius: 10, background: "#F7F9F6" }}>
                <p style={{ margin: 0, fontWeight: 600, display: "flex", alignItems: "center", gap: 8 }}>
                  <FileText size={15} /> Visura camerale
                </p>
                <p className="sub" style={{ marginTop: 4 }}>
                  Ragione sociale, forma giuridica, P.IVA, numero REA, sede e codice ATECO stanno tutti sulla visura. Caricala: l'app legge i campi e li compila qui sotto, tu controlli e salvi. Il documento resta allegato all'azienda.
                </p>

                {visuraPath ? (
                  <p className="sub" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
                    <Paperclip size={14} />
                    <button type="button" className="link-btn" onClick={apriVisura}>
                      {visuraPath.split("/").pop()}
                    </button>
                    <Download size={13} />
                    {visuraData && <span>— visura del {new Date(visuraData).toLocaleDateString("it-IT")}</span>}
                  </p>
                ) : (
                  <p className="sub" style={{ marginTop: 8 }}>Nessuna visura allegata.</p>
                )}

                {isConsultant && (
                  <>
                    <label className="field-label" style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8 }}>
                      <Paperclip size={14} />
                      {visuraBusy ? "Caricamento e lettura in corso…" : (visuraPath ? "Sostituisci la visura (PDF o foto, max 12 MB)" : "Carica la visura (PDF o foto, max 12 MB)")}
                      <input type="file" accept="application/pdf,image/*" disabled={visuraBusy} onChange={onVisuraFile} />
                    </label>
                    <div className="config-grid-2" style={{ marginTop: 8 }}>
                      <label className="field-label">
                        Data della visura
                        <input type="date" value={visuraData} onChange={(e) => setVisuraData(e.target.value)} className="full-input" />
                      </label>
                    </div>
                    <p className="sub" style={{ marginTop: 4 }}>
                      La data serve a sapere se l'anagrafica è ancora attuale: una visura di tre anni fa non dice più chi è il legale rappresentante.
                    </p>
                  </>
                )}

                {visuraLetti.length > 0 && (
                  <p className="sub" style={{ marginTop: 6, color: "#1f6b3a" }}>
                    Letti dalla visura: {visuraLetti.join(", ")}. Controllali e premi Salva.
                  </p>
                )}
                {visuraErrore && (
                  <p className="sub" style={{ marginTop: 6, color: "#a33" }}>{visuraErrore}</p>
                )}
              </div>

              <input type="text" placeholder="Ragione sociale / nome attività" value={name} onChange={(e) => setName(e.target.value)} className="full-input" />
              <input type="email" placeholder="Email del titolare" value={ownerEmail} onChange={(e) => setOwnerEmail(e.target.value)} className="full-input" style={{ marginTop: 10 }} />
              <div className="config-grid-2" style={{ marginTop: 10 }}>
                <input type="text" placeholder="Sede legale (indirizzo completo)" value={sedeLegale} onChange={(e) => setSedeLegale(e.target.value)} className="full-input" />
                <input type="text" placeholder="Sede operativa (se diversa)" value={sedeOperativa} onChange={(e) => setSedeOperativa(e.target.value)} className="full-input" />
              </div>
              <div className="config-grid-2" style={{ marginTop: 10 }}>
                <input type="text" placeholder="P.IVA" value={piva} onChange={(e) => setPiva(e.target.value)} className="full-input" />
                <input type="email" placeholder="PEC" value={pec} onChange={(e) => setPec(e.target.value)} className="full-input" />
              </div>
              <div className="config-grid-2" style={{ marginTop: 10 }}>
                <input type="text" placeholder="Forma giuridica (es. S.R.L., S.N.C., Ditta individuale...)" value={formaGiuridica} onChange={(e) => setFormaGiuridica(e.target.value)} className="full-input" />
                <input type="text" placeholder="Numero REA (es. CT - 346696)" value={numeroRea} onChange={(e) => setNumeroRea(e.target.value)} className="full-input" />
              </div>
              <p className="sub" style={{ marginTop: 6 }}>
                Questi dati, insieme a Sede legale e P.IVA, vengono usati per compilare da soli i documenti di nomina generati automaticamente in Sicurezza sul lavoro.
              </p>
              <div className="config-grid-2" style={{ marginTop: 10 }}>
                <input type="text" placeholder="Codice ATECO" value={codiceAteco} onChange={(e) => setCodiceAteco(e.target.value)} className="full-input" />
                <input type="text" placeholder="Tipologia di attività (es. Ristorazione, Bar...)" value={tipologiaAttivita} onChange={(e) => setTipologiaAttivita(e.target.value)} className="full-input" />
              </div>
              {/* Il lucchetto sta QUI e non piu' sotto: le caselle che
                  seguono — moduli attivi, dotazioni dell'acqua, pesce crudo —
                  decidono che cosa il manuale dichiara e quali registri
                  esistono. Se le cambia il titolare, manuale e app si
                  disallineano e nessuno se ne accorge finche' non arriva un
                  controllo. */}
              {!isConsultant && (
                <p className="sub" style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 14, marginBottom: 2 }}>
                  <Lock size={13} /> Le voci che seguono descrivono com'è fatta l'attività e quali registri sono previsti: le imposta il tuo consulente HACCP insieme al manuale.
                </p>
              )}
              <label className="checkbox-row" style={{ marginTop: 12 }}>
                <input type="checkbox" checked={activeHaccp} disabled={!isConsultant} onChange={(e) => setActiveHaccp(e.target.checked)} />
                Attiva il modulo HACCP (autocontrollo alimentare)
              </label>
              <p className="sub" style={{ marginTop: 4, marginLeft: 26 }}>
                Disattivalo per i clienti che non sono attività alimentari (es. aziende seguite solo per la sicurezza sul lavoro): nel menu resteranno visibili solo Sicurezza sul lavoro e Configurazione. I dati già inseriti restano salvati.
              </p>
              {activeHaccp && (
                <>
                  <label className="checkbox-row" style={{ marginTop: 8 }}>
                    <input type="checkbox" checked={hasWaterTank} disabled={!isConsultant} onChange={(e) => setHasWaterTank(e.target.checked)} />
                    L'attività ha una vasca di accumulo dell'acqua
                  </label>
                  <label className="checkbox-row" style={{ marginTop: 8 }}>
                    <input type="checkbox" checked={hasWaterFilter} disabled={!isConsultant} onChange={(e) => setHasWaterFilter(e.target.checked)} />
                    L'attività ha un impianto di filtrazione o trattamento dell'acqua (addolcitore, osmosi, filtri)
                  </label>
                  <label className="checkbox-row" style={{ marginTop: 8 }}>
                    <input type="checkbox" checked={servesRawFish} disabled={!isConsultant} onChange={(e) => setServesRawFish(e.target.checked)} />
                    L'attività somministra pesce crudo (richiede abbattimento a norma)
                  </label>

                  <div style={{ marginTop: 14, paddingTop: 10, borderTop: "1px dashed #D8DED6" }}>
                    <label className="checkbox-row">
                      <input type="checkbox" checked={activeTraceability} disabled={!isConsultant} onChange={(e) => setActiveTraceability(e.target.checked)} />
                      Attiva Arrivo merci e tracciabilità (ricevimento merci con lettura automatica di bolle e fatture)
                    </label>
                    <label className="checkbox-row" style={{ marginTop: 8 }}>
                      <input type="checkbox" checked={hasBlastChiller} disabled={!isConsultant} onChange={(e) => setHasBlastChiller(e.target.checked)} />
                      L'attività ha un abbattitore (registro abbattimento dei prodotti cotti)
                    </label>
                    <label className="checkbox-row" style={{ marginTop: 8 }}>
                      <input type="checkbox" checked={hasIceMachine} disabled={!isConsultant} onChange={(e) => setHasIceMachine(e.target.checked)} />
                      L'attività ha una macchina del ghiaccio (registro pulizia e sanificazione)
                    </label>
                    <label className="checkbox-row" style={{ marginTop: 8 }}>
                      <input type="checkbox" checked={hasFryer} disabled={!isConsultant} onChange={(e) => setHasFryer(e.target.checked)} />
                      L'attività ha una friggitrice (registro dei cambi olio)
                    </label>
                    <label className="checkbox-row" style={{ marginTop: 8 }}>
                      <input type="checkbox" checked={hasHood} disabled={!isConsultant} onChange={(e) => setHasHood(e.target.checked)} />
                      L'attività ha una cappa aspirante (pulizia delle superfici e dei filtri nel piano pulizie)
                    </label>
                    {/* Il passo avanti dell'art. 18: si accende solo per chi cede ad
                        altre imprese. Chi vende al consumatore finale quell'obbligo
                        non ce l'ha, e una scheda in piu' da ignorare e' un invito a
                        ignorare anche le altre. */}
                    <label className="checkbox-row" style={{ marginTop: 8 }}>
                      <input type="checkbox" checked={sellsToBusinesses} disabled={!isConsultant} onChange={(e) => setSellsToBusinesses(e.target.checked)} />
                      L'attività cede prodotti ad altre imprese — bar, ristoranti, negozi, grossisti (registro delle cessioni)
                    </label>
                    {/* Catering: i due lati del pasto che viaggia. Chi
                        consegna risponde della temperatura fino alla porta
                        del cliente; chi riceve risponde di quello che
                        accetta. Accese, aggiungono al manuale i cicli del
                        trasporto o dell'accettazione — che sono gli unici
                        punti in cui una rottura della catena del freddo o
                        del caldo non si vede guardando il piatto. */}
                    <label className="checkbox-row" style={{ marginTop: 8 }}>
                      <input type="checkbox" checked={cateringEsterno} disabled={!isConsultant} onChange={(e) => setCateringEsterno(e.target.checked)} />
                      L'attività produce pasti e li consegna a terzi — catering, pasti per comunità (ciclo del trasporto e temperature alla consegna)
                    </label>
                    <label className="checkbox-row" style={{ marginTop: 8 }}>
                      <input type="checkbox" checked={pastiProntiEsterni} disabled={!isConsultant} onChange={(e) => setPastiProntiEsterni(e.target.checked)} />
                      L'attività riceve pasti pronti da una ditta esterna e li somministra — casa di riposo, mensa (ciclo dell'accettazione)
                    </label>
                    {/* Questa casella decide la frequenza del tampone di
                        laboratorio. Dove si producono alimenti pronti che
                        favoriscono la crescita di Listeria, l'art. 5 c.2 del
                        Reg. 2073/2005 chiede il campionamento delle aree di
                        lavorazione: una cadenza biennale, la', e' difficile da
                        difendere, e il manuale la dichiarerebbe a vuoto. Per
                        tutti gli altri resta ogni due anni. */}
                    <label className="checkbox-row" style={{ marginTop: 8 }}>
                      <input type="checkbox" checked={rteProduction} disabled={!isConsultant} onChange={(e) => setRteProduction(e.target.checked)} />
                      L'attività produce alimenti pronti al consumo che favoriscono la crescita di Listeria — creme, prodotti farciti, gelati, piatti freddi (tampone di laboratorio ogni anno invece di ogni due)
                    </label>
                    {/* Il giorno di riposo e' una proprieta' dell'azienda, non
                        un evento: chiedere di dichiarare «attivita' chiusa»
                        ogni lunedi' significa chiedere di ricordarsi una cosa
                        che il sistema sa gia', e che dimenticata lascia ogni
                        settimana un buco nel registro e una fila di avvisi il
                        giorno dopo. Si scrive qui una volta. */}
                    {/* Da quando l'azienda e' obbligata a compilare le schede.
                        Prima di questa data la Panoramica non chiede niente e non
                        segnala ritardi: un cliente configurato stamattina trovava
                        tutto il piano pulizie in rosso, e un avviso che dice il
                        falso il primo giorno insegna a ignorare anche gli altri. */}
                    <div style={{ marginTop: 12 }}>
                      <p className="field-label" style={{ margin: "0 0 6px" }}>
                        Inizio delle registrazioni
                      </p>
                      <div className="row-form" style={{ margin: 0, alignItems: "center" }}>
                        <input
                          type="date"
                          value={registrationsStart}
                          disabled={!isConsultant}
                          onChange={(e) => setRegistrationsStart(e.target.value)}
                          className="full-input"
                          style={{ width: 170 }}
                        />
                        {isConsultant && !registrationsStart && (
                          <button type="button" className="link-btn"
                            onClick={() => setRegistrationsStart(new Date().toLocaleDateString("sv-SE"))}>
                            da oggi
                          </button>
                        )}
                        {isConsultant && registrationsStart && (
                          <button type="button" className="link-btn"
                            onClick={() => setRegistrationsStart("")}>
                            non ancora iniziato
                          </button>
                        )}
                      </div>
                      <p className="range-hint">
                        Il giorno da cui l'azienda si impegna a compilare le schede. Finché resta
                        vuoto gli avvisi operativi — temperature del giorno, pulizie in ritardo,
                        giri infestanti — restano sospesi, e la Panoramica mostra il pulsante per
                        dichiarare l'inizio. Da quella data in poi i ritardi si contano da lì.
                      </p>
                    </div>
                    <div style={{ marginTop: 12 }}>
                      <p className="field-label" style={{ margin: "0 0 6px" }}>
                        Giorni di chiusura settimanale
                      </p>
                      <div className="row-form" style={{ margin: 0, flexWrap: "wrap" }}>
                        {GIORNI.map((g) => (
                          <label key={g.n} className="checkbox-row" style={{ marginRight: 12 }}>
                            <input
                              type="checkbox"
                              checked={closingWeekdays.includes(g.n)}
                              disabled={!isConsultant}
                              onChange={(e) => setClosingWeekdays(
                                e.target.checked
                                  ? [...closingWeekdays, g.n]
                                  : closingWeekdays.filter((x) => x !== g.n)
                              )}
                            />
                            {g.nome}
                          </label>
                        ))}
                      </div>
                      <p className="range-hint">
                        In questi giorni l'app non chiede temperature né pulizie e non manda avvisi:
                        l'attività risulta chiusa da sola, e il giorno di riposo compare in coda ai
                        registri a spiegare le righe mancanti. Le chiusure più lunghe — ferie,
                        lavori — si dichiarano al momento dalle schede Temperature o Sanificazione.
                      </p>
                    </div>
                    {hasIceMachine && (
                      <label className="field-label" style={{ marginTop: 8, marginLeft: 26, display: "flex", alignItems: "center", gap: 8, flexDirection: "row" }}>
                        Pulizia e sanificazione ogni
                        <input type="number" min="1" value={iceMachineDays} disabled={!isConsultant} onChange={(e) => setIceMachineDays(e.target.value)} className="full-input" style={{ width: 80 }} />
                        giorni (secondo il manuale del produttore)
                      </label>
                    )}

                    <div style={{ marginTop: 16, paddingTop: 12, borderTop: "1px dashed #D8DED6" }}>
                      <p className="field-label" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <BookOpen size={14} /> Manuale di autocontrollo HACCP
                      </p>
                      <label className="checkbox-row" style={{ marginTop: 6 }}>
                        <input type="radio" name="manual-source" checked={manualSource === "app"} disabled={!isConsultant} onChange={() => setManualSource("app")} />
                        Il manuale viene redatto qui, con i dati dell'azienda presenti nell'app
                      </label>
                      <label className="checkbox-row" style={{ marginTop: 6 }}>
                        <input type="radio" name="manual-source" checked={manualSource === "esterno"} disabled={!isConsultant} onChange={() => setManualSource("esterno")} />
                        L'azienda ha già un proprio manuale: lo carico io a mano
                      </label>

                      {manualSource === "esterno" && (
                        <div style={{ marginTop: 8, marginLeft: 26 }}>
                          {manualPath ? (
                            <p className="sub" style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                              <FileText size={14} />
                              <button type="button" className="link-btn" onClick={apriManuale}>
                                {manualPath.split("/").pop()}
                              </button>
                              <Download size={13} />
                            </p>
                          ) : (
                            <p className="sub">Nessun manuale caricato.</p>
                          )}
                          {isConsultant && (
                            <label className="field-label" style={{ marginTop: 6, display: "flex", alignItems: "center", gap: 8 }}>
                              <Paperclip size={14} />
                              {manualBusy ? "Caricamento in corso…" : (manualPath ? "Sostituisci il file (PDF, max 12 MB)" : "Carica il manuale (PDF, max 12 MB)")}
                              <input type="file" accept="application/pdf,image/*" disabled={manualBusy} onChange={onManualFile} />
                            </label>
                          )}
                          <input
                            type="text"
                            placeholder="Riferimenti del manuale esistente (autore, revisione, data)"
                            value={manualNote}
                            disabled={!isConsultant}
                            onChange={(e) => setManualNote(e.target.value)}
                            className="full-input"
                            style={{ marginTop: 8 }}
                          />
                          {manualError && <p className="file-error" style={{ marginTop: 6 }}>{manualError}</p>}
                        </div>
                      )}

                      <p className="field-label" style={{ marginTop: 14, display: "flex", alignItems: "center", gap: 6 }}>
                        <FileText size={14} /> Come l'azienda tiene le schede di autocontrollo
                      </p>
                      <label className="checkbox-row" style={{ marginTop: 6 }}>
                        <input type="radio" name="records-mode" checked={recordsMode === "app"} disabled={!isConsultant} onChange={() => setRecordsMode("app")} />
                        Nell'app: temperature, sanificazione, arrivo merci e le altre schede si compilano qui
                      </label>
                      <label className="checkbox-row" style={{ marginTop: 6 }}>
                        <input type="radio" name="records-mode" checked={recordsMode === "cartaceo"} disabled={!isConsultant} onChange={() => setRecordsMode("cartaceo")} />
                        Su carta: l'azienda compila le schede stampate e le conserva in sede
                      </label>
                      {/* Il foglio separato serve solo quando il manuale non lo
                          scriviamo noi: se lo genera l'app, la procedura è già
                          dentro al capitolo 10.1 e stamparla a parte
                          significherebbe avere due copie della stessa cosa. */}
                      {recordsMode === "app" && manualSource === "app" && (
                        <p className="sub" style={{ marginTop: 8 }}>
                          La procedura sulla tenuta delle registrazioni su supporto informatico è già scritta
                          dentro il manuale generato dall'app, al capitolo 10. Non serve stamparla a parte.
                        </p>
                      )}
                      {recordsMode === "app" && manualSource === "esterno" && (
                        <div className="reminder-block" style={{ marginTop: 10 }}>
                          <div className="reminder-head">
                            <FileText size={17} color="#2F6F4E" />
                            <div>
                              <h3>Procedura da allegare al manuale dell'azienda</h3>
                              <p className="sub">
                                Il manuale di questa azienda l'ha scritto qualcun altro e non dice niente sulle
                                registrazioni informatiche. Questo foglio lo spiega — come sono tenute, conservate
                                ed esibite, con i riferimenti normativi: si stampa, si firma e si allega al manuale
                                cartaceo esistente.
                              </p>
                            </div>
                          </div>
                          <button
                            type="button" className="btn-primary"
                            onClick={() => scaricaProceduraRegistrazioni(company || {})}
                          >
                            <Download size={16} /> Scarica la procedura (.docx)
                          </button>
                        </div>
                      )}
                      <p className="sub" style={{ marginTop: 6, marginLeft: 26 }}>
                        Questa scelta viene scritta nel manuale: se le registrazioni sono nell'app il manuale lo dichiara, altrimenti rimanda alle schede cartacee allegate. In modalità cartacea le sezioni di registrazione restano comunque disponibili, ma l'azienda non è tenuta a compilarle.
                      </p>
                    </div>
                  </div>
                </>
              )}
              <label className="checkbox-row" style={{ marginTop: 8 }}>
                <input type="checkbox" checked={activeWorkSafety} disabled={!isConsultant} onChange={(e) => setActiveWorkSafety(e.target.checked)} />
                Attiva il modulo Sicurezza sul lavoro (DVR, nomine e attestati — D.Lgs. 81/08)
              </label>
              {activeWorkSafety && (
                <label className="checkbox-row" style={{ marginTop: 8, marginLeft: 26 }}>
                  <input type="checkbox" checked={activeEquipmentChecks} disabled={!isConsultant} onChange={(e) => setActiveEquipmentChecks(e.target.checked)} />
                  Attiva anche il tracciamento attrezzature e verifiche (patentini, messa a terra, manutenzioni)
                </label>
              )}
              {activeWorkSafety && (
                <label className="checkbox-row" style={{ marginTop: 8, marginLeft: 26 }}>
                  <input type="checkbox" checked={activeMedicalSurveillance} disabled={!isConsultant} onChange={(e) => setActiveMedicalSurveillance(e.target.checked)} />
                  Attiva anche la sorveglianza sanitaria (visite mediche periodiche dei dipendenti)
                </label>
              )}
            </fieldset>

            <fieldset className="config-group">
              <legend>Firma del datore di lavoro</legend>
              <ArchivioFirme ambito="azienda" />
            </fieldset>

            <fieldset className="config-group">
              <legend>Descrizione dei locali</legend>
              <p className="sub" style={{ marginTop: 0 }}>
                Il manuale la stampa in testa al paragrafo 5.2, prima dei requisiti dell'Allegato II
                del Reg. CE 852/2004: così il documento descrive quello che c'è, e poi dichiara a
                quali requisiti risponde. Scrivila nello stesso ordine per tutte le aziende:
                ubicazione e accessi, vani con la loro destinazione, pavimenti pareti e soffitti,
                illuminazione e aerazione, acqua e scarichi, servizi igienici e spogliatoi, deposito
                rifiuti, separazione dei percorsi fra crudo e cotto.
              </p>

              {isConsultant && (
                <div style={{ margin: "10px 0", padding: "10px 12px", border: "1px solid #E1E5DF", borderRadius: 10, background: "#F7F9F6" }}>
                  <p className="sub" style={{ margin: 0 }}>
                    Dalla <strong>relazione tecnica</strong> dell'ingegnere si ricavano superfici,
                    aerazione, acqua e scarichi; dalla <strong>planimetria</strong> i vani e la loro
                    destinazione. Puoi caricare l'una, l'altra o tutt'e due: quello che il documento
                    non dice resta scritto «da completare», non viene inventato.
                  </p>
                  <label className="field-label" style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8 }}>
                    <Paperclip size={14} />
                    {premisesBusy ? "Lettura in corso…" : "Carica la relazione tecnica o la planimetria (PDF o foto, max 12 MB)"}
                    <input type="file" accept="application/pdf,image/*" disabled={premisesBusy} onChange={onLocaliFile} />
                  </label>
                  {planimetriaInApp && (
                    <button
                      type="button" className="link-btn" style={{ marginTop: 6 }}
                      disabled={premisesBusy}
                      onClick={leggiDallaPlanimetria}
                    >
                      Usa la planimetria già caricata per gli infestanti
                    </button>
                  )}
                  {premisesNota && <p className="sub" style={{ marginTop: 6, color: "#1f6b3a" }}>{premisesNota}</p>}
                  {premisesErrore && <p className="sub" style={{ marginTop: 6, color: "#a33" }}>{premisesErrore}</p>}
                </div>
              )}

              <textarea
                value={premises}
                onChange={(e) => setPremises(e.target.value)}
                disabled={!isConsultant}
                rows={12}
                className="full-input"
                placeholder={"L'attività è ubicata al piano terra di un edificio in via ...\n\nI locali sono così distribuiti: ...\n\nPavimenti e pareti sono ...\n\nL'aerazione è ...\n\nL'acqua proviene da ...\n\nI servizi igienici ...\n\nI rifiuti ...\n\nI percorsi ..."}
              />
              <p className="sub" style={{ marginTop: 6 }}>
                Lasciandola vuota il manuale stampa il 5.2 come prima, con i soli requisiti generali,
                e la verifica che precede la generazione te lo segnala.
              </p>
            </fieldset>

            <fieldset className="config-group">
              <legend>Titolare e responsabile del sistema HACCP</legend>

              <label className="field-label" style={{ display: "block", marginBottom: 2 }}>
                Titolare / legale rappresentante
              </label>
              <input
                type="text"
                placeholder="Nome e cognome del titolare"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="full-input"
              />
              <p className="sub" style={{ margin: "6px 0 14px" }}>
                È l'Operatore del Settore Alimentare ai sensi del Reg. CE 852/2004: adotta il manuale
                e firma la dichiarazione di adozione. Dalla visura camerale questo campo si compila da
                solo con il legale rappresentante.
              </p>

              <label className="field-label" style={{ display: "block", marginBottom: 2 }}>
                Responsabile del piano di autocontrollo
              </label>
              <input
                type="text"
                placeholder="Nome e cognome del responsabile HACCP"
                value={haccpManager}
                onChange={(e) => setHaccpManager(e.target.value)}
                className="full-input"
              />
              {ownerName.trim() && haccpManager.trim() !== ownerName.trim() && (
                <button
                  type="button" className="link-btn" style={{ marginTop: 6 }}
                  onClick={() => setHaccpManager(ownerName.trim())}
                >
                  È il titolare stesso
                </button>
              )}
              <p className="sub" style={{ marginTop: 6 }}>
                Applica e fa applicare il manuale, verifica le registrazioni e tiene i rapporti con
                l'Autorità competente. Nelle piccole imprese è il titolare stesso; può però essere un
                dipendente, e allora i due nomi sono diversi e il manuale li stampa distinti. Questo
                nome comparirà come scelta rapida nei campi operatore/responsabile delle schede.
              </p>

              {/* Tutto il pezzo della firma è del consulente, non del
                  titolare: la dichiarazione dice «il responsabile MI ha
                  autorizzato», e letta dal responsabile stesso non vuol dire
                  niente. Riguarda inoltre l'autorizzazione ad apporre la sua
                  firma sui documenti, che è esattamente la cosa che non deve
                  poter spuntare da sé. */}
              {isConsultant ? (
                <>
              <label className="checkbox-row" style={{ marginTop: 14, alignItems: "flex-start" }}>
                <input
                  type="checkbox" checked={!!firmaConsensoAl}
                  onChange={(e) => cambiaConsenso(e.target.checked ? new Date().toISOString().slice(0, 10) : "")}
                />
                <span>
                  Il responsabile mi ha autorizzato ad apporre la sua firma sui documenti che l'app
                  genera per questa azienda.
                </span>
              </label>
              {firmaConsensoAl && (
                <div className="row-form" style={{ marginTop: 8 }}>
                  <label className="field-label">
                    Autorizzazione resa il
                    <input type="date" value={firmaConsensoAl} onChange={(e) => setFirmaConsensoAl(e.target.value)} />
                  </label>
                  <input
                    type="text" className="note-input" placeholder="Come è stata resa (a voce, per iscritto, via email…)"
                    value={firmaConsensoNota} onChange={(e) => setFirmaConsensoNota(e.target.value)}
                  />
                </div>
              )}

              <label className="file-drop" htmlFor="firma-haccp-file-input" style={{ marginTop: 12 }}>
                <PenLine size={15} />
                <span>
                  {firmaBusy
                    ? "Elaborazione della firma…"
                    : firmaPath
                      ? "Sostituisci la firma del responsabile"
                      : "Allega la firma del responsabile (foto o immagine)"}
                </span>
                <input
                  id="firma-haccp-file-input" type="file" accept="image/*" hidden
                  onChange={onFirmaFile} disabled={firmaBusy || !company?.id || !firmaConsensoAl}
                />
              </label>
              {firmaErrore && <span className="file-error"><Paperclip size={13} /> {firmaErrore}</span>}
              {firmaAnteprima && (
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 10 }}>
                  <img
                    src={firmaAnteprima} alt="Firma del responsabile HACCP"
                    style={{ height: 58, background: "#FFFFFF", border: "1px solid #D8E0DA", borderRadius: 6, padding: "4px 10px" }}
                  />
                  <button type="button" className="icon-btn" onClick={togliFirma} aria-label="Togli la firma" title="Togli la firma">
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
              <p className="sub" style={{ marginTop: 6 }}>
                Il responsabile firma a penna su un foglio bianco e ne scatta una foto: l'app isola il
                tratto, rende trasparente la carta e tiene solo la firma. Da quel momento il manuale
                generato esce già firmato, in calce alla dichiarazione di adozione, con l'indicazione
                della data in cui l'autorizzazione è stata resa. Senza la dichiarazione qui sopra la
                firma non si carica e non viene apposta.
              </p>
                </>
              ) : (
                <p className="sub" style={{ display: "flex", alignItems: "flex-start", gap: 6, marginTop: 14 }}>
                  <Lock size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    La firma del responsabile sui documenti generati dall'app è gestita dal tuo
                    consulente HACCP, previa tua autorizzazione.
                  </span>
                </p>
              )}
            </fieldset>

            <fieldset className="config-group">
              <legend>Fornitore del servizio (consulente HACCP)</legend>
              <input type="text" placeholder="Nome e cognome" value={consultantName} onChange={(e) => setConsultantName(e.target.value)} className="full-input" />
              <input type="email" placeholder="Email" value={consultantEmail} onChange={(e) => setConsultantEmail(e.target.value)} className="full-input" style={{ marginTop: 10 }} />
            </fieldset>

            <fieldset className="config-group">
              <legend>Abbonamento</legend>

              {subStatus && (
                <div style={{ marginBottom: 12 }}>
                  <span className={"pill " + pillClassFor(subStatus.state)}>{subStatus.label}</span>
                </div>
              )}

              {!canManageSubscription && (
                <p className="sub" style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 12 }}>
                  <Lock size={13} /> Questa sezione può essere modificata solo dal tuo consulente HACCP.
                </p>
              )}

              <div className="config-grid-2">
                <label className="field-label">
                  Inizio abbonamento
                  <input
                    type="date"
                    value={subscriptionStart}
                    onChange={(e) => handleStartChange(e.target.value)}
                    className="full-input"
                    disabled={!canManageSubscription}
                  />
                </label>
                <label className="field-label">
                  Scadenza abbonamento (calcolata: +1 anno)
                  <input
                    type="date"
                    value={subscriptionEnd}
                    className="full-input computed-field"
                    disabled
                    readOnly
                  />
                </label>
              </div>
              <div className="config-grid-2" style={{ marginTop: 10 }}>
                <label className="field-label">
                  Importo (€)
                  <input
                    type="number" step="0.01" min="0"
                    value={subscriptionAmount}
                    onChange={(e) => setSubscriptionAmount(e.target.value)}
                    className="full-input"
                    disabled={!canManageSubscription}
                  />
                </label>
                <label className="field-label">
                  Stato
                  <select
                    value={subscriptionStatus}
                    onChange={(e) => setSubscriptionStatus(e.target.value)}
                    className="full-input"
                    disabled={!canManageSubscription}
                  >
                    <option value="attivo">Attivo</option>
                    <option value="scaduto">Scaduto</option>
                    <option value="sospeso">Sospeso</option>
                  </select>
                </label>
              </div>
              <textarea
                placeholder="Note (es. modalità di pagamento, riferimento fattura...)"
                value={subscriptionNote}
                onChange={(e) => setSubscriptionNote(e.target.value)}
                className="full-input"
                style={{ marginTop: 10, minHeight: 70 }}
                disabled={!canManageSubscription}
              />

              {canManageSubscription && (
                <>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={renewFromToday}
                    disabled={busy}
                    style={{ marginTop: 12 }}
                  >
                    <RefreshCw size={15} /> Rinnova da oggi (+1 anno)
                  </button>
                  <p className="sub" style={{ marginTop: 6 }}>
                    Imposta l'inizio a oggi, calcola la scadenza tra 12 mesi e riporta lo stato su Attivo — salva subito.
                  </p>
                </>
              )}
            </fieldset>

            <fieldset className="config-group">
              <legend>Documenti legali</legend>

              <p className="sub" style={{ marginBottom: 10 }}>
                L'atto di nomina a Responsabile del trattamento e le condizioni di servizio
                vengono accettati dal titolare dell'azienda dalla schermata che compare al primo
                accesso dopo la pubblicazione di una nuova versione. Qui si vede che cosa è stato
                accettato, quando e da chi.
              </p>

              <DocumentiLegali company={company} />

              {(tosAcceptedAt || dpaSignedAt) && (
                <p className="sub" style={{ marginTop: 12 }}>
                  Registrazioni precedenti, annotate dal consulente:
                  {tosAcceptedAt ? ` termini di servizio ${new Date(tosAcceptedAt).toLocaleDateString("it-IT")}` : ""}
                  {tosAcceptedAt && dpaSignedAt ? "," : ""}
                  {dpaSignedAt ? ` atto di nomina ${new Date(dpaSignedAt).toLocaleDateString("it-IT")}` : ""}.
                  Restano come storico e vengono sostituite dall'accettazione del cliente.
                </p>
              )}
            </fieldset>

            <button type="submit" className="btn-primary" disabled={busy} style={{ alignSelf: "flex-start" }}>
              <CheckCircle2 size={16} /> Salva configurazione
            </button>
            {saved && <span className="saved-note"><CheckCircle2 size={13} /> Salvato</span>}
            {!saved && error && <p className="login-error" style={{ marginTop: 4 }}>Errore nel salvataggio: {error}</p>}
          </form>

          <div className="reminder-block">
            <div className="reminder-head">
              <CalendarClock size={17} color="#2F6F4E" />
              <div>
                <h3>Promemoria compilazione sul telefono</h3>
                <p className="sub">Scarica il file e aprilo con l'app Calendario del telefono (Google, Apple o Outlook). Il calendario avvisa da solo, anche ad app chiusa — non serve un server.</p>
              </div>
            </div>
            <div className="config-grid-2" style={{ marginBottom: 8 }}>
              <label className="field-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                Avviso del mattino
                <input
                  type="number" min="0" max="23" value={reminderHour} disabled={!isConsultant}
                  onChange={(e) => setReminderHour(e.target.value)}
                  className="full-input" style={{ width: 80 }}
                />
              </label>
              <label className="field-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                Avviso della sera
                <input
                  type="number" min="0" max="23" value={reminderHourEvening} disabled={!isConsultant}
                  onChange={(e) => setReminderHourEvening(e.target.value)}
                  className="full-input" style={{ width: 80 }}
                />
              </label>
            </div>
            <p className="sub" style={{ marginTop: 0, marginBottom: 8 }}>
              Due fasce, perche' i controlli non si fanno tutti alla stessa ora: al mattino la
              lettura delle temperature, il giro degli infestanti e le scadenze programmate; alla
              sera le pulizie, che si registrano a fine turno. Si salvano con la configurazione.
            </p>
            <ul className="reminder-list">
              {datiPromemoria.map((ev) => (
                <li key={ev.key}>{ev.quando} — {ev.titolo}</li>
              ))}
            </ul>
            <button type="button" className="btn-primary" onClick={() => downloadReminderICS(datiCalendario)}>
              <Download size={16} /> Scarica promemoria (.ics)
            </button>
            <AvvisiPush />
            <p className="range-hint">
              Gli avvisi nascono dai dati di questa azienda: la periodicità del giro infestanti, le
              fasce del piano di pulizia, le vasche, il piano analitico e le manutenzioni già
              programmate. Nei giorni di chiusura non suona nulla. Se cambi una frequenza, riscarica
              il file e sostituisci il precedente.
            </p>
          </div>

          <div className="reminder-block">
            <div className="reminder-head">
              <Printer size={17} color="#2F6F4E" />
              <div>
                <h3>Formato dell'etichetta</h3>
                <p className="sub">La misura del rotolo montato sulla stampante dell'azienda. I cartellini di abbattimento, congelamento e bonifica nascono di questa dimensione.</p>
              </div>
            </div>
            <div className="config-grid-2" style={{ marginBottom: 8 }}>
              <label className="field-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                Larghezza (mm)
                <input
                  type="number" min="10" max="120" value={labelWidth} disabled={!isConsultant}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setLabelWidth(e.target.value)}
                  className="full-input" style={{ width: 90 }}
                />
              </label>
              <label className="field-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                Altezza (mm)
                <input
                  type="number" min="10" max="200" value={labelHeight} disabled={!isConsultant}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setLabelHeight(e.target.value)}
                  className="full-input" style={{ width: 90 }}
                />
              </label>
            </div>
            <p className="sub" style={{ marginTop: 0 }}>
              Si legge sulla confezione del rotolo: 50 x 30 e 62 x 29 sono le misure piu' comuni.
              Se non corrisponde, il browser riscala il cartellino e l'etichetta esce tagliata o
              piccola in mezzo alla carta. Vale per i cartellini di abbattimento, congelamento,
              bonifica e per il cartellino interno delle preparazioni. Si salva con la
              configurazione.
            </p>

            <h4 style={{ margin: "14px 0 2px" }}>Etichetta di vendita</h4>
            <div className="config-grid-2" style={{ marginBottom: 8 }}>
              <label className="field-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                Larghezza (mm)
                <input
                  type="number" min="10" max="120" value={labelSaleWidth} disabled={!isConsultant}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setLabelSaleWidth(e.target.value)}
                  placeholder="non impostato"
                  className="full-input" style={{ width: 130 }}
                />
              </label>
              <label className="field-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                Altezza (mm)
                <input
                  type="number" min="10" max="200" value={labelSaleHeight} disabled={!isConsultant}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setLabelSaleHeight(e.target.value)}
                  placeholder="non impostato"
                  className="full-input" style={{ width: 130 }}
                />
              </label>
            </div>
            <p className="sub" style={{ marginTop: 0 }}>
              E' il rotolo, piu' grande, su cui si stampa l'etichetta del prodotto destinato alla
              vendita, quella con ingredienti e allergeni. Il Reg. UE 1169/2011 impone un'altezza
              minima dei caratteri, quindi il testo non si puo' rimpicciolire a piacere: se non ci
              sta, l'app lo dice invece di stampare un'etichetta fuori norma. Un 50 x 80 in
              verticale regge una lista ingredienti normale. Lasciando i campi vuoti l'etichetta di
              vendita resta su foglio, come prima.
            </p>

            <h4 style={{ margin: "14px 0 2px" }}>Durate di conservazione</h4>
            <div className="config-grid-2" style={{ marginBottom: 8 }}>
              <label className="field-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                Cotti raffreddati (giorni)
                <input
                  type="number" min="1" max="10" value={cookedShelfLife} disabled={!isConsultant}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setCookedShelfLife(e.target.value)}
                  placeholder="non dichiarata"
                  className="full-input" style={{ width: 130 }}
                />
              </label>
              <label className="field-label" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                Congelati in azienda (mesi)
                <input
                  type="number" min="1" max="24" value={frozenShelfLife} disabled={!isConsultant}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setFrozenShelfLife(e.target.value)}
                  placeholder="non dichiarata"
                  className="full-input" style={{ width: 130 }}
                />
              </label>
            </div>
            {isConsultant && (
              /* I valori di riferimento, come suggerimento e non come
                 predefinito: la durata la stabilisce l'OSA nel suo manuale, e
                 scriverla d'ufficio su tutte le aziende vorrebbe dire
                 decidere al posto suo. Qui si propone, con la fonte accanto,
                 e si riempie con un clic. */
              <p className="sub" style={{ margin: "0 0 8px" }}>
                Valori di riferimento per la ristorazione: <strong>3 giorni</strong> a 0/+3 °C per
                le preparazioni cotte e raffreddate rapidamente (Arrêté 21/12/2009, All. IV;
                Cold Food Storage Chart USDA-FSIS) e <strong>3 mesi</strong> a −18 °C come termine
                prudenziale per i congelati in azienda, dove le fonti danno da 2 a 12 mesi secondo
                il prodotto.{" "}
                <button type="button" className="link-btn"
                  onClick={() => { setCookedShelfLife("3"); setFrozenShelfLife("3"); }}>
                  Usa questi valori
                </button>
              </p>
            )}
            {(Number(cookedShelfLife) > 3 || Number(frozenShelfLife) > 6) && (
              /* Un termine piu' lungo del riferimento non e' vietato: e'
                 ammesso se l'operatore lo sostiene con studi di durabilita'
                 (art. 3 e All. II del Reg. CE 2073/2005). Ma deve saperlo,
                 perche' e' lui che in ispezione deve tirarli fuori. */
              <p className="sub" style={{ margin: "0 0 8px", color: "#8A5A00" }}>
                <AlertTriangle size={13} />{" "}
                {Number(cookedShelfLife) > 3 && `${cookedShelfLife} giorni superano il riferimento di 3 per i cotti raffreddati. `}
                {Number(frozenShelfLife) > 6 && `${frozenShelfLife} mesi superano i 6 che l'azienda regge senza studi: le fonti arrivano a 12 solo per il pollame intero. `}
                Un termine più lungo è ammesso solo se sostenuto da studi di durabilità documentati
                (art. 3 e All. II del Reg. CE 2073/2005), da conservare insieme al manuale: il
                manuale lo dichiara, e in ispezione vanno esibiti.
              </p>
            )}
            <p className="sub" style={{ marginTop: 0 }}>
              Quanto si tiene un prodotto lavorato in azienda, come l'operatore l'ha stabilito nel
              manuale di autocontrollo. Serve ai cartellini: scritta la durata, l'etichetta stampa
              la data vera («Consumare entro il 25/11/2026») invece di rimandare al manuale, che in
              cella nessuno ha in mano. Lasciando i campi vuoti il cartellino rimanda al manuale
              come prima: una scadenza non dichiarata non si inventa.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
