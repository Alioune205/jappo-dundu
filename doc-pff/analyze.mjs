import fs from 'node:fs'
const [f, label] = process.argv.slice(2)
const pages = JSON.parse(fs.readFileSync(f, 'utf8'))
const CM = 28.3465
console.log('=====', label, 'pages', pages.length)
// 1. images significatives
const imgs = []
for (const p of pages) for (const im of p.images) if (im.px && im.px[0] >= 250 && im.px[1] >= 120) imgs.push({ n: p.n, land: p.W > p.H, ...im, pxw: im.px[0], pxh: im.px[1], wcm: im.wpt / CM, hcm: im.hpt / CM, ptPerPx: im.wpt / im.px[0] })
console.log('images >=250x120 px :', imgs.length)
// 2. distribution pt par px source (un texte de 13 px source => 13*ptPerPx)
const rows = imgs.map((i) => `${String(i.n).padStart(3)} ${i.land ? 'L' : 'P'} ${String(i.pxw).padStart(5)}x${String(i.pxh).padEnd(5)} -> ${i.wcm.toFixed(1)}x${i.hcm.toFixed(1)} cm  13px=${(13 * i.ptPerPx).toFixed(1)}pt  15px=${(15 * i.ptPerPx).toFixed(1)}pt`)
fs.writeFileSync(label + '_images.txt', rows.join('\n'))
// 3. remplissage vertical (hors en-tête <= 50pt du haut et pied de page < 75pt du bas)
const fills = pages.map((p) => {
  const top = p.H - 72
  const bottom = 75
  const ys = []
  for (const it of p.items) if (it.y > bottom && it.y < top + 20) ys.push(it.y)
  for (const im of p.images) { if (im.hpt > 20 && im.ybot > bottom - 5) ys.push(im.ybot) }
  const low = ys.length ? Math.min(...ys) : null
  const frac = low == null ? 0 : (top - low) / (top - bottom)
  return { n: p.n, frac: Math.max(0, Math.min(1, frac)), nimg: p.images.filter((i) => i.hpt > 60).length, nitems: p.items.length }
})
fs.writeFileSync(label + '_fills.json', JSON.stringify(fills))
const emptyish = fills.filter((x) => x.frac < 0.55 && x.n > 1)
console.log('pages remplies < 55 % :', emptyish.map((x) => `${x.n}(${Math.round(x.frac * 100)}%)`).join(' '))
