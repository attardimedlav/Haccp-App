import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { supabase } from "./supabaseClient";

const AuthContext = createContext(null);

// L'azienda aperta viene ricordata nel browser, non solo nella memoria della
// pagina: se la scheda viene ricaricata — cosa che Chrome fa da solo quando
// resta a lungo in secondo piano, oltre che a ogni F5 — il consulente deve
// ritrovarsi ancora dentro il cliente su cui stava lavorando, non riportato
// alla propria azienda. Le letture e scritture sono protette perché in
// navigazione privata o con i cookie bloccati l'accesso può fallire.
const SELECTED_COMPANY_KEY = "cardine.selectedCompanyId";

function readSelectedCompanyId() {
  try {
    return window.localStorage.getItem(SELECTED_COMPANY_KEY) || null;
  } catch (err) {
    return null;
  }
}

function writeSelectedCompanyId(companyId) {
  try {
    if (companyId) window.localStorage.setItem(SELECTED_COMPANY_KEY, companyId);
    else window.localStorage.removeItem(SELECTED_COMPANY_KEY);
  } catch (err) {
    // memoria del browser non disponibile: pazienza, si riparte dalla propria azienda
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined); // undefined = ancora da caricare
  const [company, setCompany] = useState(null);
  const [soloLettura, setSoloLettura] = useState(false);
  const [homeCompanyId, setHomeCompanyId] = useState(null); // l'azienda "propria" dell'utente (se dipendente/titolare)
  const [homeCompanyName, setHomeCompanyName] = useState("");
  // La sede operativa dell'azienda di casa: due stabilimenti della stessa
  // societa' hanno la stessa ragione sociale, li distingue l'indirizzo.
  const [homeCompanySede, setHomeCompanySede] = useState("");
  // Dipendenti, corsi, nomine e visite mediche sono del DATORE DI LAVORO, non
  // dello stabilimento: una societa' con laboratorio e punto vendita ha due
  // aziende in Cardine ma un solo organico. `companies.parent_company_id` lega
  // lo stabilimento alla societa', e quei dati si leggono e si scrivono li'.
  // Senza legame vale l'azienda stessa, quindi per tutti gli altri non cambia
  // nulla.
  const [companyPersonale, setCompanyPersonale] = useState(null);
  const [consultantCompanies, setConsultantCompanies] = useState([]); // aziende clienti accessibili come consulente
  // Le aziende concesse in piu' a un'utenza cliente: il secondo stabilimento
  // della stessa societa', con la sua registrazione sanitaria e il suo
  // manuale. La sua azienda "di casa" resta `profiles.company_id`.
  const [extraCompanies, setExtraCompanies] = useState([]);
  const [loadingCompany, setLoadingCompany] = useState(false);
  const [error, setError] = useState("");
  const [recoveryMode, setRecoveryMode] = useState(false);

  // Azienda aperta in questo momento. Il ref risponde subito durante la
  // sessione; la memoria del browser copre il caso in cui la pagina venga
  // ricaricata da capo e il ref sia quindi vuoto.
  const selectedCompanyIdRef = useRef(null);

  // silent = true: aggiorna i dati dell'azienda in background (usato quando il
  // browser torna in primo piano su una scheda già aperta) senza mostrare la
  // schermata "Caricamento azienda…", che smonterebbe la pagina corrente e
  // farebbe tornare l'utente alla Panoramica.
  // Risolve l'azienda su cui stanno i dati del personale: la societa' madre
  // se lo stabilimento e' legato, altrimenti l'azienda stessa.
  const caricaCompanyPersonale = async (row) => {
    if (!row) { setCompanyPersonale(null); return; }
    if (!row.parent_company_id) { setCompanyPersonale(row); return; }
    const { data: padre } = await supabase
      .from("companies").select("*").eq("id", row.parent_company_id).single();
    setCompanyPersonale(padre || row);
  };

  const loadCompany = useCallback(async (userId, { silent = false } = {}) => {
    if (!silent) setLoadingCompany(true);
    setError("");

    const { data: profile } = await supabase
      .from("profiles")
      .select("company_id, full_name, access_level")
      .eq("id", userId)
      .single();

    // Utenza "banco": apre i documenti per un controllo, non modifica niente.
    // Il divieto vero sta nelle policy del database; questo serve a non
    // mostrare comandi che fallirebbero.
    setSoloLettura(profile?.access_level === "sola_lettura");
    const ownCompanyId = profile?.company_id || null;
    setHomeCompanyId(ownCompanyId);

    const { data: ccRows } = await supabase
      .from("consultant_companies")
      .select("company_id, companies(id, name, subscription_end, subscription_status, tos_accepted_at, dpa_signed_at)")
      .eq("consultant_id", userId);

    const clientList = (ccRows || [])
      .map((r) => r.companies)
      .filter(Boolean);
    setConsultantCompanies(clientList);

    // Gli stabilimenti in piu' concessi a questa utenza. La lettura e'
    // consentita dalla policy sulle proprie righe; se la tabella non c'e'
    // ancora o la query fallisce resta una lista vuota e tutto funziona come
    // prima, con la sola azienda di casa.
    const { data: pcRows } = await supabase
      .from("profile_companies")
      .select("company_id, companies(id, name, sede_operativa)")
      .eq("profile_id", userId);
    const extraList = (pcRows || []).map((r) => r.companies).filter(Boolean);
    setExtraCompanies(extraList);

    // Tutte le aziende a cui questo utente ha diritto di accedere.
    const accessibleIds = [
      ownCompanyId,
      ...clientList.map((c) => c.id),
      ...extraList.map((c) => c.id),
    ].filter(Boolean);

    // Si riapre l'azienda su cui si stava lavorando, purché sia ancora fra
    // quelle a cui si ha accesso. Vale sia al rientro sulla scheda sia dopo un
    // ricaricamento completo della pagina. Se non risulta nessuna azienda
    // ricordata, si parte dalla propria.
    const remembered = selectedCompanyIdRef.current || readSelectedCompanyId();
    const keepSelected = remembered && accessibleIds.includes(remembered);

    const initialId = keepSelected
      ? remembered
      : ownCompanyId || (clientList[0] && clientList[0].id) || null;

    if (!initialId) {
      if (!silent) {
        setError("Il tuo utente non è ancora collegato a nessuna azienda. Contatta il consulente.");
        setCompany(null);
      }
      if (!silent) setLoadingCompany(false);
      return;
    }

    const { data: companyRow } = await supabase
      .from("companies")
      .select("*")
      .eq("id", initialId)
      .single();

    setCompany(companyRow || null);
    await caricaCompanyPersonale(companyRow || null);
    selectedCompanyIdRef.current = companyRow?.id || null;
    writeSelectedCompanyId(companyRow?.id || null);
    if (ownCompanyId && companyRow && companyRow.id === ownCompanyId) {
      setHomeCompanyName(companyRow.name || "");
      setHomeCompanySede(companyRow.sede_operativa || companyRow.address || "");
    } else if (ownCompanyId) {
      const { data: ownRow } = await supabase.from("companies").select("name, sede_operativa, address").eq("id", ownCompanyId).single();
      setHomeCompanyName(ownRow?.name || "");
      setHomeCompanySede(ownRow?.sede_operativa || ownRow?.address || "");
    }
    if (!silent) setLoadingCompany(false);
  }, []);

  const loadedUserIdRef = useRef(null);
  // La sessione serve anche fuori dal render (in reloadClienti): tenerla in un
  // ref evita di ricreare la funzione a ogni cambio di stato.
  const sessionRef = useRef(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      sessionRef.current = data.session;
      if (data.session?.user) {
        loadedUserIdRef.current = data.session.user.id;
        loadCompany(data.session.user.id);
      }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, newSession) => {
      setSession(newSession);
      sessionRef.current = newSession;
      if (event === "PASSWORD_RECOVERY") setRecoveryMode(true);
      if (newSession?.user) {
        // Il token viene rinnovato automaticamente ogni volta che il browser
        // torna in primo piano su una scheda già aperta (cambio scheda/finestra):
        // se è lo stesso utente già caricato, aggiorniamo comunque i dati
        // dell'azienda (così restano aggiornati anche cambiando scheda), ma in
        // modo silenzioso — senza mostrare "Caricamento azienda…", che
        // smonterebbe la pagina corrente e farebbe tornare sempre alla Panoramica.
        const isSameUserAlreadyLoaded = loadedUserIdRef.current === newSession.user.id;
        loadedUserIdRef.current = newSession.user.id;
        loadCompany(newSession.user.id, { silent: isSameUserAlreadyLoaded });
      } else {
        loadedUserIdRef.current = null;
        selectedCompanyIdRef.current = null;
        writeSelectedCompanyId(null);
        setCompany(null);
        setConsultantCompanies([]);
        setHomeCompanyId(null);
      }
    });
    return () => listener.subscription.unsubscribe();
  }, [loadCompany]);

  const switchCompany = async (companyId) => {
    setError("");
    const { data, error: fetchError } = await supabase
      .from("companies")
      .select("*")
      .eq("id", companyId)
      .single();
    if (fetchError || !data) { setError("Non hai accesso a questa azienda."); return false; }
    setCompany(data);
    await caricaCompanyPersonale(data);
    selectedCompanyIdRef.current = data.id;
    writeSelectedCompanyId(data.id);
    return true;
  };

  const signIn = async (email, password) => {
    setError("");
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      setError(signInError.message === "Invalid login credentials"
        ? "Email o password non corrette."
        : signInError.message);
      return false;
    }
    return true;
  };

  const signOut = async () => {
    await supabase.auth.signOut();
  };

  const updateCompany = async (fields) => {
    if (!company) return false;
    const { data, error: updateError } = await supabase
      .from("companies")
      .update(fields)
      .eq("id", company.id)
      .select()
      .single();
    if (updateError) { setError(updateError.message); return false; }
    setCompany(data);
    return true;
  };

  const requestPasswordReset = async (email) => {
    setError("");
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin,
    });
    if (resetError) { setError(resetError.message); return false; }
    return true;
  };

  const setNewPassword = async (password) => {
    setError("");
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) { setError(updateError.message); return false; }
    setRecoveryMode(false);
    return true;
  };

  return (
    <AuthContext.Provider value={{
      session, company, companyPersonale: companyPersonale || company, homeCompanyId, homeCompanyName, homeCompanySede, consultantCompanies, extraCompanies, loadingCompany, error, soloLettura,
      signIn, signOut, updateCompany, recoveryMode, requestPasswordReset, setNewPassword, switchCompany,
      // Ricarica l'elenco dei clienti senza smontare la pagina: serve dopo aver
      // aggiunto un'azienda, per vederla comparire subito nell'elenco.
      reloadClienti: () => {
        const uid = sessionRef.current?.user?.id;
        if (uid) return loadCompany(uid, { silent: true });
        return Promise.resolve();
      },
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
