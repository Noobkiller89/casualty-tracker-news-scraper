import axios from "axios";

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "";
const API_PORT = "4000";

const SECTORES_QUITO = /\b(quito|quitumbe|carcelén|carcelen|carapungo|cumbay[aá]|tumbaco|conocoto|sangolqu[ií]|guaman[ií]|chillogallo|los chillos|mitad del mundo|calder[oó]n|el ejido|la mar[ií]n|solanda|la ecuatoriana|guayllabamba|nay[oó]n|puembo|pifo|yaruqu[ií]|el quinche|tababela|calacal[ií]|nono|pacto|gualea|nanegalito|nanegal|chimbacalle|la floresta|guapulo|gu[aá]pulo|la magdalena|san bartolo|el recreo|villa flora|el condado|cotocollao|ponceano|jipijapa|el bat[aá]n|la carolina|la mariscal|san juan|el tejar|san roque|panecillo|centro hist[oó]rico|san blas|la tola|san marcos|la recoleta|loma grande|la vicentina|chilibulo|el calzado|menas|lucha de los pobres|sim[oó]n bol[ií]var|mariscal sucre|ruta viva|rumi[nñ]ahui|autopista al[oó]ag|v[ií]a al[oó]ag|av\.\s+am[eé]rica|av\.\s+patria|10 de agosto|maldonado|panamericana norte|panamericana sur|av\.\s+col[oó]n|interoce[aá]nica)\b/i;

const REGEX_FUERA = /\b(en|vía|via|cantón|canton|provincia de|sector|sector de)\s+(?:la\s+)?(guayaquil|cuenca|loja|riobamba|ambato|ibarra|manta|portoviejo|esmeraldas|machala|quevedo|santo domingo|babahoyo|tulcán|tulcan|latacunga|guaranda|salinas|tena|puyo|macas|zamora|coca|lago agrio|santa elena|licán|lican|guamote|saraguro|flavio alfaro|pedro vicente maldonado|pedro carbo|daule|milagro|durán|duran|colta|alausí|alausi|chone|quinindé|quininde|bahía|bahia|salcedo|azuay|chimborazo|manabí|manabi|guayas|tungurahua|cotopaxi|imbabura|carchi|el oro|los ríos|los rios|esmeraldas|pastaza|napo|sucumbíos|sucumbios|morona|zamora|orellana|bolívar|bolivar|cañar|canar|santa elena|el durazno|durazno loma|catamayo|molleturo|azuay|chimborazo|cañar|loja|el oro|guayas|manabi|los rios)\b/i;

function isLocationQuito(title, url, text) {
  const fullText = `${title || ""} ${url || ""} ${text || ""}`.toLowerCase();
  
  if (!SECTORES_QUITO.test(fullText)) {
    return false;
  }

  if (REGEX_FUERA.test(fullText)) {
    const esRutaInterprovincial = /\b(ruta|viajaba de|viajaba hacia|con destino a|destino)\s+([a-zA-Záéíóúüñ\s]+)\b/i.test(fullText);
    const ocurrioEnQuito = /\b(en quito|choque en quito|accidente en quito|atropellado en quito|atropello en quito|arrollado en quito|volcamiento en quito)\b/i.test(fullText);
    if (esRutaInterprovincial && ocurrioEnQuito) {
      return true;
    }
    return false;
  }

  return true;
}

function isBusIncident(title, text, operadoraId) {
  const fullText = `${title || ""} ${text || ""}`.toLowerCase();
  const esBus = /\b(bus|buses|buseta|busetas|autobús|autobus|trolebús|trolebus|metrobús|metrobus|ecovía|ecovia|cooperativa|coop|transporte(?: publico| público| urbano| interprovincial))\b/i.test(fullText);
  const hasOp = operadoraId && operadoraId !== "no-identificada";
  return esBus || hasOp;
}

async function runCleanup() {
  console.log("Fetching incidents from API...");
  const resp = await axios.get(`http://localhost:${API_PORT}/api/admin/incidentes?limit=1000`, {
    headers: { "x-admin-password": ADMIN_PASSWORD }
  });
  const incidents = resp.data;
  console.log(`Loaded ${incidents.length} incidents.`);

  let toDelete = [];

  for (const inc of incidents) {
    const quito = isLocationQuito(inc.titulo_noticia, inc.fuente_url, inc.texto);
    const bus = isBusIncident(inc.titulo_noticia, inc.texto, inc.operadora_id);

    if (!quito || !bus) {
      const reason = !quito && !bus ? "No Quito & No Bus" : (!quito ? "No Quito" : "No Bus");
      console.log(`[DELETE MARK] Incident ${inc.id} (${reason})`);
      console.log(`  Title: ${inc.titulo_noticia}`);
      console.log(`  URL: ${inc.fuente_url}\n`);
      toDelete.push(inc.id);
    }
  }

  console.log(`Found ${toDelete.length} incidents to delete out of ${incidents.length}.`);

  if (toDelete.length === 0) {
    console.log("Nothing to delete.");
    return;
  }

  console.log("Proceeding with transactional deletes...");
  for (const id of toDelete) {
    try {
      await axios.delete(`http://localhost:${API_PORT}/api/admin/incidentes/${id}`, {
        headers: { "x-admin-password": ADMIN_PASSWORD }
      });
      console.log(`Deleted incident: ${id}`);
    } catch (e) {
      console.error(`Failed to delete incident ${id}:`, e.message);
    }
  }

  console.log("Cleanup finished successfully!");
}

runCleanup().catch(console.error);
