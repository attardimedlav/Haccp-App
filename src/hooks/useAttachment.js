import { supabase } from "../supabaseClient";

// Carica un file nel bucket "attachments", dentro la cartella dell'azienda.
// Ritorna il "path" da salvare nel database (non l'URL: il bucket è privato).
export async function uploadAttachment(companyId, file) {
  const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, "_");
  const path = `${companyId}/${Date.now()}-${safeName}`;
  const { error } = await supabase.storage.from("attachments").upload(path, file);
  if (error) throw error;
  return path;
}

// Genera un link temporaneo (1 ora) per scaricare/visualizzare un allegato privato.
export async function getAttachmentUrl(path) {
  if (!path) return null;
  const { data, error } = await supabase.storage.from("attachments").createSignedUrl(path, 3600);
  if (error) return null;
  return data.signedUrl;
}

// Cancella dall'archivio un allegato che non serve più a nessuno.
//
// Il file si tocca SOLO se nessuna riga del database lo nomina più. La
// domanda non si può fare dal browser: lo stesso file può essere nominato
// dalla riga di un'altra azienda — i prodotti condivisi sono il caso tipico
// — e quelle righe l'utente non ha il diritto di leggerle. Chiedendo di qui
// la risposta sarebbe "non lo usa nessuno" e il file sparirebbe sotto i piedi
// di chi lo sta ancora usando. Risponde il database, che vede tutto.
//
// Non solleva mai: la pulizia dell'archivio non deve mai far fallire
// l'operazione che l'ha chiesta. Nel peggiore dei casi resta un file di
// troppo, che è il male minore fra i due.
export async function removeAttachmentIfUnused(path) {
  if (!path) return false;
  try {
    const { data: citato, error } = await supabase.rpc("file_ancora_citato", { p: path });
    // Errore nella verifica, o risposta affermativa: non si tocca niente.
    if (error || citato !== false) return false;
    const { error: delError } = await supabase.storage.from("attachments").remove([path]);
    return !delError;
  } catch {
    return false;
  }
}

// Stessa cosa per più allegati: li esamina uno per uno e non si ferma al
// primo che non si può togliere.
export async function removeAttachmentsIfUnused(paths) {
  const elenco = (paths || []).filter(Boolean);
  if (!elenco.length) return 0;
  let tolti = 0;
  for (const path of elenco) {
    if (await removeAttachmentIfUnused(path)) tolti += 1;
  }
  return tolti;
}
