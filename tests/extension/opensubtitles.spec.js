// Demande du 25 nov. : « trouver le .srt tout seul ». Avec une clé OpenSubtitles, Réplique cherche le fichier d'un
// film d'après le titre de la page, le télécharge et le recale sur la voix ; un fichier qui ne se cale pas n'est pas
// le bon : le suivant est essayé. Faux OpenSubtitles : tests/serveur.mjs (le test y pose les candidats).
import { test, expect, SERVEUR, REPLIQUES_SRT, ongletDe, envoyer, adressesDesCadres, reglerStockage, texteSousTitre, allerA, srtMalCale, texteDuFichier, srtSansRapport, journalApi } from './fixture.js';

const API_OS = SERVEUR + '/opensubtitles/api/v1';
const TITRE = 'Mon Film (2019) - Regarder en VF | Lecteur';
const BON = srtMalCale(1, -2.4);

async function poserCandidats(candidats, enPlus = {}) {
  await fetch(SERVEUR + '/__opensubtitles', { method: 'POST', body: JSON.stringify({ candidats, ...enPlus }) });
}
const recherches = async () => (await journalApi()).filter((e) => e.type === 'os-recherche');
const telechargements = async () => (await journalApi()).filter((e) => e.type === 'os-telechargement').map((e) => e.id);

// Le lecteur façon YouTube (son déjà chargé : le recalage entend tout le film d'avance), avec le titre d'un film
async function ouvrir(page, fond) {
  await page.goto('/pages/webm.html');
  await page.waitForFunction(() => window.__lecteur && window.__lecteur.fini && document.querySelector('video').readyState >= 1, null, { timeout: 20_000 });
  await page.evaluate((t) => { document.title = t; }, TITRE);
  const onglet = await ongletDe(fond, '/pages/webm.html');
  await expect.poll(() => adressesDesCadres(fond, onglet)).toHaveLength(1);
  return onglet;
}
const etat = (fond, onglet) => envoyer(fond, onglet, { type: 'etat?' });

test('OpenSubtitles : le fichier est trouvé tout seul ; le mauvais est écarté par la voix, le bon est calé', async ({ page, fond }) => {
  await journalApi(true);
  await poserCandidats([
    { id: 13, nom: 'Mon.Film.2019.traduction.auto', texte: BON, telechargements: 9000, ia: true },   // traduit par une IA : jamais pris
    { id: 11, nom: 'Mauvais.Film.2019', texte: srtSansRapport(), telechargements: 900 },              // le plus téléchargé, mais pas ce film-là
    { id: 12, nom: 'Mon.Film.2019.FR', texte: BON, telechargements: 500 },
  ]);
  await reglerStockage(fond, { cleOpenSubtitles: 'os_test', apiOpenSubtitles: API_OS, osDureeMin: 0, defauts: { langueSous: 'fr' } });
  const onglet = await ouvrir(page, fond);
  // Le lecteur de test est muet au départ (un aperçu muet ne déclenche rien) : on lit avec le son, et Réplique s'allume seul
  await page.evaluate(() => { const v = document.querySelector('video'); v.muted = false; return v.play(); });

  await expect.poll(async () => { const e = await etat(fond, onglet); return e && e.fichier ? e.fichier.nom + ' · ' + e.fichier.recalage : 'aucun fichier (recherche : ' + JSON.stringify(e && e.recherche) + ', mode ' + (e && e.mode) + ', requêtes ' + JSON.stringify((await recherches()).map((x) => x.requete)) + ')'; },
    { timeout: 60_000, intervals: [500] }).toBe('Mon.Film.2019.FR · cale');
  // La recherche : le titre nettoyé, l'année, la langue des sous-titres ; paramètres en minuscules et dans l'ordre
  const r = await recherches();
  expect(r).toHaveLength(1);
  expect(r[0].requete).toBe('languages=fr&query=mon%20film&year=2019');
  expect(r[0].cle).toBe(true);
  expect(r[0].agent).toMatch(/^Replique v\d+\.\d+\.\d+$/);
  // Le plus téléchargé d'abord, écarté parce qu'il ne se cale pas sur la voix ; la traduction automatique jamais
  expect(await telechargements()).toEqual([11, 12]);
  const e = await etat(fond, onglet);
  expect(e.fichier.trouve).toBe(true);
  expect(e.recherche).toEqual({ etat: 'trouve', titre: 'Mon Film', essais: 2 });
  expect(e.reglages.source).toBe('auto');   // le site ne retient pas ce fichier : la prochaine vidéo cherchera le sien
  const d = await envoyer(fond, onglet, { type: 'debogage' });
  expect(Math.abs(d.decalage + 2.4)).toBeLessThanOrEqual(0.05);
  // Et le texte affiché est bien celui du film, au bon moment (le fichier brut montrerait autre chose)
  const k = 6, c = REPLIQUES_SRT[k], t = c.debut + 0.3;
  expect(texteDuFichier(BON, t)).not.toBe(c.texte);
  await page.evaluate(() => document.querySelector('video').pause());
  await allerA(page, t);
  await expect.poll(() => texteSousTitre(page)).toBe(c.texte);
  // Retenu pour ce film, une fois calé : le bon fichier seulement (le candidat écarté ne doit jamais revenir)
  await expect.poll(async () => { const f = await fond.evaluate(async () => (await chrome.storage.local.get('films')).films || {}); return Object.values(f).map((x) => x.nom + ' · ' + x.origine); }).toEqual(['Mon.Film.2019.FR · opensubtitles']);
  // On revient sur le film : retrouvé tel quel, sans nouvelle recherche ni téléchargement (la limite du jour est épargnée)
  const o2 = await ouvrir(page, fond);
  await envoyer(fond, o2, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => { const x = await etat(fond, o2); return x.fichier && x.fichier.souvenir ? x.fichier.nom : null; }).toBe('Mon.Film.2019.FR');
  expect(await recherches()).toHaveLength(1);
  expect(await telechargements()).toEqual([11, 12]);
});

// Course vue le 25 nov. (2 fois sur 14) : deux démarrages pendant la recherche, le second concluait « rien trouvé ».
// Posée ici exprès : la recherche répond en 1,5 s, et on redémarre pendant ce temps.
test('OpenSubtitles : un second démarrage pendant la recherche attend la même réponse', async ({ page, fond }) => {
  await journalApi(true);
  await poserCandidats([{ id: 12, nom: 'Mon.Film.2019.FR', texte: BON, telechargements: 500 }], { delai: 1500 });
  await reglerStockage(fond, { cleOpenSubtitles: 'os_test', apiOpenSubtitles: API_OS, osDureeMin: 0, defauts: { langueSous: 'fr' } });
  const onglet = await ouvrir(page, fond);
  // Le premier démarrage ne répond qu'une fois la recherche finie : on ne l'attend pas
  const premier = envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.recherche && e.recherche.etat; }).toBe('cherche');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true }, relancer: true });   // pendant la recherche
  await premier;
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.fichier ? e.fichier.nom : 'aucun fichier (' + JSON.stringify(e.recherche) + ')'; }, { timeout: 20_000 }).toBe('Mon.Film.2019.FR');
  expect(await recherches()).toHaveLength(1);   // une seule recherche, partagée
  expect(await telechargements()).toEqual([12]);
});

test('OpenSubtitles : sans clé, aucune recherche ; la clé posée, la recherche part', async ({ page, fond }) => {
  await journalApi(true);
  await poserCandidats([{ id: 12, nom: 'Mon.Film.2019.FR', texte: BON, telechargements: 500 }]);
  await reglerStockage(fond, { apiOpenSubtitles: API_OS, osDureeMin: 0, defauts: { langueSous: 'fr' } });
  const onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => (await etat(fond, onglet)).mode).not.toBe('arret');
  expect(await recherches()).toHaveLength(0);
  expect((await etat(fond, onglet)).fichier).toBe(null);
  // Témoin : la même page, la clé posée, cherche bien
  await reglerStockage(fond, { cleOpenSubtitles: 'os_test' });
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true }, relancer: true });
  await expect.poll(async () => (await recherches()).length).toBe(1);
});

test('OpenSubtitles : vidéo courte (moins de 20 min, pas un film) : pas de recherche', async ({ page, fond }) => {
  await journalApi(true);
  await poserCandidats([{ id: 12, nom: 'Mon.Film.2019.FR', texte: BON, telechargements: 500 }]);
  await reglerStockage(fond, { cleOpenSubtitles: 'os_test', apiOpenSubtitles: API_OS, defauts: { langueSous: 'fr' } });   // seuil normal : 20 min
  const onglet = await ouvrir(page, fond);
  expect(await page.evaluate(() => document.querySelector('video').duration)).toBeLessThan(1200);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => (await etat(fond, onglet)).mode).not.toBe('arret');
  expect(await recherches()).toHaveLength(0);
  // Témoin : seuil abaissé, la même vidéo cherche
  await reglerStockage(fond, { osDureeMin: 0 });
  await page.reload();
  const o2 = await ouvrir(page, fond);
  await envoyer(fond, o2, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => (await recherches()).length).toBe(1);
});

test('OpenSubtitles : limite de téléchargements atteinte : dit clairement pourquoi, et l’IA prend le relais', async ({ page, fond }) => {
  await journalApi(true);
  await poserCandidats([{ id: 12, nom: 'Mon.Film.2019.FR', texte: BON, telechargements: 500 }, { id: 14, nom: 'Mon.Film.2019.autre', texte: BON, telechargements: 100 }], { quota: true });
  await reglerStockage(fond, { cleOpenSubtitles: 'os_test', apiOpenSubtitles: API_OS, osDureeMin: 0, defauts: { langueSous: 'fr' } });
  const onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.recherche && e.recherche.etat; }).toBe('quota');
  expect(await telechargements()).toEqual([12]);   // un seul essai : inutile d'insister quand la limite est atteinte
  const e = await etat(fond, onglet);
  expect(e.fichier).toBe(null);
  expect(e.mode).not.toBe('fichier');
});

test('Panneau : la clé OpenSubtitles se vérifie, s’enregistre, et le fichier trouvé est nommé', async ({ page, fond, context }) => {
  await journalApi(true);
  await poserCandidats([{ id: 12, nom: 'Mon.Film.2019.FR', texte: BON, telechargements: 500 }]);
  await reglerStockage(fond, { apiOpenSubtitles: API_OS, osDureeMin: 0, defauts: { langueSous: 'fr' }, auto: false });
  const onglet = await ouvrir(page, fond);
  const id = fond.url().split('/')[2];
  const panneau = await context.newPage();
  await panneau.goto(`chrome-extension://${id}/panneau.html?onglet=${onglet}`);
  await expect(panneau.locator('#texte-video')).toContainText('Vidéo trouvée');
  await expect(panneau.locator('#bloc-langues-ff')).toBeHidden();   // propre à Firefox (sa reconnaissance sur l'ordinateur)
  await panneau.click('#fins summary');
  await expect(panneau.locator('#bloc-os')).toBeVisible();
  await panneau.fill('#cle-os', 'os_test');
  await panneau.click('#enregistrer-cle-os');
  await expect(panneau.locator('#etat-cle-os')).toHaveText('Clé enregistrée : les sous-titres des films et épisodes seront cherchés tout seuls.');
  expect(await fond.evaluate(() => chrome.storage.local.get('cleOpenSubtitles'))).toEqual({ cleOpenSubtitles: 'os_test' });
  await expect(panneau.locator('#bloc-os')).toBeHidden();
  await expect(panneau.locator('#changer-cle-os')).toBeVisible();
  // La vérification a fait une recherche (aucun téléchargement) ; puis la vidéo, allumée, trouve son fichier
  expect(await telechargements()).toEqual([]);
  await panneau.click('#interrupteur');
  await expect(panneau.locator('#note-os')).toHaveText(/^Trouvé sur OpenSubtitles : Mon\.Film\.2019\.FR · /, { timeout: 30_000 });
});

test('OpenSubtitles : sous-titres passés en anglais : le fichier français trouvé est laissé, un fichier anglais est cherché', async ({ page, fond }) => {
  await journalApi(true);
  await poserCandidats([
    { id: 12, nom: 'Mon.Film.2019.FR', texte: BON, telechargements: 500, langue: 'fr' },
    { id: 15, nom: 'My.Film.2019.EN', texte: BON, telechargements: 400, langue: 'en' },
  ]);
  await reglerStockage(fond, { cleOpenSubtitles: 'os_test', apiOpenSubtitles: API_OS, osDureeMin: 0, defauts: { langueSous: 'fr' } });
  const onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.fichier && e.fichier.nom; }, { timeout: 20_000 }).toBe('Mon.Film.2019.FR');
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true, langueSous: 'en' } });
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.fichier && e.fichier.nom; }, { timeout: 20_000 }).toBe('My.Film.2019.EN');
  expect((await recherches()).map((r) => r.requete)).toEqual(['languages=fr&query=mon%20film&year=2019', 'languages=en&query=mon%20film&year=2019']);
  expect(await telechargements()).toEqual([12, 15]);
});

test('OpenSubtitles : aucun fichier ne se cale : rien n’est retenu pour ce film', async ({ page, fond }) => {
  await journalApi(true);
  await poserCandidats([{ id: 11, nom: 'Mauvais.Film.2019', texte: srtSansRapport(), telechargements: 900 }]);
  await reglerStockage(fond, { cleOpenSubtitles: 'os_test', apiOpenSubtitles: API_OS, osDureeMin: 0, defauts: { langueSous: 'fr' } });
  const onglet = await ouvrir(page, fond);
  await envoyer(fond, onglet, { type: 'appliquer', reglages: { actif: true } });
  await expect.poll(async () => { const e = await etat(fond, onglet); return e.recherche && e.recherche.etat; }, { timeout: 40_000 }).toBe('aucun-bon');
  expect(await telechargements()).toEqual([11]);
  expect(await fond.evaluate(async () => (await chrome.storage.local.get('films')).films || {})).toEqual({});
});
