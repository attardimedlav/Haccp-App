import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, PenLine, Printer } from "lucide-react";
import { supabase } from "../supabaseClient";
import { uploadAttachment } from "../hooks/useAttachment";
import { getAttachmentUrl } from "../hooks/useAttachment";
import FirmaPad from "./FirmaPad";
import {
  TITOLO_INFORMATIVA, SOTTOTITOLO_INFORMATIVA, VERSIONE_INFORMATIVA,
  testoInformativaLavoratori, improntaInformativa,
} from "../utils/informativaLavoratori";

// Consegna dell'informativa privacy a un lavoratore, con firma per ricevuta.
//
// Perche' si firma sul momento e non si riusa una firma d'archivio.
// L'archivio delle firme serve a riapplicare la firma di chi firma spesso —
// il docente, il datore — a documenti diversi. Per una ricevuta no: se
// riapplicassi a dicembre la firma data a settembre per un attestato, quella
// persona la ricevuta non l'avrebbe mai firmata, e davanti a una
// contestazione varrebbe meno di niente.
//
// Con la firma si conservano la VERSIONE del testo e la sua IMPRONTA: e' cio'
// che rende dimostrabile *che cosa* e' stato consegnato, non solo che
// qualcuno ha firmato qualcosa.

function fileDaDataUrl(dataUrl, nome) {
  // Senza fetch(dataUrl): alcune Content-Security-Policy non permettono di
  // leggere gli indirizzi data:.
  const bin = atob(dataUrl.split(",")[1]);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) buf[i] = bin.charCodeAt(i);
  return new File([buf], nome, { type: "image/png" });
}

const dataOra = (t) =>
  new Date(t).toLocaleString("it-IT", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });

export default function InformativaPrivacy({ item, company, firme = [], aggiungi, soloLettura }) {
  const [aperta, setAperta] = useState(false);
  const [firmando, setFirmando] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errore, setErrore] = useState("");

  const nome = [item?.first_name, item?.last_name].filter(Boolean).join(" ")
    || item?.name || item?.full_name || "";

  // La firma piu' recente per questa persona. Si guarda l'id, non il nome:
  // i nomi si correggono, gli id no.
  const firmata = firme
    .filter((f) => f.employee_id === item?.id && f.tipo === "informativa")
    .sort((a, b) => (a.firmato_il < b.firmato_il ? 1 : -1))[0];

  // Firmata su una versione precedente: la ricevuta resta valida per quel
  // testo, ma il testo di oggi e' un altro e va riconsegnato.
  const daRifare = firmata && firmata.versione !== VERSIONE_INFORMATIVA;

  const salva = async (immagine) => {
    setFirmando(false);
    setBusy(true);
    setErrore("");
    try {
      const impronta = await improntaInformativa(company || {});
      const file = fileDaDataUrl(immagine, `firma-informativa-${item.id}.png`);
      const percorso = await uploadAttachment(company.id, file);
      const riga = await aggiungi({
        employee_id: item.id,
        nome,
        tipo: "informativa",
        versione: VERSIONE_INFORMATIVA,
        impronta_documento: impronta,
        percorso_immagine: percorso,
        dispositivo: "firma su tavoletta o schermo",
      });
      if (!riga) {
        // La riga non e' entrata: il file appena caricato non serve a nessuno.
        await supabase.storage.from("attachments").remove([percorso]);
        throw new Error("la ricevuta non è stata registrata");
      }
      setAperta(false);
    } catch (e) {
      setErrore("Non sono riuscito a registrare la firma: " + (e.message || e));
    } finally {
      setBusy(false);
    }
  };

  // La copia da lasciare al lavoratore: si stampa.
  //
  // Non un'immagine del testo dentro un PDF — che e' quello che si ottiene
  // fotografando la pagina — ma la stampa vera del browser: testo nitido,
  // selezionabile e cercabile, impaginato da solo. Chi stampa sceglie la
  // stampante o "Salva come PDF"; il risultato e' identico a quello che il
  // lavoratore ha appena letto e firmato, perche' e' la stessa pagina.
  const stampa = () => {
    document.body.classList.add("stampa-informativa");
    const pulisci = () => {
      document.body.classList.remove("stampa-informativa");
      window.removeEventListener("afterprint", pulisci);
    };
    window.addEventListener("afterprint", pulisci);
    window.print();
    // Alcuni browser non emettono afterprint: la classe non deve restare
    // appesa, o la pagina si vedrebbe storta al prossimo tentativo.
    setTimeout(pulisci, 2000);
  };

  // L'immagine della firma, per vederla nel foglio e averla nella stampa.
  const [urlFirma, setUrlFirma] = useState(null);
  useEffect(() => {
    let vivo = true;
    if (aperta && firmata?.percorso_immagine) {
      getAttachmentUrl(firmata.percorso_immagine).then((u) => { if (vivo) setUrlFirma(u); });
    } else {
      setUrlFirma(null);
    }
    return () => { vivo = false; };
  }, [aperta, firmata?.percorso_immagine]);

  const blocchi = aperta ? testoInformativaLavoratori(company || {}) : [];

  return (
    <>
      <button
        className="icon-btn"
        onClick={() => { setErrore(""); setAperta(true); }}
        aria-label="Informativa privacy"
        title={
          firmata && !daRifare ? "Informativa firmata il " + dataOra(firmata.firmato_il)
          : daRifare ? "Firmata su una versione precedente: da riconsegnare"
          : "Informativa privacy da consegnare"
        }
        style={firmata && !daRifare ? { color: "#2F6F4E" } : daRifare ? { color: "#B46B00" } : undefined}
      >
        <ShieldCheck size={14} />
      </button>

      {aperta && createPortal(
        <div className="informativa-schermo" role="dialog" aria-label={TITOLO_INFORMATIVA}>
          <div className="informativa-foglio">
            <h3 className="informativa-titolo">{TITOLO_INFORMATIVA}</h3>
            <p className="informativa-norma">{SOTTOTITOLO_INFORMATIVA}</p>
            <p className="informativa-chi">{nome}{item?.job_role ? " — " + item.job_role : ""}</p>

            {blocchi.map((b, i) =>
              b.t === "h" ? <h4 key={i} className="informativa-h">{b.x}</h4>
              : b.t === "b" ? <p key={i} className="informativa-b">• {b.x}</p>
              : <p key={i} className="informativa-p">{b.x}</p>,
            )}

            {firmata && urlFirma && (
              <div className="informativa-firma">
                <p className="informativa-p" style={{ marginBottom: 4 }}>Per ricevuta, il lavoratore:</p>
                <img src={urlFirma} alt={"Firma di " + nome} />
                <p className="firma-nota">{nome} — {dataOra(firmata.firmato_il)}</p>
              </div>
            )}

            {firmata && (
              <p className="informativa-stato no-print">
                Ricevuta firmata il {dataOra(firmata.firmato_il)} sulla versione {firmata.versione}
                {daRifare && " — il testo è cambiato, va riconsegnata"}.
              </p>
            )}
            {errore && <p className="file-error no-print">{errore}</p>}

            <div className="informativa-piede no-print">
              <span className="firma-nota">
                Versione {VERSIONE_INFORMATIVA}. Firmando si registra la data e l'impronta di questo testo.
              </span>
              <span className="firma-spazio" />
              <button className="btn-secondary" onClick={() => setAperta(false)} disabled={busy}>Chiudi</button>
              <button className="btn-secondary" onClick={stampa} disabled={busy}>
                <Printer size={14} /> Stampa o salva in PDF
              </button>
              {!soloLettura && (!firmata || daRifare) && (
                <button className="btn-primary" onClick={() => setFirmando(true)} disabled={busy}>
                  <PenLine size={14} /> {busy ? "Registro…" : "Firma per ricevuta"}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {firmando && (
        <FirmaPad
          titolo="Informativa sul trattamento dei dati"
          chi={nome}
          chiudi={() => setFirmando(false)}
          conferma={salva}
        />
      )}
    </>
  );
}
