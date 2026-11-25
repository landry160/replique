// Document hors écran : la traduction intégrée de Chrome (gratuite, sur l'ordinateur).
const traducteurs = new Map();

async function traduire({ de, vers, textes }) {
  if (typeof Translator === 'undefined') return { ok: false, code: 'indisponible' };
  const cle = de + '>' + vers;
  let t = traducteurs.get(cle);
  if (!t) {
    const dispo = await Translator.availability({ sourceLanguage: de, targetLanguage: vers });
    if (dispo === 'unavailable') return { ok: false, code: 'indisponible' };
    if (dispo !== 'available') return { ok: false, code: 'a-preparer' };
    t = await Translator.create({ sourceLanguage: de, targetLanguage: vers });
    traducteurs.set(cle, t);
  }
  const res = [];
  for (const x of textes || []) res.push(await t.translate(String(x)));
  return { ok: true, textes: res };
}

chrome.runtime.onMessage.addListener((msg, exp, repondre) => {
  if (!msg || msg.cible !== 'traduction') return;
  traduire(msg).then(repondre, (e) => repondre({ ok: false, code: 'erreur', erreur: String(e && e.message || e) }));
  return true;
});
