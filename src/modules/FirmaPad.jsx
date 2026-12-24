import React, { useEffect, useRef, useState } from "react";

// Firma con la tavoletta grafica (es. Huion H420), con la penna di un tablet
// o con il mouse.
//
// Portato dall'app di sorveglianza sanitaria, dove e' in uso: la tavoletta si
// comporta come un puntatore, quindi si usano gli eventi "pointer" del
// browser, con la pressione quando il dispositivo la riporta.
//
// SI CONSERVA SOLO L'IMMAGINE della firma. Velocita' del tratto, tempi e
// pressione istante per istante sarebbero dati biometrici — categoria
// particolare dell'art. 9 — e per una ricevuta non servono a niente. Chi un
// domani volesse registrarli per "rendere la firma piu' sicura" sappia che
// cambierebbe la natura del dato trattato.

function ritaglia(canvas) {
  const ctx = canvas.getContext("2d");
  const { width: W, height: H } = canvas;
  const d = ctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y += 2) {
    for (let x = 0; x < W; x += 2) {
      if (d[(y * W + x) * 4 + 3] > 20) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return null;
  const m = 12;
  x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m);
  x1 = Math.min(W, x1 + m); y1 = Math.min(H, y1 + m);
  const sc = Math.min(1, 700 / (x1 - x0), 240 / (y1 - y0));
  const out = document.createElement("canvas");
  out.width = Math.round((x1 - x0) * sc);
  out.height = Math.round((y1 - y0) * sc);
  out.getContext("2d").drawImage(canvas, x0, y0, x1 - x0, y1 - y0, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

// Il riquadro occupa TUTTO lo schermo, a schermo intero: la tavoletta
// corrisponde di base a tutto il monitor, quindi ogni punto della tavoletta
// cade dentro il riquadro e la firma non puo' "uscire" dal foglio.
export default function FirmaPad({ titolo, chi, chiudi, conferma }) {
  const dlg = useRef(null);
  const ref = useRef(null);
  const ultimo = useRef(null);
  const [vuota, setVuota] = useState(true);
  const [penna, setPenna] = useState("");

  useEffect(() => {
    // Prima lo schermo intero, poi la finestra: cosi' la finestra della firma
    // resta sopra a tutto.
    const d = dlg.current;
    const el = document.documentElement;
    const eraFull = !!document.fullscreenElement;
    const mostra = () => { if (d && !d.open) d.showModal(); };
    if (!eraFull && el.requestFullscreen) el.requestFullscreen().then(mostra, mostra);
    else mostra();

    const c = ref.current;
    const adatta = () => {
      const r = window.devicePixelRatio || 1;
      const w = Math.round(c.clientWidth * r);
      const h = Math.round(c.clientHeight * r);
      if (!w || !h || (c.width === w && c.height === h)) return;
      const vecchio = c.width
        ? (() => {
            const t = document.createElement("canvas");
            t.width = c.width; t.height = c.height;
            t.getContext("2d").drawImage(c, 0, 0);
            return t;
          })()
        : null;
      c.width = w; c.height = h;
      const ctx = c.getContext("2d");
      ctx.setTransform(r, 0, 0, r, 0, 0);
      ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#1d3c32";
      if (vecchio) {
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(vecchio, 0, 0, w, h); ctx.restore();
      }
    };
    adatta();
    const ro = new ResizeObserver(adatta);
    ro.observe(c);
    return () => {
      ro.disconnect();
      if (!eraFull && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  const punto = (e) => {
    const b = ref.current.getBoundingClientRect();
    return {
      x: e.clientX - b.left,
      y: e.clientY - b.top,
      p: e.pointerType === "mouse" || !e.pressure ? 0.5 : e.pressure,
    };
  };
  const giu = (e) => {
    e.preventDefault();
    ref.current.setPointerCapture(e.pointerId);
    ultimo.current = punto(e);
    setPenna(e.pointerType === "pen" ? "penna" : e.pointerType === "touch" ? "dito" : "mouse");
  };
  const muovi = (e) => {
    if (!ultimo.current) return;
    const ctx = ref.current.getContext("2d");
    for (const ev of (e.getCoalescedEvents ? e.getCoalescedEvents() : [e])) {
      const p = punto(ev), a = ultimo.current;
      ctx.lineWidth = 2 + 4 * ((a.p + p.p) / 2);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      ultimo.current = p;
    }
    setVuota(false);
  };
  const su = () => { ultimo.current = null; };
  const cancella = () => {
    const c = ref.current;
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    setVuota(true);
  };
  const ok = () => { const img = ritaglia(ref.current); if (img) conferma(img); };

  return (
    <dialog ref={dlg} className="firma-schermo" onCancel={(e) => { e.preventDefault(); chiudi(); }}>
      <div className="firma-testa">
        <b>{titolo}</b>
        {chi && <span> — firma di <b>{chi}</b></span>}
        <span className="firma-nota">
          {penna
            ? " · strumento: " + penna + (penna === "penna" ? " (con pressione)" : "")
            : " · tutta la tavoletta corrisponde a tutto lo schermo: firma grande, al centro"}
        </span>
      </div>
      <div className="firma-area">
        <canvas
          ref={ref}
          className="firma-canvas"
          onPointerDown={giu}
          onPointerMove={muovi}
          onPointerUp={su}
          onPointerCancel={su}
          aria-label="Riquadro per la firma"
        />
        {vuota && <span className="firma-guida">Firma qui</span>}
        <span className="firma-linea" />
      </div>
      <div className="firma-piede">
        <span className="firma-nota">Si conserva solo l'immagine della firma.</span>
        <span className="firma-spazio" />
        <button type="button" className="btn-secondary" onClick={chiudi}>Annulla</button>
        <button type="button" className="btn-secondary" onClick={cancella} disabled={vuota}>Cancella e rifai</button>
        <button type="button" className="btn-primary" onClick={ok} disabled={vuota}>Conferma la firma</button>
      </div>
    </dialog>
  );
}
