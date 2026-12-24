// Informativa al personale sul trattamento dei dati personali (art. 13 GDPR).
//
// Perche' sta nell'app e non in una cartella del consulente.
//
// L'applicazione scrive il nome del lavoratore accanto a ogni controllo che
// esegue, conserva i suoi attestati e il giudizio di idoneita'. Informarlo e'
// obbligo del TITOLARE, cioe' del cliente — non nostro. Ma e' il nostro
// servizio a rendere necessaria quell'informativa, e un obbligo che il
// cliente non ha modo materiale di assolvere non lo assolve nessuno.
//
// Il testo vive qui, in un posto solo, nella stessa forma della procedura
// delle registrazioni: blocchi { t, x }, impaginati altrove. Cosi' se un
// domani finira' anche dentro il manuale, non ci saranno due versioni che si
// contraddicono.
//
// I dati dell'azienda si sostituiscono qui: il cliente non deve riempire
// nessuno spazio a penna, perche' uno spazio bianco resta bianco.

// La versione del testo. Si alza OGNI VOLTA che il testo cambia, anche per
// una virgola: la ricevuta firmata conserva versione e impronta, e se il
// testo cambia senza cambiare versione due ricevute diverse dichiarano di
// essere la stessa cosa.
export const VERSIONE_INFORMATIVA = "1.0";

export const TITOLO_INFORMATIVA =
  "Informativa al personale sul trattamento dei dati personali";

export const SOTTOTITOLO_INFORMATIVA =
  "art. 13 del Regolamento (UE) 2016/679";

// Il responsabile e' sempre lo stesso: siamo noi. Sta scritto qui e non in
// un campo dell'azienda perche' e' un dato del servizio, non del cliente.
const RESPONSABILE =
  "Attardi Mary Stella, Via del Carabiniere 1, 95030 Gravina di Catania (CT), "
  + "P.IVA 01266080868";

export function testoInformativaLavoratori(azienda = {}) {
  const blocchi = [];

  // L'intestazione del titolare. Si prende quello che c'e': una riga con un
  // campo vuoto in mezzo e' peggio di una riga piu' corta.
  const sede = azienda.sede_legale || azienda.sede_operativa || azienda.indirizzo || "";
  const recapito = azienda.email || azienda.pec || "";
  const identificazione = [
    azienda.name || "l'impresa",
    sede,
    azienda.piva ? "P.IVA " + azienda.piva : "",
  ].filter(Boolean).join(", ") + ".";

  blocchi.push({ t: "h", x: "Chi tratta i tuoi dati" });
  blocchi.push({ t: "p", x: "Titolare del trattamento: " + identificazione });
  if (recapito) {
    blocchi.push({ t: "p", x: "Per ogni richiesta relativa ai tuoi dati puoi scrivere a: " + recapito + "." });
  } else {
    blocchi.push({ t: "p", x: "Per ogni richiesta relativa ai tuoi dati puoi rivolgerti al titolare dell'impresa, ai recapiti aziendali." });
  }

  blocchi.push({ t: "h", x: "Perché trattiamo i tuoi dati" });
  blocchi.push({ t: "p", x: "Perché la legge ci obbliga a farlo. Due normative in particolare:" });
  blocchi.push({ t: "b", x: "il Regolamento CE 852/2004 sull'igiene degli alimenti, che impone di tenere registrazioni dei controlli e di poter dimostrare chi li ha eseguiti;" });
  blocchi.push({ t: "b", x: "il D.Lgs. 81/08 sulla salute e sicurezza sul lavoro, che impone la formazione, le nomine, la sorveglianza sanitaria e la conservazione dei relativi documenti." });
  blocchi.push({ t: "p", x: "La base giuridica è l'adempimento di obblighi di legge (art. 6 par. 1 lett. c del Regolamento), non il tuo consenso: questi trattamenti si fanno comunque, e non ti viene chiesto di autorizzarli. Per i dati relativi all'idoneità alla mansione la base è l'art. 9 par. 2 lett. b) e h), che riguarda gli obblighi in materia di diritto del lavoro e di medicina del lavoro." });

  blocchi.push({ t: "h", x: "Quali dati trattiamo" });
  blocchi.push({ t: "b", x: "Chi sei: nome, cognome, codice fiscale, data e luogo di nascita, mansione, reparto, data di assunzione e di cessazione." });
  blocchi.push({ t: "b", x: "La tua formazione: corsi frequentati, date, ore, attestati, scadenze degli aggiornamenti." });
  blocchi.push({ t: "b", x: "I ruoli che ricopri ai fini della sicurezza — preposto, addetto al primo soccorso o antincendio, rappresentante dei lavoratori — e le relative nomine." });
  blocchi.push({ t: "b", x: "Il giudizio di idoneità alla mansione rilasciato dal medico competente, con la data della visita e la scadenza. Nient'altro: il datore di lavoro non riceve e non registra diagnosi, patologie o referti. La cartella sanitaria e di rischio la custodisce il medico competente, ed è coperta dal segreto professionale (art. 25 D.Lgs. 81/08)." });
  blocchi.push({ t: "b", x: "Il tuo nome accanto ai controlli che esegui. Quando registri una temperatura, una sanificazione, un giro di monitoraggio o una preparazione, il sistema annota chi l'ha fatto: serve a dimostrare che il controllo è stato eseguito e da chi, ed è quanto richiede il piano di autocontrollo." });
  blocchi.push({ t: "b", x: "La tua firma, quando è richiesta su un documento o su un registro." });

  blocchi.push({ t: "h", x: "L'applicazione è uno strumento di lavoro" });
  blocchi.push({ t: "p", x: "L'applicazione che usi per registrare i controlli è uno strumento utilizzato per rendere la prestazione lavorativa ai sensi dell'art. 4 comma 2 della legge 300/1970 (Statuto dei lavoratori): come tale non richiede accordo sindacale né autorizzazione." });
  blocchi.push({ t: "p", x: "Non è un sistema di controllo a distanza: non rileva la tua posizione, non misura i tempi di lavoro, non produce classifiche o valutazioni del rendimento. Registra che cosa è stato controllato, quando e da chi, perché senza quel dato il registro non vale nulla." });
  blocchi.push({ t: "p", x: "Questa informativa, insieme alle istruzioni d'uso che ti vengono date, assolve all'obbligo di adeguata informazione previsto dall'art. 4 comma 3 dello Statuto. Come quella norma prevede, le informazioni raccolte sono utilizzabili a tutti i fini connessi al rapporto di lavoro, nel rispetto della disciplina sulla protezione dei dati personali." });

  blocchi.push({ t: "h", x: "Dove stanno e chi li vede" });
  blocchi.push({ t: "p", x: "I dati sono tenuti nell'applicazione web fornita dal consulente " + RESPONSABILE + ", che agisce come responsabile del trattamento con atto di nomina scritto." });
  blocchi.push({ t: "p", x: "Vi accedono: il titolare dell'impresa e le persone da lui autorizzate, il consulente e, per i soli dati che lo riguardano, il medico competente." });
  blocchi.push({ t: "p", x: "La base di dati e i file sono conservati su server situati nell'Unione europea (Francoforte, Germania), con copie di sicurezza periodiche custodite dal consulente. Quando un documento viene caricato per la lettura automatica dei dati, il suo contenuto è trasmesso a un fornitore situato negli Stati Uniti, sulla base delle clausole contrattuali tipo approvate dalla Commissione europea." });
  blocchi.push({ t: "p", x: "I tuoi dati possono inoltre essere comunicati agli organi di vigilanza — ASP, Ispettorato nazionale del lavoro, INAIL — quando li richiedono nell'esercizio delle loro funzioni. Non sono diffusi e non sono ceduti a terzi per finalità diverse." });

  blocchi.push({ t: "h", x: "Per quanto tempo" });
  blocchi.push({ t: "b", x: "registrazioni dell'autocontrollo: 2 anni;" });
  blocchi.push({ t: "b", x: "attestati di formazione, nomine e giudizi di idoneità: per tutta la durata del rapporto di lavoro e 5 anni dalla cessazione, o il maggior termine previsto dalla legge in casi particolari;" });
  blocchi.push({ t: "b", x: "anagrafica: 5 anni dalla cessazione del rapporto." });

  blocchi.push({ t: "h", x: "I tuoi diritti" });
  blocchi.push({ t: "p", x: "Puoi chiedere in qualsiasi momento di accedere ai tuoi dati, di rettificarli se sono sbagliati, di ottenerne la cancellazione o la limitazione quando la legge non ci obbliga a conservarli, e di riceverli in un formato leggibile. Puoi opporti al trattamento per motivi legati alla tua situazione particolare, fermi restando gli obblighi di legge." });
  blocchi.push({ t: "p", x: "Per esercitarli scrivi al titolare ai recapiti in testa a questa informativa: la risposta ti arriva entro un mese. Se ritieni che i tuoi dati siano trattati in violazione del Regolamento puoi proporre reclamo al Garante per la protezione dei dati personali (www.garanteprivacy.it) o ricorrere all'autorità giudiziaria." });

  blocchi.push({ t: "h", x: "Una cosa che non facciamo" });
  blocchi.push({ t: "p", x: "Non prendiamo decisioni che ti riguardano in modo esclusivamente automatizzato (art. 22 del Regolamento): nessun sistema decide da solo sulla tua idoneità, sulla tua formazione o sul tuo rapporto di lavoro. Gli avvisi che l'applicazione produce sono promemoria rivolti al datore di lavoro, non decisioni." });

  return blocchi;
}

// Il testo in chiaro, nell'ordine in cui e' mostrato e firmato: e' questo che
// viene impresso nell'impronta conservata con la firma. Non si formatta e non
// si abbellisce — deve essere riproducibile identico fra un anno.
export function testoPiano(azienda = {}) {
  return testoInformativaLavoratori(azienda)
    .map((b) => (b.t === "h" ? "## " + b.x : b.t === "b" ? "- " + b.x : b.x))
    .join("\n");
}

// SHA-256 del testo consegnato, in esadecimale. La stessa impronta che l'app
// gia' usa per i documenti accettati dall'OSA.
export async function improntaInformativa(azienda = {}) {
  const dati = new TextEncoder().encode(testoPiano(azienda));
  const buf = await crypto.subtle.digest("SHA-256", dati);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
