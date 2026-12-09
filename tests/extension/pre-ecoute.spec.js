// Étape « à l'heure, comme Netflix » : la pré-écoute transcrit le son déjà chargé par le lecteur,
// pour que chaque sous-titre soit prêt AVANT la réplique et commence avec la voix.
// La fausse API de Groq repère les moments de parole dans l'extrait reçu et renvoie « Réplique entendue N ».
import { test, expect, REPLIQUES, DUREE, FAUSSE_API, SERVEUR, ongletDe, envoyer, adressesDesCadres, reglerStockage, texteSousTitre, vueSousTitre, allerA, journalApi } from './fixture.js';

const PRECIS = { actif: true, source: 'auto', moteur: 'precis', langueFilm: 'en', langueSous: 'en' };

async function verifierPreEcoute(page, fond, onglet) {
  await page.evaluate(() => document.querySelector('video').play());
  // Attendre que 25 s de film soient couvertes
  await expect.poll(async () => {
    const d = await envoyer(fond, onglet, { type: 'debogage' });
    return d && d.pre && d.pre.couverts.length ? Math.max(...d.pre.couverts.map((c) => c[1])) : 0;
  }, { timeout: 40_000, intervals: [500] }).toBeGreaterThan(25);

  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.mode).toBe('precis');

  // Chaque réplique a un sous-titre qui commence avec la voix (à 0,25 s près)
  const ecarts = [];
  for (const r of REPLIQUES.filter((x) => x.debut < 24)) {
    const c = d.repliques.reduce((m, x) => (Math.abs(x.debut - r.debut) < Math.abs(m.debut - r.debut) ? x : m), { debut: Infinity });
    ecarts.push(+(c.debut - r.debut).toFixed(2));
  }
  console.log('Écart sous-titre / voix (s) :', ecarts.join(' '));
  for (const e of ecarts) expect(Math.abs(e)).toBeLessThanOrEqual(0.25);

  // Et il était prêt avant que la voix arrive (pretA = moment de la vidéo où il a été ajouté)
  const enRetard = d.repliques.filter((c) => c.debut > 5 && c.pretA > c.debut - 0.5);
  console.log('Avance moyenne (s) :', (d.repliques.filter((c) => c.debut > 5).reduce((s, c) => s + (c.debut - c.pretA), 0) / Math.max(1, d.repliques.filter((c) => c.debut > 5).length)).toFixed(1));
  expect(enRetard).toEqual([]);

  // L'affichage suit l'horloge de la vidéo
  await page.evaluate(() => document.querySelector('video').pause());
  await allerA(page, 14.6);
  await expect.poll(() => texteSousTitre(page)).toMatch(/Réplique entendue/);
  await allerA(page, 12.6);   // silence entre deux répliques
  await expect.poll(() => texteSousTitre(page)).toBe('');

  // Tout le film chargé finit par être traité, y compris la pause de 18 s (témoin : un extrait muet a été écarté)
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => {
    const x = await envoyer(fond, onglet, { type: 'debogage' });
    return x.pre.couverts.length ? Math.max(...x.pre.couverts.map((c) => c[1])) : 0;
  }, { timeout: 40_000, intervals: [500] }).toBeGreaterThan(DUREE - 1.5);
  const fin = await envoyer(fond, onglet, { type: 'debogage' });
  expect(fin.pre.journal.silences).toBeGreaterThanOrEqual(1);

  // Ce que Groq a reçu : des extraits de 0,3 à 14 s, jamais de silence seul
  const extraits = (await journalApi()).filter((j) => j.type === 'transcription');
  console.log('Extraits envoyés :', extraits.map((j) => j.duree + ' s').join(', '));
  expect(extraits.length).toBeGreaterThanOrEqual(2);
  for (const j of extraits) {
    expect(j.duree).toBeGreaterThan(0.3);
    expect(j.duree).toBeLessThanOrEqual(14.2);
    expect(j.zones).toBeGreaterThan(0);
    expect(j.modele).toBe('whisper-large-v3-turbo');
    expect(j.langue).toBe('en');
  }
}

test('Pré-écoute, son à part (activée après le chargement) : prêts avant la voix et calés', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/master.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  const etat = await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  expect(etat.mode).toBe('precis');
  await verifierPreEcoute(page, fond, onglet);
});

test('Pré-écoute, image et son mélangés (site déjà activé) : démarre seule à la lecture', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API, sites: { '127.0.0.1': PRECIS } });
  await page.goto('/pages/hls.html?flux=/medias/hls-opus/master.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await verifierPreEcoute(page, fond, onglet);
});

test('Pré-écoute, son WebM coupé n’importe où (comme YouTube) : prêts avant la voix et calés', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/webm.html');
  await page.waitForFunction(() => window.__lecteur.fini && document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/webm.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  const etat = await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  expect(etat.mode).toBe('precis');
  await verifierPreEcoute(page, fond, onglet);
});

test('Pré-écoute avec traduction : anglais vers français', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/master.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  // Langue du film en « auto » : Whisper la reconnaît seul (ici : anglais) ; confirmée par deux extraits, elle lui est
  // ensuite imposée ; et on traduit vers le français
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueFilm: 'auto', langueSous: 'fr' } });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await envoyer(fond, onglet, { type: 'debogage' })).repliques.length, { timeout: 30_000 }).toBeGreaterThan(3);
  await expect.poll(async () => (await journalApi()).some((j) => j.type === 'transcription' && j.langue === 'en'), { timeout: 30_000 }).toBe(true);
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  for (const c of d.repliques) { expect(c.texte.startsWith('[fr]Réplique entendue')).toBe(true); expect(c.orig).toMatch(/^Réplique entendue/); }
  expect(d.langueFilm).toBe('en');
  const transcriptions = (await journalApi()).filter((j) => j.type === 'transcription');
  expect(transcriptions[0].langue).toBeNull();   // d'abord, Whisper reconnaît seul
  for (const j of transcriptions) expect([null, 'en']).toContain(j.langue);
  const trad = (await journalApi()).filter((j) => j.type === 'traduction');
  expect(trad.length).toBeGreaterThan(0);
  expect(trad[0]).toMatchObject({ cible: 'fr', modele: 'openai/gpt-oss-120b', forme: 'schema', strict: true, raisonnement: 'low', raisonnementRendu: false, numerotees: true });
  await page.evaluate(() => document.querySelector('video').pause());
  await allerA(page, 5.6);
  await expect.poll(() => texteSousTitre(page)).toMatch(/^\[fr\]Réplique entendue/);
  // Traduite, la réplique n'a plus les mots de la voix (même s'ils sont aussi nombreux) : pas de mot allumé.
  // (Le test suivant montre l'inverse, sans traduction.)
  expect((await vueSousTitre(page)).classes).toEqual(['boite', 'signature']);
});

// Vu le 24 nov. sur un film en français : « Traduction indisponible » alors que rien n'était à traduire. Un extrait
// (musique, bruit) que Whisper croit entendre dans une autre langue ne doit rien faire traduire.
test('Pré-écoute : un extrait « entendu » dans une autre langue ne fait rien traduire ni inventer (« [en …] », question du 2 déc.) ; la langue confirmée est imposée', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: SERVEUR + '/groq-nn/openai/v1' });
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/master.m3u8');   // titre de la page en français
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueFilm: 'auto', langueSous: 'fr' } });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await journalApi()).some((j) => j.type === 'transcription' && j.langue === 'fr'), { timeout: 30_000 }).toBe(true);
  const journal = await journalApi();
  const transcriptions = journal.filter((j) => j.type === 'transcription');
  expect(transcriptions[0].entendue).toBe('nynorsk');                       // témoin : le premier extrait est bien mal entendu…
  expect(journal.filter((j) => j.type === 'traduction')).toEqual([]);         // …et rien n'est envoyé à traduire
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(d.repliques.length).toBeGreaterThan(0);
  // L'extrait « norvégien » : une seule mention, jamais traduite ; tout le reste : les phrases, telles quelles
  const autres = d.repliques.filter((c) => c.autreLangue);
  expect(autres.map((c) => [c.texte, c.autreLangue])).toEqual([['[en norvégien nynorsk]', 'nn']]);
  for (const c of d.repliques) expect(c.orig).toBeNull();
  for (const c of d.repliques.filter((x) => !x.autreLangue)) expect(c.texte).toMatch(/^Réplique entendue/);
  expect(d.langueFilm).toBe('fr');
  expect(d.message).not.toMatch(/Traduction/);
});

// Le vote : un seul extrait mal entendu (intro musicale « entendue » en anglais) ne fait pas basculer tout un film
// français en anglais ; la langue n'est retenue, puis imposée à Whisper, qu'une fois confirmée.
test('Pré-écoute : une intro « entendue » en anglais ne fait pas passer tout le film français en anglais', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: SERVEUR + '/groq-en/openai/v1' });
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/master.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueFilm: 'auto', langueSous: 'fr' } });
  await page.evaluate(() => document.querySelector('video').play());
  await expect.poll(async () => (await journalApi()).some((j) => j.type === 'transcription' && j.langue === 'fr'), { timeout: 40_000 }).toBe(true);
  const transcriptions = (await journalApi()).filter((j) => j.type === 'transcription');
  expect(transcriptions[0].entendue).toBe('english');   // témoin : le premier extrait est bien « entendu » en anglais
  expect(transcriptions.filter((j) => j.langue === 'en')).toEqual([]);   // jamais imposé à tout le film
  expect((await envoyer(fond, onglet, { type: 'debogage' })).langueFilm).toBe('fr');
});

// Style « Signature » : le mot prononcé s'allume en cuivre, les mots à venir attendent, estompés
test('Pré-écoute : le mot prononcé s’allume, au rythme de la voix', async ({ page, fond }) => {
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/master.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  await page.evaluate(() => document.querySelector('video').play());
  let c = null;
  await expect.poll(async () => {
    const d = await envoyer(fond, onglet, { type: 'debogage' });
    c = d.repliques.find((x) => x.debut > 9 && x.mots && x.mots.length === 3 && x.mots[1] - x.mots[0] < 0.9) || null;
    return !!c;
  }, { timeout: 30_000 }).toBe(true);
  await page.evaluate(() => document.querySelector('video').pause());
  const etats = async () => { const v = await vueSousTitre(page); return v.mots.map((m) => (m.courant ? 'C' : m.dit ? 'D' : '-')).join(''); };
  await allerA(page, c.mots[0] + 0.06);
  await expect.poll(etats).toBe('C--');
  expect((await vueSousTitre(page)).classes).toEqual(['boite', 'signature', 'suivi']);
  await allerA(page, c.mots[1] + 0.06);
  await expect.poll(etats).toBe('DC-');
  await allerA(page, c.mots[2] + 0.06);
  await expect.poll(etats).toBe('DDC');
  await allerA(page, c.mots[1] + 0.06);   // on recule : le mot d'avant se rallume
  await expect.poll(etats).toBe('DC-');
  // Recalé de +1 s (boutons du panneau) : la réplique et ses mots suivent ensemble
  await envoyer(fond, onglet, { type: 'decalage', valeur: 1 });
  await allerA(page, c.mots[0] + 1.06);
  await expect.poll(etats).toBe('C--');
});

// Demande du 24 nov. (essai sur YouTube) : le son arrive par petits bouts ; il ne faut pas en faire des extraits d'une seconde
test('Pré-écoute, son qui arrive en continu par petits bouts : des extraits de plusieurs secondes, pas des miettes', async ({ page, fond }) => {
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/webm.html?morceau=4000&attente=70&depart=attendre');
  await page.waitForFunction(() => !!window.__lecteur);
  const onglet = await ongletDe(fond, '/pages/webm.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  const etat = await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  expect(etat.mode).toBe('precis');
  await page.evaluate(() => window.__lecteur.partir());   // le lecteur charge maintenant, 4 Ko (≈ 0,9 s de son) à la fois
  await page.waitForFunction(() => window.__lecteur.fini, null, { timeout: 30_000 });
  expect(await page.evaluate(() => window.__lecteur.morceaux)).toBeGreaterThan(80);   // témoin : bien des petits bouts
  await expect.poll(async () => {
    const x = await envoyer(fond, onglet, { type: 'debogage' });
    return x.pre.couverts.length ? Math.max(...x.pre.couverts.map((c) => c[1])) : 0;
  }, { timeout: 40_000, intervals: [500] }).toBeGreaterThan(DUREE - 1.5);
  const extraits = (await journalApi()).filter((j) => j.type === 'transcription').sort((a, b) => a.quand - b.quand);
  console.log('Extraits envoyés :', extraits.map((j) => j.duree + ' s').join(', '));
  expect(extraits.length).toBeGreaterThanOrEqual(3);
  // Tous font au moins 4 s, sauf le dernier bout du film
  for (const j of extraits.slice(0, -1)) expect(j.duree).toBeGreaterThanOrEqual(3.9);
});

test('Sans clé Groq, le mode précis explique quoi faire et l’écoute gratuite prend le relais', async ({ page, fond }) => {
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/master.m3u8');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await page.evaluate(() => document.querySelector('video').play());
  const etat = await envoyer(fond, onglet, { type: 'appliquer', reglages: PRECIS });
  expect(etat.mode).toBe('gratuit');
  expect(etat.message).toMatch(/clé Groq/);
});

// Mesure du 9 déc. (film de 2 h) : une traduction par extrait, ~950 demandes par film pour 1 000 permises par jour chez
// Groq. Avec de l'avance, les extraits partent à traduire par lots ; chaque réplique reste traduite et prête à l'heure.
test('Pré-écoute : les traductions partent par lots, et restent prêtes avant la voix', async ({ page, fond }) => {
  test.setTimeout(180_000);   // à vitesse normale : en 2×, la marge avant l'image double et les lots sont plus petits
  await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/long.m3u8&tampon=60');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueSous: 'fr' } });
  await page.evaluate(() => { const v = document.querySelector('video'); return v.play(); });
  await page.waitForFunction(() => document.querySelector('video').currentTime > 110, null, { timeout: 150_000, polling: 1000 });
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  await page.evaluate(() => document.querySelector('video').pause());
  const journal = await journalApi();
  const transcriptions = journal.filter((j) => j.type === 'transcription').length, trad = journal.filter((j) => j.type === 'traduction');
  const lignes = trad.reduce((n, j) => n + j.lignes, 0);
  const { lots, morceaux } = d.pre.journal;
  console.log('Extraits :', morceaux, '; lots :', lots, '; toutes les demandes :', transcriptions, 'transcriptions,', trad.length, 'traductions (' + lignes + ' lignes)');
  // La pré-écoute seule : le relais en direct du démarrage traduit aussi, phrase par phrase, un nombre de fois qui varie.
  // Sans lots, il y aurait une demande par extrait.
  expect(lots).toBeGreaterThan(0);
  expect(lots / morceaux).toBeLessThanOrEqual(0.6);
  expect(Math.max(...trad.map((j) => j.lignes))).toBeGreaterThanOrEqual(6);   // un lot réunit vraiment plusieurs extraits
  // Toutes les répliques déjà passées : traduites, et prêtes au moins une demi-seconde avant la voix
  const passees = d.repliques.filter((c) => c.debut > 5 && c.fin < d.temps && !c.musique);
  expect(passees.length).toBeGreaterThan(10);
  for (const c of passees) { expect(c.texte).toMatch(/^\[fr\]/); expect(c.pretA).toBeLessThanOrEqual(c.debut - 0.5); }
});

// Relecture du 9 déc., avant la 0.8.18 : ce que les lots avaient fait reculer
const reglerGroq = (o) => fetch(SERVEUR + '/__groq', { method: 'POST', body: JSON.stringify(o) });
const debogage = (fond, onglet) => envoyer(fond, onglet, { type: 'debogage' });
async function ouvrirLong(page, fond, vider = true) {
  if (vider) await journalApi(true);
  await reglerStockage(fond, { cleGroq: 'gsk_test', apiBase: FAUSSE_API });
  await page.goto('/pages/hls.html?flux=/medias/hls-separe/long.m3u8&tampon=60');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  const onglet = await ongletDe(fond, '/pages/hls.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { ...PRECIS, langueSous: 'fr' } });
  await page.evaluate(() => document.querySelector('video').play());
  return onglet;
}

test('Lots : éteindre puis rallumer ne perd pas les extraits qui attendaient leur traduction', async ({ page, fond }) => {
  const onglet = await ouvrirLong(page, fond);
  // Des extraits transcrits attendent leur lot
  await expect.poll(async () => (await debogage(fond, onglet)).pre.aTraduire, { timeout: 60_000, intervals: [200] }).toBeGreaterThanOrEqual(2);
  await envoyer(fond, onglet, { type: 'arreter' });
  const faites = (await journalApi()).filter((j) => j.type === 'transcription').length;
  await page.evaluate(() => document.querySelector('video').pause());
  // Deux démarrages croisés (rallumée, puis relancée aussitôt) : les extraits gardés vont à la pré-écoute qui reste
  await Promise.all([envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } }), envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true }, relancer: true })]);
  // Ils sont toujours là au rallumage, sans repasser par Whisper (le lecteur ne redonne pas ce son)
  await expect.poll(async () => { const d = await debogage(fond, onglet); return d.pre ? d.pre.aTraduire : 0; }, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
  // Et ils finissent traduits et affichables
  await page.evaluate(() => document.querySelector('video').play());
  const loin = async () => { const d = await debogage(fond, onglet); return Math.max(0, ...d.repliques.filter((c) => !c.musique && /^\[fr\]/.test(c.texte)).map((c) => c.debut)) - d.temps; };
  await expect.poll(loin, { timeout: 60_000 }).toBeGreaterThan(10);
  expect(faites).toBeGreaterThan(0);
});

test('Lots : la traduction tombe puis revient : le lot est redemandé, rien ne reste en version originale', async ({ page, fond }) => {
  const onglet = await ouvrirLong(page, fond);
  await expect.poll(async () => (await debogage(fond, onglet)).repliques.filter((c) => /^\[fr\]/.test(c.texte)).length, { timeout: 60_000 }).toBeGreaterThan(0);
  await reglerGroq({ panneTraduction: true });
  await expect.poll(async () => (await journalApi()).filter((j) => j.type === 'traduction-panne').length, { timeout: 60_000, intervals: [100] }).toBeGreaterThan(0);
  const coupure = (await debogage(fond, onglet)).temps;
  await reglerGroq({ panneTraduction: false });
  await page.waitForFunction((t) => document.querySelector('video').currentTime > t, coupure + 25, { timeout: 60_000, polling: 500 });
  const d = await debogage(fond, onglet);
  const apres = d.repliques.filter((c) => !c.musique && c.debut > coupure + 5);
  expect(apres.length).toBeGreaterThan(3);
  expect(apres.filter((c) => !/^\[fr\]/.test(c.texte)).map((c) => c.debut)).toEqual([]);
});

test('Lots : la traduction reste en panne : la version originale s’affiche quand même à temps, et le panneau le dit', async ({ page, fond }) => {
  const onglet = await ouvrirLong(page, fond);
  await reglerGroq({ panneTraduction: true });
  await page.waitForFunction(() => document.querySelector('video').currentTime > 45, null, { timeout: 90_000, polling: 500 });
  const d = await debogage(fond, onglet);
  await reglerGroq({ panneTraduction: false });
  const passees = d.repliques.filter((c) => !c.musique && c.debut > 20 && c.fin < d.temps);
  expect(passees.length).toBeGreaterThan(3);
  for (const c of passees) expect(c.pretA).toBeLessThanOrEqual(c.debut - 0.5);
  expect(d.message).toContain('Traduction indisponible');
});

test('Lots : une traduction qui répond en 2 s, dès le début du film : jamais la version originale à sa place', async ({ page, fond }) => {
  await journalApi(true);
  await reglerGroq({ lenteurTraduction: 2000 });
  const onglet = await ouvrirLong(page, fond, false);
  await page.waitForFunction(() => document.querySelector('video').currentTime > 25, null, { timeout: 60_000, polling: 500 });
  const d = await debogage(fond, onglet);
  await reglerGroq({ lenteurTraduction: 0 });
  const paroles = d.repliques.filter((c) => !c.musique);
  expect(paroles.length).toBeGreaterThan(3);
  expect(paroles.filter((c) => !/^\[fr\]/.test(c.texte)).map((c) => c.debut)).toEqual([]);
});

test('Lots : vidéo en pause au début, la traduction rate puis revient : rien ne presse, tout finit traduit', async ({ page, fond }) => {
  await journalApi(true);
  await reglerGroq({ panneTraduction: true });
  const onglet = await ouvrirLong(page, fond, false);
  await page.evaluate(() => document.querySelector('video').pause());
  await expect.poll(async () => (await journalApi()).filter((j) => j.type === 'traduction-panne').length, { timeout: 40_000, intervals: [100] }).toBeGreaterThan(0);
  await page.waitForTimeout(1500);   // trois tours de la pré-écoute : rien ne doit passer en version originale
  await reglerGroq({ panneTraduction: false });
  await expect.poll(async () => (await debogage(fond, onglet)).repliques.filter((c) => !c.musique).length, { timeout: 40_000 }).toBeGreaterThan(0);
  const paroles = (await debogage(fond, onglet)).repliques.filter((c) => !c.musique);
  expect(paroles.filter((c) => !/^\[fr\]/.test(c.texte)).map((c) => c.debut)).toEqual([]);
});

test('Vidéo suivante dans le même lecteur : les répliques de la première ne restent pas sur la seconde, qui est écoutée', async ({ page, fond }) => {
  const onglet = await ouvrirLong(page, fond);
  // Le début est écouté ; puis un saut plus loin que la fin du film suivant : ces répliques-là ne peuvent venir que du premier
  const tardives = async () => (await debogage(fond, onglet)).repliques.filter((c) => c.debut > DUREE + 1).length;
  await expect.poll(async () => (await debogage(fond, onglet)).repliques.length, { timeout: 60_000 }).toBeGreaterThan(5);
  await allerA(page, DUREE + 4);
  await expect.poll(tardives, { timeout: 60_000 }).toBeGreaterThan(2);
  await journalApi(true);
  // Comme YouTube : la même balise <video>, une nouvelle source (ici un film plus court)
  await page.evaluate(() => { const l = window.__lecteur; l.hls.destroy(); const h = l.hls = new Hls({ maxBufferLength: 30 }); h.loadSource('/medias/hls-opus/master.m3u8'); h.attachMedia(document.querySelector('video')); });
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2, null, { timeout: 20_000 });
  await page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = 0; return v.play(); });
  await expect.poll(async () => (await journalApi()).filter((j) => j.type === 'transcription').length, { timeout: 40_000 }).toBeGreaterThan(1);
  await expect.poll(async () => (await debogage(fond, onglet)).repliques.filter((c) => !c.musique).length, { timeout: 40_000 }).toBeGreaterThan(2);
  expect(await tardives()).toBe(0);
  const d = await debogage(fond, onglet);
  expect(d.mode).toBe('precis');
  // Chaque réplique commence avec une voix de CE film
  const seules = d.repliques.filter((c) => !c.musique && !REPLIQUES.some((r) => c.debut >= r.debut - 0.4 && c.debut <= r.fin));
  expect(seules.map((c) => +c.debut.toFixed(1))).toEqual([]);
});
