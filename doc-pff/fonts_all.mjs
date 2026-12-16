// Polices (caractères par police) et couleurs de remplissage les plus fréquentes d'un PDF.
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire('C:/dev/jappo-dundu/frontend/package.json')
const { chromium } = require('playwright')
const [pdf] = process.argv.slice(2)
const b64 = fs.readFileSync(pdf).toString('base64')
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage()
await page.setContent('<html><body></body></html>')
const res = await page.evaluate(async ({ data }) => {
  const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs'
  const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) }).promise
  const fonts = {}
  const sizes = {}
  const fills = {}
  const byPageFonts = {}
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n)
    const ops = await p.getOperatorList()
    const tc = await p.getTextContent()
    for (const it of tc.items) {
      if (!it.str.trim()) continue
      let name = it.fontName
      try { name = p.commonObjs.get(it.fontName).name } catch {}
      fonts[name] = (fonts[name] || 0) + it.str.length
      const sz = Math.round(Math.hypot(it.transform[0], it.transform[1]) * 2) / 2
      sizes[sz] = (sizes[sz] || 0) + it.str.length
      ;(byPageFonts[n] ??= new Set()).add(name)
    }
    for (let i = 0; i < ops.fnArray.length; i++) {
      if (ops.fnArray[i] === pdfjs.OPS.setFillRGBColor) {
        const a = ops.argsArray[i]
        const hex = '#' + [a[0], a[1], a[2]].map((v) => (typeof v === 'string' ? v : Math.round(v).toString(16).padStart(2, '0'))).join('')
        fills[hex] = (fills[hex] || 0) + 1
      }
    }
  }
  const odd = {}
  for (const [n, s] of Object.entries(byPageFonts)) for (const f of s) if (!/Times|Roman|TimesNewRoman/i.test(f)) (odd[f] ??= []).push(Number(n))
  return { fonts, sizes, fills, odd }
}, { data: b64 })
const top = (o, k = 10) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, k)
console.log('polices (car.):', JSON.stringify(top(res.fonts, 8)))
console.log('tailles (pt, car.):', JSON.stringify(top(res.sizes, 8)))
console.log('couleurs de remplissage:', JSON.stringify(top(res.fills, 12)))
console.log('pages avec polices autres que Times :')
for (const [f, pages] of Object.entries(res.odd)) console.log('  ', f, pages.length > 14 ? pages.length + ' pages' : pages.join(','))
await browser.close()
