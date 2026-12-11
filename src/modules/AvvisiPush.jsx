import React, { useState } from "react";
import { BellRing, BellOff, AlertTriangle, Smartphone } from "lucide-react";
import { useAuth } from "../AuthContext";
import { supabase } from "../supabaseClient";

// Notifiche push: l'avviso che arriva anche ad app chiusa.
//
// Perche' adesso si puo'. L'app non aveva un service worker per una ragione
// scritta in index.html: «un'app di registrazioni che funziona offline
// farebbe credere di aver salvato quando non ha salvato». Resta vera, e non
// la tocchiamo. Ma le push richiedono un service worker, e il nostro fa
// SOLO quello: riceve il messaggio e mostra l'avviso. Non ha un gestore
// `fetch`, quindi non intercetta nessuna richiesta e non tiene niente in
// cache — l'illusione di aver salvato resta impossibile.
//
// La chiave qui sotto e' PUBBLICA per definizione: finisce nel browser di
// chiunque apra l'app, e serve solo a dire al servizio di notifica «accetto
// messaggi firmati da questa chiave». La privata sta nei segreti di Supabase
// e non esce da li'.
const VAPID_PUBLIC = "BDx5tMcP1EKWBb-BRrwsCJwN-cBQXHvFX1SqutKjbS-iL3V8X60oLFLZ7530HU2NqBn2uUNidxwO-pcH1O2UvDs";

function chiaveInBytes(base64) {
  const completo = (base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    .replace(/-/g, "+").replace(/_/g, "/");
  const grezzo = atob(completo);
  const out = new Uint8Array(grezzo.length);
  for (let i = 0; i < grezzo.length; i += 1) out[i] = grezzo.charCodeAt(i);
  return out;
}

const supportate = typeof navigator !== "undefined" &&
  "serviceWorker" in navigator && typeof window !== "undefined" && "PushManager" in window;

// Su iPhone le push arrivano solo alle app aggiunte alla schermata Home
// (iOS 16.4 e successivi): aperta dentro Safari, il pulsante non puo'
// funzionare, e dirlo prima e' meglio che farlo scoprire con un errore.
const suIPhone = typeof navigator !== "undefined" &&
  /iPad|iPhone|iPod/.test(navigator.userAgent || "");
const installata = typeof window !== "undefined" &&
  (window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true);

function nomeDispositivo() {
  const ua = navigator.userAgent || "";
  if (/iPad/.test(ua)) return "iPad";
  if (/iPhone/.test(ua)) return "iPhone";
  if (/Android/.test(ua)) return "Telefono Android";
  return "Computer";
}

export default function AvvisiPush() {
  const { company } = useAuth();
  const [attive, setAttive] = useState(null);
  const [busy, setBusy] = useState(false);
  const [errore, setErrore] = useState("");

  // Lo stato non si tiene da nessuna parte: si chiede al browser. Una
  // casella «attive» salvata nel database direbbe il falso il giorno che
  // l'utente revoca il permesso dalle impostazioni del telefono.
  React.useEffect(() => {
    let vivo = true;
    if (!supportate) { setAttive(false); return undefined; }
    navigator.serviceWorker.getRegistration("/sw.js")
      .then((reg) => (reg ? reg.pushManager.getSubscription() : null))
      .then((sub) => { if (vivo) setAttive(!!sub && Notification.permission === "granted"); })
      .catch(() => { if (vivo) setAttive(false); });
    return () => { vivo = false; };
  }, []);

  const attiva = async () => {
    setErrore(""); setBusy(true);
    try {
      // Il permesso va chiesto dentro il gesto dell'utente, altrimenti Safari
      // lo rifiuta senza spiegazioni.
      const permesso = await Notification.requestPermission();
      if (permesso !== "granted") {
        setErrore(permesso === "denied"
          ? "Gli avvisi sono stati bloccati per questo sito: vanno riattivati dalle impostazioni del telefono."
          : "Permesso non concesso.");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: chiaveInBytes(VAPID_PUBLIC),
      });
      const dati = sub.toJSON();
      const { error } = await supabase.from("push_subscriptions").upsert({
        company_id: company?.id,
        endpoint: dati.endpoint,
        p256dh: dati.keys?.p256dh,
        auth: dati.keys?.auth,
        dispositivo: nomeDispositivo(),
      }, { onConflict: "endpoint" });
      if (error) throw error;
      setAttive(true);
    } catch (e) {
      setErrore("Non sono riuscito ad attivare gli avvisi: " + (e.message || e));
    } finally {
      setBusy(false);
    }
  };

  const disattiva = async () => {
    setErrore(""); setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
        await sub.unsubscribe();
      }
      setAttive(false);
    } catch (e) {
      setErrore("Non sono riuscito a disattivare gli avvisi: " + (e.message || e));
    } finally {
      setBusy(false);
    }
  };

  if (!supportate) {
    return (
      <p className="range-hint">
        Questo browser non supporta gli avvisi sul telefono. Resta il promemoria sul calendario.
      </p>
    );
  }

  return (
    <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px dashed #D8DED6" }}>
      <p className="field-label" style={{ margin: "0 0 6px" }}>Avvisi su questo dispositivo</p>
      {suIPhone && !installata ? (
        <p className="range-hint">
          <Smartphone size={13} /> Su iPhone gli avvisi funzionano solo quando l'app è stata
          aggiunta alla schermata Home: apri questa pagina in Safari, tocca il pulsante
          «Condividi» e poi «Aggiungi alla schermata Home». Riapri l'app da lì e torna qui.
        </p>
      ) : (
        <div className="row-form" style={{ margin: 0, alignItems: "center" }}>
          {attive ? (
            <button type="button" className="chi-nome attivo" disabled={busy} onClick={disattiva}>
              <BellOff size={13} /> {busy ? "…" : "Disattiva su questo dispositivo"}
            </button>
          ) : (
            <button type="button" className="btn-primary" disabled={busy || attive === null} onClick={attiva}>
              <BellRing size={15} /> {busy ? "Attivazione…" : "Attiva gli avvisi su questo dispositivo"}
            </button>
          )}
        </div>
      )}
      {errore && <span className="file-error"><AlertTriangle size={13} /> {errore}</span>}
      <p className="range-hint">
        L'avviso arriva anche ad app chiusa, nelle due fasce qui sopra, e solo se quel giorno
        manca davvero qualcosa. Si attiva su ogni telefono separatamente: quello del titolare e
        il tablet della cucina sono due dispositivi diversi.
      </p>
    </div>
  );
}
