import React from "react";
import { useTable } from "../hooks/useTable";
import { useAuth } from "../AuthContext";

// Chi ha lavorato.
//
// Prima il nome si scriveva a mano a ogni registrazione, con le mani sporche
// e di fretta. Il risultato prevedibile: restava quello proposto, cioe' il
// responsabile HACCP, anche quando ad aver lavorato era un altro. Un registro
// che dice il nome sbagliato e' peggio di un registro che non lo dice.
//
// I nomi arrivano dall'anagrafica dei dipendenti, piu' il responsabile HACCP
// e quelli gia' usati in passato su quella scheda: si tocca e basta. Il campo
// resta scrivibile di proposito, perche' in cucina capita chi in anagrafica
// non c'e' ancora, e una scheda che si blocca su di lui e' una scheda che non
// viene compilata.
//
// L'ultimo nome scelto resta nel browser, non nel database: e' una comodita'
// di quel telefono, non un dato dell'azienda. Se il browser lo rifiuta
// (finestra anonima, memoria piena) non succede niente: si riparte dal campo
// vuoto, che e' esattamente come funzionava prima.

const MEMORIA = "cardine-chi-ha-lavorato";

export function ultimoOperatore() {
  try {
    return localStorage.getItem(MEMORIA) || "";
  } catch {
    return "";
  }
}

export function ricordaOperatore(nome) {
  try {
    const pulito = (nome || "").trim();
    if (pulito) localStorage.setItem(MEMORIA, pulito);
  } catch {
    /* il browser non vuole: pazienza, non e' un dato che si perde */
  }
}

export default function ChiHaLavorato({
  value,
  onChange,
  etichetta = "Chi ha lavorato",
  placeholder = "oppure scrivi un nome",
  altriNomi = [],
  stileCampo,
  style,
}) {
  const { company } = useAuth();
  const { items: employees } = useTable("employees", company?.id);

  const nomi = [...new Set([
    ...employees.map((e) => `${e.first_name || ""} ${e.last_name || ""}`.trim()),
    (company?.haccp_manager || "").trim(),
    ...altriNomi,
  ].map((n) => (n || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "it"));

  const scelto = (value || "").trim().toLowerCase();

  const scegli = (nome) => {
    onChange(nome);
    ricordaOperatore(nome);
  };

  return (
    <label className="field-label" style={style}>
      {etichetta}
      {nomi.length > 0 && (
        <div className="chi-nomi">
          {nomi.map((n) => (
            <button
              key={n}
              type="button"
              className={"chi-nome" + (n.toLowerCase() === scelto ? " attivo" : "")}
              onClick={() => scegli(n)}
            >
              {n}
            </button>
          ))}
        </div>
      )}
      <input
        type="text"
        className="full-input"
        style={stileCampo}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => ricordaOperatore(e.target.value)}
      />
    </label>
  );
}
