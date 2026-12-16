// Rend des pages d'un PDF en PNG via pdf.js. Usage : node render.mjs <pdf> <prefix> <scale> <pages séparées par des virgules>
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire('C:/dev/jappo-dundu/frontend/package.json')
const { chromium } = require('playwright')
const [pdf, prefix, scaleArg, pagesArg] = process.argv.slice(2)
const pagesWanted = pagesArg.split(',').map(Number)
const b64 = fs.readFileSync(pdf).toString('base64')
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage()
await page.setContent('<html><body></body></html>')
const imgs = await page.evaluate(async ({ data, pages, scale }) => {
  const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs'
  const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) }).promise
  const out = []
  for (const n of pages) {
    const p = await doc.getPage(n)
    const vp = p.getViewport({ scale })
    const c = document.createElement('canvas')
    c.width = Math.floor(vp.width)
    c.height = Math.floor(vp.height)
    await p.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
    out.push({ n, url: c.toDataURL('image/png') })
  }
  return out
}, { data: b64, pages: pagesWanted, scale: Number(scaleArg) })
for (const im of imgs) {
  fs.writeFileSync(`${prefix}_${im.n}.png`, Buffer.from(im.url.split(',')[1], 'base64'))
}
console.log('rendu', imgs.map((i) => i.n).join(','))
await browser.close()
