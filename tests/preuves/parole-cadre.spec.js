// Preuve n° 3 (30 nov.) : la reconnaissance gratuite de Chrome écoute aussi une vidéo dans le cadre d'un autre site
// (lecteur intégré, comme sur les sites de séries), sans permission « microphone » donnée au cadre. Mesuré dans le
// vrai Chrome du poste, page seule puis cadre : les mêmes phrases. Écartait une cause possible de « rien ne
// s'affiche » sur un lecteur intégré.
import { test, expect } from '@playwright/test';

async function ecouter(page, url, cadreUrl) {
  await page.goto(url);
  let cadre = page.mainFrame();
  if (cadreUrl) {
    await expect.poll(() => page.frames().some((f) => f.url().startsWith(cadreUrl))).toBe(true);
    cadre = page.frames().find((f) => f.url().startsWith(cadreUrl));
  }
  await cadre.waitForFunction(() => !!window.__preuve && document.getElementById('v').readyState >= 1);
  await cadre.locator('#v').click();   // une vraie activation dans le cadre
  return cadre.evaluate(async () => {
    const ev = [], finals = [];
    const v = document.getElementById('v');
    ev.push('lecture ' + await Promise.race([v.play().then(() => 'ok', (e) => 'rejet ' + e.name), new Promise((ok) => setTimeout(() => ok('attente'), 5000))]));
    let flux;
    try { flux = v.captureStream(); } catch (e) { ev.push('captureStream ' + e.name); return { ev, finals }; }
    let piste = flux.getAudioTracks()[0];
    if (!piste) piste = await new Promise((ok) => { flux.addEventListener('addtrack', (e) => { if (e.track.kind === 'audio') ok(e.track); }); setTimeout(() => ok(null), 4000); });
    if (!piste) { ev.push('aucune piste'); return { ev, finals }; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.lang = 'en-US'; rec.continuous = true; rec.interimResults = true;
    const fin = new Promise((ok) => {
      rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) finals.push(e.results[i][0].transcript); if (finals.length >= 3) ok(); };
      rec.onerror = (e) => { ev.push('erreur ' + e.error); ok(); };
      setTimeout(ok, 25000);
    });
    try { rec.start(piste); } catch (e) { ev.push('start ' + e.name); return { ev, finals }; }
    await fin;
    try { rec.abort(); } catch (e) { /* rien */ }
    return { ev, finals };
  });
}

test('La reconnaissance gratuite de Chrome écoute aussi une vidéo dans le cadre d’un autre site', async ({ page }) => {
  test.setTimeout(120_000);
  const seule = await ecouter(page, '/pages/preuve-parole.html');
  const cadre = await ecouter(page, '/pages/cadre-preuve.html', 'http://localhost:4791/pages/preuve-parole.html');
  console.log('Page seule :', seule.finals.join(' / '));
  console.log('Dans un cadre :', cadre.finals.join(' / '));
  expect(seule.ev.filter((e) => e.startsWith('erreur'))).toEqual([]);   // témoin : Chrome reconnaît, page seule
  expect(seule.finals.join(' ').toLowerCase()).toContain('subtitles');
  expect(cadre.ev.filter((e) => e.startsWith('erreur') || e.startsWith('captureStream') || e.startsWith('start'))).toEqual([]);
  expect(cadre.finals.join(' ').toLowerCase()).toContain('subtitles');
});
