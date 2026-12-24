import { useState, useEffect, useCallback, useRef } from "react";
import { supabase } from "../supabaseClient";
import { removeAttachmentsIfUnused } from "./useAttachment";

// Hook generico: legge le righe di una tabella per l'azienda attualmente
// selezionata, e permette di aggiungerne, modificarne e cancellarne.
//
// Il filtro esplicito su company_id non è una ridondanza delle policy RLS.
// Un utente consulente ha legittimamente accesso a TUTTE le aziende che
// segue, quindi per il database sono tutte visibili allo stesso modo. Quale
// di quelle aziende sia "aperta" in questo momento lo sa solo l'app (è lo
// stato React gestito da switchCompany in AuthContext), e il database non
// ha modo di saperlo. Senza questo filtro un consulente con più di un
// cliente vedrebbe i registri di tutte le sue aziende mescolati in un unico
// elenco. Filtrare qui rende anche molto più leggere le pagine, perché
// scarica solo le righe dell'azienda aperta invece di tutto lo storico.

// Normalizza gli spazi in tutti i campi di testo prima di scrivere sul
// database: via quelli iniziali e finali, e ogni sequenza interna ridotta a
// un solo spazio. Non è una pulizia estetica: in questa app le persone si
// collegano alle nomine, ai corsi e alle visite mediche confrontando il nome
// come stringa, quindi uno spazio invisibile spezza il collegamento senza
// dare nessun errore. È già successo due volte: "MARIA ANGELA ANICETO " con
// lo spazio in coda, che ha prodotto nomine doppie, e "JADER MARIA
// CASTROGIOVANNI" con due spazi in mezzo, che compariva due volte
// nell'organigramma.
//
// Gli a capo restano intatti: si normalizzano solo spazi e tabulazioni, così
// le note su più righe non vengono appiattite.
function trimStrings(row) {
  const out = {};
  for (const key of Object.keys(row)) {
    const value = row[key];
    out[key] = typeof value === "string" ? value.trim().replace(/[ \t]+/g, " ") : value;
  }
  return out;
}

// Avviso di scrittura.
//
// Alcune informazioni sono lette in due punti diversi dell'app con due copie
// separate delle stesse righe: la piu' visibile e' il nominativo del RSPP, che
// sta nella riga in cima alla pagina (App.jsx) e dentro l'organigramma. Ogni
// copia si aggiorna solo quando il suo componente si monta, quindi dopo aver
// aggiunto una persona nell'organigramma la riga in alto continuava a dire
// "RSPP non ancora nominato" fino al ricaricamento della pagina: sembrava un
// dato mancante e non lo era. Chi scrive lo annuncia, chi tiene una copia
// altrove si rilegge.
export const EVENTO_SCRITTURA = "cardine:tabella-scritta";

function annunciaScrittura(tableName) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(EVENTO_SCRITTURA, { detail: { tableName } }));
}

export function useTable(tableName, companyId) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // "loading" vale solo per la PRIMA lettura.
  //
  // Prima si accendeva a ogni rilettura, comprese quelle che seguono una
  // spunta. L'effetto, segnalato da un'azienda che usa l'app: in
  // Temperature e in Sanificazione, a ogni casella spuntata l'elenco
  // spariva per un istante lasciando la scritta "Caricamento…", la pagina
  // si accorciava e il browser riportava la vista in cima — con venti
  // righe da spuntare bisognava riscendere venti volte.
  //
  // La riga appena registrata c'e' gia' a schermo, perche' la riscrittura
  // arriva subito dopo: far sparire tutto il resto per mezzo secondo non
  // informava nessuno, scomponeva solo la pagina sotto le dita.
  const primaLettura = useRef(true);
  useEffect(() => { primaLettura.current = true; }, [tableName, companyId]);

  const ultimoErrore = useRef("");

  // Copia sempre aggiornata delle righe, per chi deve leggerle dentro una
  // funzione che non vogliamo si ricrei a ogni variazione dell'elenco:
  // remove() ha bisogno della riga prima di cancellarla, ma se dipendesse da
  // "items" cambierebbe identita' a ogni rilettura, e un componente che la
  // tenga fra le dipendenze di un effetto ricomincerebbe da capo ogni volta.
  const itemsRef = useRef([]);
  useEffect(() => { itemsRef.current = items; }, [items]);

  const reload = useCallback(async () => {
    if (!companyId) return;
    if (primaLettura.current) setLoading(true);
    const { data, error: fetchError } = await supabase
      .from(tableName)
      .select("*")
      .eq("company_id", companyId)
      .order("created_at", { ascending: false });
    if (fetchError) setError(fetchError.message);
    else setItems(data || []);
    primaLettura.current = false;
    setLoading(false);
  }, [tableName, companyId]);

  useEffect(() => { reload(); }, [reload]);

  // Rilettura automatica, per due motivi diversi.
  //
  // Il primo: la stessa tabella è letta da più schede dell'app, ognuna con la
  // sua copia. Finora chi scriveva annunciava la scrittura ma nessuno
  // ascoltava, tranne la riga in cima alla pagina: così una persona aggiunta
  // in Configurazione compariva nell'organigramma solo riaprendolo. Adesso
  // ogni copia della stessa tabella si rilegge da sola.
  //
  // Il secondo: l'app resta aperta per ore su una scheda sola. Quando si torna
  // dopo aver lavorato altrove — o dopo che l'ha usata il cliente dal suo
  // accesso — i dati a schermo possono essere di stamattina. Al ritorno sulla
  // finestra si rilegge, ma non più di una volta al minuto, per non
  // interrogare il database a ogni passaggio di finestra.
  useEffect(() => {
    if (!companyId || typeof window === "undefined") return;
    let ultima = Date.now();

    const suScrittura = (e) => {
      if (e?.detail?.tableName === tableName) { ultima = Date.now(); reload(); }
    };
    const suRitorno = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - ultima < 60000) return;
      ultima = Date.now();
      reload();
    };

    window.addEventListener(EVENTO_SCRITTURA, suScrittura);
    document.addEventListener("visibilitychange", suRitorno);
    window.addEventListener("focus", suRitorno);
    return () => {
      window.removeEventListener(EVENTO_SCRITTURA, suScrittura);
      document.removeEventListener("visibilitychange", suRitorno);
      window.removeEventListener("focus", suRitorno);
    };
  }, [tableName, companyId, reload]);

  // Ritorna la riga appena creata (non solo true): serve a chi deve
  // agganciare subito qualcos'altro al record, per esempio un corso di
  // formazione alla nomina appena registrata. In caso di errore torna false.
  const add = useCallback(async (row) => {
    ultimoErrore.current = "";
    const { data, error: insertError } = await supabase
      .from(tableName)
      .insert([{ ...trimStrings(row), company_id: companyId }])
      .select()
      .single();
    // Il motivo del rifiuto si tiene anche in un riferimento, non solo
    // nello stato: chi ha appena chiamato add() puo' leggerlo subito,
    // mentre lo stato arriva al render successivo. Senza, una scrittura
    // respinta si traduceva in un modulo che si svuota come se avesse
    // salvato — ed e' il "lo carico e poi scompare" segnalato
    // dall'azienda sul primo soccorso.
    if (insertError) { ultimoErrore.current = insertError.message; setError(insertError.message); return false; }
    await reload();
    annunciaScrittura(tableName);
    return data;
  }, [tableName, companyId, reload]);

  // Su cancellazione e modifica il vincolo su company_id vale come rete di
  // sicurezza: impedisce che un id rimasto in un elenco non aggiornato possa
  // toccare la riga di un'altra azienda.
  //
  // Cancellare la riga porta via anche i suoi allegati.
  //
  // Prima non succedeva, e il risultato era un archivio pieno di file che
  // nessuno vedeva piu' ma che continuavano a occupare lo spazio del
  // progetto: alla ricognizione del 24/12/2026, 116 file per 71 MB su 446,
  // quasi tutti revisioni di manuale rigenerate e poi cancellate dall'elenco.
  // Il difetto non stava nel modulo del manuale: stava qui, nella funzione
  // che cancella le righe di TUTTI i moduli.
  //
  // L'ordine conta: prima si cancella la riga, poi si guardano i file. Al
  // contrario, se la riga non si cancellasse (una policy che rifiuta, la rete
  // che cade) avremmo tolto l'allegato a una riga ancora viva.
  //
  // I percorsi si leggono dalla copia in memoria della riga: dopo la
  // cancellazione dal database non c'e' piu' niente da leggere. Si prendono
  // tutte le colonne il cui nome contiene "path", che e' come l'app ha sempre
  // chiamato i riferimenti ai file.
  const remove = useCallback(async (id) => {
    const riga = itemsRef.current.find((r) => r && r.id === id);
    const allegati = riga
      ? Object.keys(riga)
          .filter((k) => k.toLowerCase().includes("path"))
          .map((k) => riga[k])
          .filter((v) => typeof v === "string" && v.trim() !== "")
      : [];

    const { error: deleteError } = await supabase
      .from(tableName)
      .delete()
      .eq("id", id)
      .eq("company_id", companyId);
    if (deleteError) { ultimoErrore.current = deleteError.message; setError(deleteError.message); return false; }

    // La riga e' andata: da qui in poi nulla puo' far fallire la
    // cancellazione. removeAttachmentsIfUnused non solleva e lascia stare i
    // file che qualcun altro nomina ancora.
    if (allegati.length) await removeAttachmentsIfUnused(allegati);

    await reload();
    annunciaScrittura(tableName);
    return true;
  }, [tableName, companyId, reload]);

  const update = useCallback(async (id, fields) => {
    const { error: updateError } = await supabase
      .from(tableName)
      .update(trimStrings(fields))
      .eq("id", id)
      .eq("company_id", companyId);
    if (updateError) { ultimoErrore.current = updateError.message; setError(updateError.message); return false; }
    await reload();
    annunciaScrittura(tableName);
    return true;
  }, [tableName, companyId, reload]);

  return { items, add, remove, update, loading, error, reload, ultimoErrore };
}
