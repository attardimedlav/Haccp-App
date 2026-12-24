import React, { useState } from "react";
import { Thermometer, SprayCan, Bug, ChevronRight, ChevronDown, LogOut, ShieldCheck, ShieldAlert, GraduationCap, Package, Building2, Settings, Printer, ClipboardX, Droplet, Users, ArrowLeftCircle, FolderOpen, Snowflake, HardHat, FileText, Paperclip, Award, Wrench, Stethoscope, Network, UtensilsCrossed, GlassWater, Menu, X, Filter, FlaskConical, ChefHat, Flame, Truck, Send, BookOpen, LayoutDashboard, Layers , PenLine, ClipboardCheck , HeartPulse, Info} from "lucide-react";
import { AuthProvider, useAuth } from "./AuthContext";
import { useTable, EVENTO_SCRITTURA } from "./hooks/useTable";
import Login from "./Login";
import ResetPassword from "./ResetPassword";
import Dashboard from "./modules/Dashboard";
import Temperature from "./modules/Temperature";
import AbbattimentoPesce from "./modules/AbbattimentoPesce";
import MacchinaGhiaccio from "./modules/MacchinaGhiaccio";
import Preparazioni from "./modules/Preparazioni";
import SicurezzaLavoro from "./modules/SicurezzaLavoro";
import Sanificazione from "./modules/Sanificazione";
import Infestanti from "./modules/Infestanti";
import Allergeni from "./modules/Allergeni";
import Formazione from "./modules/Formazione";
import Tracciabilita from "./modules/Tracciabilita";
import RegistrazioneSanitaria from "./modules/RegistrazioneSanitaria";
import Configurazione from "./modules/Configurazione";
import PrintHeader from "./PrintHeader";
import RicercaDocumenti from "./RicercaDocumenti";
import NonConformita from "./modules/NonConformita";
import Cessioni from "./modules/Cessioni";
import VerificaPulizia from "./modules/VerificaPulizia";
import AcquePotabili from "./modules/AcquePotabili";
import MieiClienti from "./modules/MieiClienti";
import Documenti from "./modules/Documenti";
import OlioFrittura from "./modules/OlioFrittura";
import Fornitori from "./modules/Fornitori";
import ManualeHaccp from "./modules/ManualeHaccp";
import ArchivioFirme from "./modules/ArchivioFirme";
import Manutenzione from "./modules/Manutenzione";
import AcquaFiltrata from "./modules/AcquaFiltrata";
import ControlliAnalitici from "./modules/ControlliAnalitici";
import AccettazioneLegale, { useDocumentiDaAccettare, aziendaLegale } from "./modules/AccettazioneLegale";
import { getSubscriptionStatus, isSubscriptionBlocked, getBannerTier } from "./subscriptionStatus";

const MAIN_TABS = [
  // Registri di ogni giorno
  { id: "temperature", label: "Temperature", icon: Thermometer },
  { id: "sanificazione", label: "Sanificazione", icon: SprayCan },
  { id: "tracciabilita", label: "Arrivo merci e tracciabilità", icon: Package },
  { id: "abbattimento", label: "Abbattimento", icon: Snowflake },
  { id: "ghiaccio", label: "Macchina del ghiaccio", icon: GlassWater },
  // Controlli periodici
  { id: "infestanti", label: "Monitoraggio infestanti", icon: Bug },
  { id: "acquepotabili", label: "Acque potabili", icon: Droplet },
  { id: "acquafiltrata", label: "Acqua filtrata", icon: Filter },
  // La verifica rapida sta accanto ai controlli analitici perche' e' il loro
  // primo livello: il test sui residui proteici precede il tampone di
  // laboratorio e ne condivide la scadenza.
  { id: "verificapulizia", label: "Verifica rapida pulizia", icon: ClipboardCheck },
  { id: "controllianalitici", label: "Controlli analitici", icon: FlaskConical },
  { id: "manutenzione", label: "Manutenzione", icon: Wrench },
  { id: "preparazioni", label: "Preparazioni ed etichette", icon: ChefHat },
  { id: "oliofrittura", label: "Olio di frittura", icon: Flame },
  // Solo quando succede qualcosa
  // Il passo avanti dell'art. 18: dove e' uscito il prodotto. Si accende
  // solo per chi cede ad altre imprese — un panificio che consegna ai bar, una
  // pasticceria che fornisce altri locali, un grossista. Chi vende solo al
  // consumatore finale non ha questo obbligo e non deve vedersi la scheda.
  { id: "cessioni", label: "Cessioni ad altre imprese", icon: Send },
  { id: "nonconformita", label: "Non conformità", icon: ClipboardX },
];

const STATIC_TABS = [
  { id: "manuale", label: "Manuale di autocontrollo", icon: BookOpen },
  { id: "registrazione", label: "Registrazione sanitaria", icon: Building2 },
  { id: "fornitori", label: "Fornitori", icon: Truck },
  { id: "allergeni", label: "Menu e allergeni", icon: ShieldAlert },
  { id: "formazione", label: "Formazione", icon: GraduationCap },
  { id: "documenti", label: "Documenti", icon: FolderOpen },
];

// Il menu è diviso in quattro blocchi, nell'ordine in cui l'azienda li
// incontra: prima quello che si prepara una volta (anagrafica, fornitori,
// allergeni, attestati, documenti), poi i registri di ogni giorno, poi i
// controlli periodici, infine le non conformità, che si aprono solo quando
// succede qualcosa.
// Abbattimento e macchina del ghiaccio stanno SOLO fra i controlli periodici
// (vedi PERIODICI qui sotto). Erano rimasti anche qui, e il risultato era che
// comparivano due volte nel menu, una per sezione: l'OSA vedeva due voci
// identiche e non sapeva quale aprire.
const QUOTIDIANI = new Set(["temperature", "sanificazione", "tracciabilita"]);
// Preparazioni ed etichette e Olio di frittura stanno qui e non fra i
// quotidiani: non si compilano ogni giorno ma quando si produce un lotto
// o quando si controlla la friggitrice, e in "Ogni giorno" facevano
// sembrare incompleta una giornata che era in regola.
// Abbattimento e macchina del ghiaccio non sono registrazioni quotidiane:
// l'abbattimento si registra quando si abbatte, e la macchina del ghiaccio ha
// cadenze proprie. Tenerli sotto "Ogni giorno" faceva credere all'OSA di avere
// un arretrato tutte le sere.
const PERIODICI = new Set(["infestanti", "acquepotabili", "acquafiltrata", "verificapulizia", "controllianalitici", "manutenzione", "preparazioni", "oliofrittura", "abbattimento", "ghiaccio"]);
const EVENTI = new Set(["cessioni", "nonconformita"]);

// Le voci della tendina "Sicurezza sul lavoro".
//
// Dal 19/11/2026 la sezione si governa tutta da qui: una voce, una pagina,
// una cosa sola da fare. Prima ogni pagina aveva dentro di sé una seconda
// riga di schede, che sul telefono usciva tagliata e costringeva a
// trascinarla di lato per trovare quello che serviva — e chi non conosce
// la materia non sapeva nemmeno che cosa cercare.
//
// L'ordine è quello in cui il fascicolo si compone e in cui un'ispezione
// lo sfoglia: chi comanda, il documento di valutazione, le figure una per
// una con la loro nomina, quello che si è fatto verso i lavoratori, la
// sorveglianza sanitaria, le attrezzature, il quadro finale.
const WORK_SAFETY_SUB_ITEMS = [
  { id: "fascicolo", label: "Fascicolo", icon: FolderOpen },
  { id: "organigramma", label: "Organigramma", icon: Network },
  { id: "dvr", label: "DVR", icon: FileText },
  { id: "rspp", label: "RSPP e nomina", icon: ShieldCheck },
  { id: "rls", label: "RLS e nomina", icon: Users },
  { id: "primosoccorso", label: "Primo soccorso e nomine", icon: HeartPulse },
  { id: "antincendio", label: "Antincendio e nomine", icon: Flame },
  { id: "preposti", label: "Preposti e nomina", icon: HardHat },
  { id: "informazione", label: "Informazione dei lavoratori", icon: Info },
  { id: "formazionelav", label: "Formazione dei lavoratori", icon: GraduationCap },
  { id: "addestramento", label: "Addestramento", icon: Wrench },
  { id: "dpi", label: "Consegna dei DPI", icon: ShieldAlert },
  { id: "visitemediche", label: "Sorveglianza sanitaria", icon: Stethoscope, requires: "active_medical_surveillance" },
  { id: "attrezzature", label: "Attrezzature e verifiche periodiche", icon: Wrench, requires: "active_equipment_checks" },
  { id: "allegati", label: "Altri allegati e verbali", icon: Paperclip },
  { id: "nomine", label: "Quadro degli attestati", icon: Award },
  // I corsi li organizza il consulente: li progetta, mette il docente e
  // firma gli attestati. Prima la voce viveva solo dentro la riga di
  // sotto-schede; tolta quella, senza questa riga non si raggiungeva piu'.
  { id: "corsi", label: "Corsi", icon: GraduationCap, soloConsulente: true },
  { id: "conformita", label: "Conformità", icon: ShieldCheck },
];

const TABS = [
  { id: "dashboard", label: "Panoramica", icon: ChevronRight },
  ...STATIC_TABS,
  ...MAIN_TABS,
  { id: "sicurezzalavoro", label: "Sicurezza sul lavoro", icon: HardHat },
];

// Tutte le schede che fanno parte del modulo HACCP (autocontrollo alimentare):
// quando il modulo è disattivato per un'azienda, nessuna di queste è raggiungibile.
const HACCP_TAB_IDS = new Set([...MAIN_TABS, ...STATIC_TABS].map((t) => t.id));

const SETTINGS_TAB = { id: "config", label: "Configurazione", icon: Settings };

const RSPP_ROLES = ["RSPP Datore di Lavoro", "RSPP Esterno"];

// Riga in cima a ogni scheda con il responsabile della materia a cui la
// scheda appartiene: il Responsabile HACCP sulle schede di autocontrollo,
// l'RSPP su quelle di sicurezza sul lavoro. È il riferimento che serve avere
// sott'occhio mentre si compila.
//
// Prima mostrava sempre l'RSPP, anche sui registri HACCP, dove non c'entra
// nulla: finiva così anche sulle stampe di autocontrollo. Ora la riga non
// compare mai in stampa (vedi @media print in styles.css); sul foglio il
// nominativo lo porta l'intestazione di stampa, con l'etichetta giusta.
function ResponsabileLine({ tab, showHaccp, rsppNames, haccpManager, activeWorkSafety }) {
  if (tab === "sicurezzalavoro") {
    if (!activeWorkSafety) return null;
    return (
      <div className="rspp-line">
        <ShieldCheck size={14} color="#2F6F4E" />
        <span className="rspp-label">RSPP</span>
        {rsppNames
          ? <span className="rspp-name">{rsppNames}</span>
          : <span className="rspp-missing">non ancora nominato</span>}
      </div>
    );
  }

  // In Panoramica, che ora raccoglie tutti i moduli, il responsabile HACCP si
  // mostra solo quando l'azienda è seguita per il solo autocontrollo: dove ci
  // sono entrambi i moduli non avrebbe senso indicare uno dei due.
  const panoramicaSoloHaccp = tab === "dashboard" && showHaccp && !activeWorkSafety;
  if (panoramicaSoloHaccp || (showHaccp && HACCP_TAB_IDS.has(tab))) {
    return (
      <div className="rspp-line">
        <ShieldCheck size={14} color="#2F6F4E" />
        <span className="rspp-label">Responsabile HACCP</span>
        {haccpManager
          ? <span className="rspp-name">{haccpManager}</span>
          : <span className="rspp-missing">non ancora indicato in Configurazione</span>}
      </div>
    );
  }

  return null;
}

function Shell() {
  const { company, signOut, homeCompanyId, homeCompanyName, homeCompanySede, consultantCompanies, extraCompanies, switchCompany, soloLettura } = useAuth();
  const hasMultipleClients = consultantCompanies.length > 0;

  // Gli stabilimenti di questa utenza cliente: la sua azienda piu' quelle
  // concesse. Una societa' con laboratorio e punto vendita ha due aziende in
  // Cardine, perche' hanno due registrazioni sanitarie, ma un solo OSA.
  const aziendeCliente = homeCompanyId
    ? [{ id: homeCompanyId, name: homeCompanyName || "La mia azienda", sede_operativa: homeCompanySede }, ...(extraCompanies || [])]
    : [];
  // L'elenco contiene SEMPRE l'azienda aperta: una tendina che mostra un
  // valore diverso da quello attivo e' la trappola gia' pagata sull'RSPP.
  const opzioniAzienda = aziendeCliente.some((x) => x.id === company?.id)
    ? aziendeCliente
    : [...aziendeCliente, { id: company?.id, name: company?.name, sede_operativa: company?.sede_operativa }].filter((x) => x.id);
  // Nella tendina conta l'indirizzo: la ragione sociale e' identica.
  const etichettaAzienda = (x) => x?.sede_operativa || x?.name || "Azienda";
  const piuStabilimenti = !hasMultipleClients && opzioniAzienda.length > 1;

  // La fascia «come consulente» vale solo per il consulente. Senza questa
  // condizione, un cliente che passa al proprio secondo stabilimento se la
  // vedrebbe comparire, e direbbe una cosa falsa.
  const isViewingClient = hasMultipleClients && homeCompanyId && company && company.id !== homeCompanyId;
  const [tab, setTab] = useState("dashboard");
  // Quale sotto-scheda di Configurazione aprire: serve ai rimandi, come quello
  // dall'organigramma all'anagrafica del personale.
  const [configSubTab, setConfigSubTab] = useState("generale");
  const vaiAConfig = (sub) => { setConfigSubTab(sub); setTab("config"); };
  // Entrando in "Sicurezza sul lavoro" si apre il fascicolo: e' il colpo
  // d'occhio da cui si capisce cosa manca, e da li' si va nella scheda giusta.
  const [workSafetySubTab, setWorkSafetySubTab] = useState("fascicolo");
  const [workSafetyExpanded, setWorkSafetyExpanded] = useState(false);
  // L'autocontrollo alimentare sta in un gruppo a fisarmonica come la sicurezza
  // sul lavoro: la barra ha ormai troppe voci per tenerle tutte aperte insieme.
  const [haccpExpanded, setHaccpExpanded] = useState(false);
  // Solo sul telefono: menu laterale aperto o chiuso.
  const [menuOpen, setMenuOpen] = useState(false);

  // Di default il modulo HACCP è attivo: lo consideriamo spento solo se è stato
  // esplicitamente disattivato in Configurazione (valore false), non se la
  // colonna è semplicemente vuota/non ancora impostata.
  const showHaccp = company?.active_haccp !== false;

  // Lette qui e non dentro ResponsabileLine perché lo stesso nominativo serve
  // in due posti: la riga a schermo e l'intestazione di stampa.
  const { items: employees, reload: reloadEmployees } = useTable("employees", company?.id);
  const { items: appointments, reload: reloadAppointments } = useTable("work_safety_appointments", company?.id);

  // Queste due copie servono alla riga del RSPP e all'intestazione di stampa, e
  // vivono per tutta la sessione: senza riascoltare le scritture resterebbero
  // ferme a com'erano quando si e' aperta l'azienda.
  React.useEffect(() => {
    const suScrittura = (e) => {
      const tabella = e?.detail?.tableName;
      if (tabella === "employees") reloadEmployees();
      if (tabella === "work_safety_appointments") reloadAppointments();
    };
    window.addEventListener(EVENTO_SCRITTURA, suScrittura);
    return () => window.removeEventListener(EVENTO_SCRITTURA, suScrittura);
  }, [reloadEmployees, reloadAppointments]);
  const rsppNames = [...new Set([
    ...appointments.filter((a) => RSPP_ROLES.includes(a.role)).map((a) => (a.person_name || "").trim()),
    ...employees.filter((e) => RSPP_ROLES.includes(e.security_role)).map((e) => `${e.first_name} ${e.last_name}`.trim()),
  ])].filter(Boolean).join(", ");
  const haccpManager = (company?.haccp_manager || "").trim();
  // Moduli che si accendono da Configurazione. L'abbattimento vale sia per il
  // pesce crudo sia per i prodotti cotti; la tracciabilita' e' accesa salvo
  // spegnimento esplicito.
  const showAbbattimento = !!(company?.serves_raw_fish || company?.has_blast_chiller);
  const showTracciabilita = company?.active_traceability !== false;
  const showGhiaccio = !!company?.has_ice_machine;
  const showOlio = !!company?.has_fryer;
  const showCessioni = !!company?.sells_to_businesses;
  // L'acqua filtrata compare solo se l'azienda ha un impianto di trattamento:
  // si accende da Configurazione, come gli altri moduli opzionali.
  const showAcquaFiltrata = !!company?.has_water_filter;
  const visibleMainTabs = MAIN_TABS.filter((t) =>
    (t.id !== "abbattimento" || showAbbattimento) &&
    ((t.id !== "tracciabilita" && t.id !== "preparazioni") || showTracciabilita) &&
    (t.id !== "ghiaccio" || showGhiaccio) &&
    (t.id !== "oliofrittura" || showOlio) &&
    (t.id !== "cessioni" || showCessioni) &&
    (t.id !== "acquafiltrata" || showAcquaFiltrata)
  );
  const gruppiMenu = [
    { titolo: "Anagrafica e documenti", voci: STATIC_TABS },
    { titolo: "Ogni giorno", voci: visibleMainTabs.filter((t) => QUOTIDIANI.has(t.id)) },
    { titolo: "Controlli periodici", voci: visibleMainTabs.filter((t) => PERIODICI.has(t.id)) },
    { titolo: "Quando serve", voci: visibleMainTabs.filter((t) => EVENTI.has(t.id)) },
  ];
  const visibleWorkSafetyItems = WORK_SAFETY_SUB_ITEMS
    .filter((t) => !t.requires || company?.[t.requires])
    .filter((t) => !t.soloConsulente || hasMultipleClients);
  const haccpTabAttivo = HACCP_TAB_IDS.has(tab);

  React.useEffect(() => {
    if ((tab === "abbattimento" && !showAbbattimento) || ((tab === "tracciabilita" || tab === "preparazioni") && !showTracciabilita) || (tab === "ghiaccio" && !showGhiaccio) || (tab === "oliofrittura" && !showOlio) || (tab === "acquafiltrata" && !showAcquaFiltrata)) {
      setTab("dashboard");
    }
    if (tab === "sicurezzalavoro" && !company?.active_work_safety) {
      setTab("dashboard");
    }
    if (HACCP_TAB_IDS.has(tab) && !showHaccp) {
      setTab("dashboard");
    }
    if (workSafetySubTab === "attrezzature" && !company?.active_equipment_checks) {
      setWorkSafetySubTab("dvr");
    }
    if (workSafetySubTab === "visitemediche" && !company?.active_medical_surveillance) {
      setWorkSafetySubTab("dvr");
    }
  }, [showAbbattimento, showTracciabilita, showGhiaccio, showAcquaFiltrata, company?.active_work_safety, company?.active_equipment_checks, company?.active_medical_surveillance, showHaccp, tab, workSafetySubTab]);

  const openWorkSafety = (subTabId) => {
    setTab("sicurezzalavoro");
    setWorkSafetySubTab(subTabId);
    setWorkSafetyExpanded(true);
  };

  const subStatus = getSubscriptionStatus(company);
  const showSubBanner = subStatus?.state === "in_scadenza" && company.id === homeCompanyId;
  const bannerTier = showSubBanner ? getBannerTier(subStatus.diffDays) : null;
  const bannerClass = {
    notice: "subscription-banner",
    warning: "subscription-banner-warning",
    urgent: "subscription-banner-urgent",
    critical: "subscription-banner-critical",
  }[bannerTier] || "subscription-banner";
  const bannerWhen = showSubBanner
    ? (subStatus.diffDays === 0 ? "scade OGGI" : subStatus.diffDays === 1 ? "scade DOMANI" : `scade tra ${subStatus.diffDays} giorni`)
    : "";

  // Finche' il cliente non ha accettato i documenti contrattuali nella
  // versione in vigore, l'applicazione non si apre. L'accettazione la presta
  // lui con la propria utenza: il consulente non puo' farla al posto suo, ed
  // e' per questo che la schermata non compare mai a chi entra come
  // consulente.
  const legale = useDocumentiDaAccettare(aziendaLegale(company), !hasMultipleClients && !soloLettura);
  // Si aspetta l'esito della lettura prima di aprire: senza, l'applicazione
  // comparirebbe per mezzo secondo e poi verrebbe coperta dalla schermata.
  if (company && !hasMultipleClients && !soloLettura && !legale.caricato) {
    return <div className="loading-screen">Un momento…</div>;
  }
  if (legale.daAccettare.length > 0) {
    return (
      <AccettazioneLegale
        documenti={legale.daAccettare}
        company={company}
        onFatto={legale.ricarica}
        onEsci={signOut}
      />
    );
  }

  return (
    <div className={"app" + (soloLettura ? " sola-lettura" : "")}>
      <div className="mobile-topbar">
        <button type="button" className="menu-btn" onClick={() => setMenuOpen(true)} aria-label="Apri il menu">
          <Menu size={18} /> Menu
        </button>
        <span className="mobile-title">{company?.name || "Cardine"}</span>
      </div>
      <div className={"menu-overlay" + (menuOpen ? " open" : "")} onClick={() => setMenuOpen(false)} />
      <aside
        className={"sidebar" + (menuOpen ? " open" : "")}
        onClick={(e) => {
          // Scelta una voce il menu si richiude. Le intestazioni dei gruppi
          // (HACCP, Sicurezza sul lavoro) aprono solo il gruppo: il menu resta.
          const voce = e.target.closest("button");
          if (voce && !voce.classList.contains("nav-item-accordion") && !voce.classList.contains("menu-close")) setMenuOpen(false);
        }}
      >
        <button type="button" className="icon-btn menu-close mobile-only" onClick={() => setMenuOpen(false)} aria-label="Chiudi il menu" style={{ alignSelf: "flex-end", color: "#B9C6BC", marginBottom: -12 }}>
          <X size={20} />
        </button>
        <div className="brand">
          <span className="brand-mark"><ShieldCheck size={16} /></span>
          <span className="brand-name">{company?.name || "Cardine"}</span>
        </div>
        {/* Due stabilimenti della stessa societa' (laboratorio e punto vendita)
            hanno la stessa ragione sociale: in tendina li distingue la sede. */}
        {piuStabilimenti && (
          <select
            value={company?.id || ""}
            onChange={(e) => switchCompany(e.target.value)}
            aria-label="Stabilimento"
            style={{
              width: "100%", margin: "-6px 0 12px", font: "inherit", fontSize: 12,
              padding: "7px 8px", borderRadius: 8, cursor: "pointer",
              color: "#E8F0E9", background: "rgba(255,255,255,0.08)",
              border: "1px solid rgba(255,255,255,0.18)",
            }}
          >
            {opzioniAzienda.map((x) => (
              <option key={x.id} value={x.id} style={{ color: "#1B2A1F", background: "#fff" }}>
                {etichettaAzienda(x)}
              </option>
            ))}
          </select>
        )}
        {!soloLettura && (
          <button className={"nav-item nav-item-settings-top" + (tab === SETTINGS_TAB.id ? " active" : "")} onClick={() => setTab(SETTINGS_TAB.id)}>
            <SETTINGS_TAB.icon size={16} /> {SETTINGS_TAB.label}
          </button>
        )}
        {hasMultipleClients && (
          <button className={"nav-item nav-item-clients" + (tab === "clienti" ? " active" : "")} onClick={() => setTab("clienti")}>
            <Users size={16} /> I miei clienti
          </button>
        )}
        {/* Il catalogo dei cicli non è più qui: è passato in Configurazione,
            subito dopo Generale, dove si prepara il manuale. Resta visibile al
            solo consulente, come prima. */}
        {/* L'archivio delle firme è del consulente come il catalogo: le firme
            di chi redige valgono su tutte le aziende seguite. */}
        {hasMultipleClients && (
          <button className={"nav-item" + (tab === "firme" ? " active" : "")} onClick={() => setTab("firme")}>
            <PenLine size={16} /> Firme
          </button>
        )}
        {/* La Panoramica raccoglie le scadenze di tutti i moduli attivi, HACCP
            e sicurezza sul lavoro: sta fuori dai gruppi, come voce di primo
            livello, perché non appartiene a nessuno dei due. */}
        <button className={"nav-item" + (tab === "dashboard" ? " active" : "")} onClick={() => setTab("dashboard")}>
          <LayoutDashboard size={16} /> Panoramica
        </button>
        {/* Autocontrollo alimentare. La voce di testa apre e chiude il gruppo,
            esattamente come fa "Sicurezza sul lavoro". */}
        {showHaccp && (
          <nav className="nav-haccp-group">
            <button
              className={"nav-item nav-item-accordion" + (haccpTabAttivo ? " active" : "")}
              onClick={() => setHaccpExpanded((v) => !v)}
            >
              <UtensilsCrossed size={16} />
              <span style={{ flex: 1 }}>HACCP</span>
              {haccpExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {haccpExpanded && (
              <div className="nav-subitems">
                {gruppiMenu.map((g) => (
                  g.voci.length === 0 ? null : (
                    <div key={g.titolo} className="nav-group">
                      <span className="nav-group-label">{g.titolo}</span>
                      {g.voci.map((t) => (
                        <button
                          key={t.id}
                          className={"nav-subitem" + (tab === t.id ? " active" : "")}
                          onClick={() => setTab(t.id)}
                        >
                          <t.icon size={14} />
                          {t.label}
                        </button>
                      ))}
                    </div>
                  )
                ))}
              </div>
            )}
          </nav>
        )}
        {company?.active_work_safety && (
          <nav className="nav-worksafety-group">
            <button
              className={"nav-item nav-item-accordion" + (tab === "sicurezzalavoro" ? " active" : "")}
              onClick={() => {
                setTab("sicurezzalavoro");
                setWorkSafetyExpanded((v) => !v);
              }}
            >
              <HardHat size={16} />
              <span style={{ flex: 1 }}>Sicurezza sul lavoro</span>
              {workSafetyExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </button>
            {workSafetyExpanded && (
              <div className="nav-subitems">
                {visibleWorkSafetyItems.map((t) => (
                  <button
                    key={t.id}
                    className={"nav-subitem" + (tab === "sicurezzalavoro" && (workSafetySubTab === t.id || (t.id === "allegati" && workSafetySubTab === "nominedoc")) ? " active" : "")}
                    onClick={() => openWorkSafety(t.id)}
                  >
                    <t.icon size={14} />
                    {t.label}
                  </button>
                ))}
              </div>
            )}
          </nav>
        )}
        <div className="sidebar-spacer" />
        <button className="nav-item" onClick={signOut}>
          <LogOut size={16} /> Esci
        </button>
      </aside>
      <main className="content">
        {isViewingClient && (
          <div className="viewing-client-banner">
            <span>Stai visualizzando i dati di <strong>{company.name}</strong> come consulente.</span>
            <button className="link-btn" onClick={() => switchCompany(homeCompanyId)}>
              <ArrowLeftCircle size={13} /> Torna alla tua vista
            </button>
          </div>
        )}
        {showSubBanner && (
          <div className={bannerClass}>
            <ShieldAlert size={14} />
            <span>
              Attenzione: l'abbonamento {bannerWhen} ({subStatus.dateLabel}).
              Se non viene rinnovato, l'accesso verrà bloccato automaticamente.
              {(company.consultant_name || company.consultant_email) && (
                <>
                  {" "}Contatta {company.consultant_name || "il tuo consulente"}
                  {company.consultant_email ? ` (${company.consultant_email})` : ""} per il rinnovo.
                </>
              )}
            </span>
          </div>
        )}
        {soloLettura && (
          <div className="viewing-client-banner">
            Accesso di sola consultazione: i documenti si aprono e si stampano, ma non si può
            modificare né registrare nulla. Per compilare i registri serve l'utenza del titolare.
          </div>
        )}
        <ResponsabileLine tab={tab} showHaccp={showHaccp} rsppNames={rsppNames} haccpManager={haccpManager} activeWorkSafety={!!company?.active_work_safety} />
        <div className="content-toolbar">
          <RicercaDocumenti goTo={setTab} openWorkSafety={openWorkSafety} />
          <button type="button" className="print-btn" onClick={() => window.print()}>
            <Printer size={14} /> Esporta PDF
          </button>
        </div>
        {tab !== "allergeni" && (
          <PrintHeader
            sectionLabel={(TABS.find((t) => t.id === tab) || SETTINGS_TAB).label}
            responsabileLabel={tab === "sicurezzalavoro" ? "RSPP" : "Responsabile HACCP"}
            responsabileName={tab === "sicurezzalavoro" ? rsppNames : haccpManager}
          />
        )}
        {tab === "dashboard" && (
          <Dashboard
            goTo={setTab}
            openWorkSafety={openWorkSafety}
            gruppiHome={showHaccp ? gruppiMenu.filter((g) => g.titolo !== "Anagrafica e documenti") : []}
          />
        )}
        {tab === "temperature" && <Temperature />}
        {tab === "abbattimento" && <AbbattimentoPesce />}
        {tab === "sicurezzalavoro" && <SicurezzaLavoro subTab={workSafetySubTab} setSubTab={setWorkSafetySubTab} onVaiAiDipendenti={() => vaiAConfig("dipendenti")} />}
        {tab === "sanificazione" && <Sanificazione />}
        {tab === "infestanti" && <Infestanti />}
        {tab === "allergeni" && <Allergeni />}
        {tab === "formazione" && <Formazione />}
        {tab === "tracciabilita" && <Tracciabilita />}
        {tab === "preparazioni" && <Preparazioni />}
        {tab === "ghiaccio" && <MacchinaGhiaccio />}
        {tab === "oliofrittura" && <OlioFrittura />}
        {tab === "manutenzione" && <Manutenzione />}
        {tab === "fornitori" && <Fornitori />}
        {tab === "manuale" && <ManualeHaccp />}
        {tab === "firme" && <ArchivioFirme ambito="consulente" />}
        {tab === "registrazione" && <RegistrazioneSanitaria />}
        {tab === "cessioni" && <Cessioni />}
        {tab === "verificapulizia" && <VerificaPulizia />}
        {tab === "nonconformita" && <NonConformita />}
        {tab === "acquepotabili" && <AcquePotabili />}
      {tab === "acquafiltrata" && <AcquaFiltrata />}
      {tab === "controllianalitici" && <ControlliAnalitici />}
        {tab === "documenti" && <Documenti />}
        {tab === "config" && <Configurazione onVai={setTab} subTabIniziale={configSubTab} />}
        {tab === "clienti" && <MieiClienti goTo={setTab} />}
      </main>
    </div>
  );
}

function SubscriptionBlockScreen({ company, signOut }) {
  const sub = getSubscriptionStatus(company);
  const suspended = sub?.state === "sospeso";
  return (
    <div className="loading-screen">
      <div className="subscription-block-card">
        <ShieldAlert size={28} color="#B3432E" />
        <h2>Accesso non disponibile</h2>
        <p>
          {suspended
            ? "Il tuo account è stato sospeso."
            : `Il tuo abbonamento è scaduto${sub?.dateLabel ? " il " + sub.dateLabel : ""}.`}
        </p>
        <p className="sub">
          Per riattivare l'accesso contatta il tuo consulente HACCP
          {company.consultant_name ? `, ${company.consultant_name}` : ""}
          {company.consultant_email ? ` (${company.consultant_email})` : ""}.
        </p>
        <button className="btn-primary" onClick={signOut} style={{ marginTop: 8 }}>
          <LogOut size={16} /> Esci
        </button>
      </div>
    </div>
  );
}

function Gate() {
  const { session, company, homeCompanyId, consultantCompanies, loadingCompany, error, recoveryMode, signOut } = useAuth();

  if (recoveryMode) return <ResetPassword />;
  if (session === undefined) return <div className="loading-screen">Caricamento…</div>;
  if (!session) return <Login />;
  if (loadingCompany) return <div className="loading-screen">Caricamento azienda…</div>;
  if (!company) {
    return (
      <div className="loading-screen">
        <p>{error || "Nessuna azienda collegata a questo utente."}</p>
      </div>
    );
  }

  // Il blocco riguarda solo l'azienda "propria" dell'utente (il cliente stesso),
  // mai un'azienda che il consulente sta visitando tramite "I miei clienti".
  //
  // Un consulente non viene mai bloccato: la sua azienda è quella da cui eroga
  // il servizio, non una di quelle che lo acquistano. Senza questa esclusione
  // basterebbe una data di scadenza lasciata per sbaglio nella propria
  // Configurazione per chiudersi fuori dal programma da soli.
  const isConsultant = consultantCompanies.length > 0;

  if (!isConsultant && company.id === homeCompanyId && isSubscriptionBlocked(company)) {
    return <SubscriptionBlockScreen company={company} signOut={signOut} />;
  }

  return <Shell />;
}

export default function App() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
