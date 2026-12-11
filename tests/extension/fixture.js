// Contexte de test : Chromium avec l'extension chargée, profil temporaire jetable.
import { test as base, expect, chromium } from '@playwright/test';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ici = dirname(fileURLToPath(import.meta.url));
export const RACINE = join(ici, '..', '..');
export const EXTENSION = join(RACINE, 'extension');
export const MEDIAS = join(RACINE, 'tests', 'medias');
const film = JSON.parse(readFileSync(join(MEDIAS, 'repliques.json'), 'utf8'));
export const REPLIQUES = film.repliques;
export const DUREE = film.duree;
export const SRT = readFileSync(join(MEDIAS, 'film.srt'), 'utf8');
export const SERVEUR = 'http://127.0.0.1:4791';
export const FAUSSE_API = SERVEUR + '/groq/openai/v1';

export const test = base.extend({
  context: async ({}, use) => {
    const profil = mkdtempSync(join(tmpdir(), 'stp-profil-'));
    const context = await chromium.launchPersistentContext(profil, {
      channel: 'chromium',
      headless: true,
      viewport: { width: 1000, height: 700 },
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`, '--autoplay-policy=no-user-gesture-required'],
    });
    // Les tests d'avant ne voient jamais la fenêtre des nouveautés : elle est « déjà vue » sur les pages de l'extension
    // (nouveautes.spec.js la teste, avec « nv-essai » dans l'adresse du panneau).
    await context.addInitScript(() => {
      if (location.protocol === 'chrome-extension:' && !location.search.includes('nv-essai')) localStorage.setItem('replique.nv.vu', JSON.stringify('99.0.0'));
    });
    await use(context);
    await context.close();
    rmSync(profil, { recursive: true, force: true });
  },
  // Le service de fond de CETTE extension (fond.js), vivant. Au lancement, Chrome peut arrêter la première instance
  // et en démarrer une autre : interrogée pendant son arrêt, elle a répondu « chrome.storage n'existe pas », puis
  // « setTimeout n'existe pas » (vu le 24 nov., une suite complète sur deux). On prend la plus récente qui répond.
  fond: async ({ context }, use) => {
    const estLeNotre = (w) => /\/fond\.js$/.test(w.url());
    const fin = Date.now() + 15_000;
    let sw = null;
    while (!sw && Date.now() < fin) {
      const liste = context.serviceWorkers().filter(estLeNotre);
      const w = liste[liste.length - 1]
        || await context.waitForEvent('serviceworker', { predicate: estLeNotre, timeout: Math.max(1, fin - Date.now()) }).catch(() => null);
      if (w) {
        const vivant = await w.evaluate(() => typeof setTimeout === 'function' && !!(globalThis.chrome && chrome.storage && chrome.storage.local && chrome.tabs)).catch(() => false);
        if (vivant) { sw = w; break; }
      }
      await new Promise((ok) => setTimeout(ok, 100));
    }
    if (!sw) throw new Error('Le service de fond de l’extension ne répond pas (15 s).');
    // Garde-fou : aucun test n'appelle les vrais Groq ou OpenSubtitles, même sans le préciser (un test peut viser
    // une autre fausse adresse, comme /groq-lent/). « Copier le diagnostic » fait un essai de Groq depuis le 30 nov.
    // Pareil pour GitHub : le panneau y regarde s'il existe une nouvelle version (faux GitHub du serveur de test)
    await sw.evaluate((v) => chrome.storage.local.set(v), { apiBase: FAUSSE_API, apiOpenSubtitles: SERVEUR + '/opensubtitles/api/v1', adresseVersions: SERVEUR + '/depot/releases/latest' });
    await use(sw);
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] || (await context.newPage());
    await use(page);
  },
});
export { expect };

// Identifiant de l'onglet dont l'adresse contient « morceau »
export function ongletDe(fond, morceau) {
  return fond.evaluate(async (m) => {
    const t = (await chrome.tabs.query({})).find((x) => (x.url || '').includes(m));
    return t ? t.id : null;
  }, morceau);
}

// Message au script de l'extension d'un onglet (ou d'un cadre précis, trouvé par son adresse)
export function envoyer(fond, ongletId, msg, cadreUrl) {
  return fond.evaluate(async ({ ongletId, msg, cadreUrl }) => {
    let options = {};
    if (cadreUrl) {
      const k = 'onglet-' + ongletId;
      const d = (await chrome.storage.session.get(k))[k] || {};
      const c = Object.values(d).find((x) => (x.url || '').includes(cadreUrl));
      if (!c) throw new Error('Cadre introuvable : ' + cadreUrl);
      options = { frameId: c.cadreId };
    }
    return chrome.tabs.sendMessage(ongletId, msg, options);
  }, { ongletId, msg, cadreUrl });
}

export function adressesDesCadres(fond, ongletId) {
  return fond.evaluate(async (id) => {
    const k = 'onglet-' + id;
    return Object.values((await chrome.storage.session.get(k))[k] || {}).map((x) => x.url);
  }, ongletId);
}

export function reglerStockage(fond, valeurs) {
  return fond.evaluate((v) => chrome.storage.local.set(v), valeurs);
}

// Texte affiché sur la vidéo, lignes jointes par une espace (null s'il n'y a pas d'affichage).
// Une ligne = un <span> sous .boite (styles « Sur fond », « Contour ») ou une .ligne de la carte (style « Signature »).
export function texteSousTitre(cadre) {
  return cadre.evaluate(() => {
    const h = document.querySelector('stp-sous-titres');
    if (!h || !h.shadowRoot) return null;
    return [...h.shadowRoot.querySelectorAll('.boite > span, .boite > .carte > .ligne')].map((s) => s.textContent).join(' ');
  });
}

// Ce que montre l'affichage : style, cartes, lignes, et l'état de chaque mot (style « Signature »)
export function vueSousTitre(cadre) {
  return cadre.evaluate(() => {
    const h = document.querySelector('stp-sous-titres');
    if (!h || !h.shadowRoot) return null;
    const b = h.shadowRoot.querySelector('.boite');
    return {
      classes: [...b.classList].sort(),
      cartes: b.querySelectorAll(':scope > .carte').length,
      lignes: [...b.querySelectorAll(':scope > span, :scope > .carte > .ligne')].map((l) => l.textContent),
      mots: [...b.querySelectorAll('.mot')].map((m) => ({ t: m.textContent, dit: m.classList.contains('dit'), courant: m.classList.contains('courant'), nouveau: m.classList.contains('nouveau') })),
    };
  });
}

// Place la vidéo à t secondes et attend que l'image suive
export async function allerA(cadre, t) {
  await cadre.evaluate((t) => new Promise((ok) => {
    const v = document.querySelector('video');
    const fini = () => setTimeout(ok, 80);
    if (Math.abs(v.currentTime - t) < 0.01) { fini(); return; }
    v.addEventListener('seeked', fini, { once: true });
    v.currentTime = t;
  }), t);
}

// Le fichier .srt du film, transformé comme un fichier mal calé : début dans le fichier = (vrai début - b) / a.
// Pour le remettre à l'heure, il faut donc afficher à a × début + b (vitesse a, décalage b).
const enSecondes = (x) => { const [h, m, s] = x.trim().replace(',', '.').split(':'); return +h * 3600 + +m * 60 + +s; };
const enHms = (s) => {
  const ms = Math.round(s * 1000), p = (n, l = 2) => String(n).padStart(l, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};
export const REPLIQUES_SRT = SRT.trim().split(/\r?\n\r?\n/).map((bloc) => {
  const [, temps, ...texte] = bloc.split(/\r?\n/);
  const [debut, fin] = temps.split('-->').map(enSecondes);
  return { debut, fin, texte: texte.join(' ') };
});
export function srtMalCale(a, b) {
  return REPLIQUES_SRT.map((r, i) => `${i + 1}\n${enHms((r.debut - b) / a)} --> ${enHms((r.fin - b) / a)}\n${r.texte}`).join('\n\n') + '\n';
}
// Texte que montrerait un fichier au temps t (debut affiché = a × début + b)
export function texteDuFichier(srt, t, a = 1, b = 0) {
  const c = srt.trim().split(/\r?\n\r?\n/).map((bloc) => {
    const [, temps, ...texte] = bloc.split(/\r?\n/);
    const [d, f] = temps.split('-->').map(enSecondes);
    return { d: a * d + b, f: a * f + b, texte: texte.join(' ') };
  }).find((x) => x.d <= t && t < x.f);
  return c ? c.texte : '';
}
// Des répliques sans aucun rapport avec le son (placées au hasard, toujours le même hasard)
export function srtSansRapport() {
  let graine = 7, t = 2;
  const hasard = () => ((graine = (graine * 16807) % 2147483647) / 2147483647);
  return REPLIQUES_SRT.map((r, i) => {
    const d = r.fin - r.debut, bloc = `${i + 1}\n${enHms(t)} --> ${enHms(t + d)}\n${r.texte}`;
    t += d + 0.5 + hasard() * 6;
    return bloc;
  }).join('\n\n') + '\n';
}

export async function journalApi(vider) {
  const r = await fetch(SERVEUR + '/__journal' + (vider ? '?vider=1' : ''));
  return r.json();
}
