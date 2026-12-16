// Mesure d'un PDF : pour chaque page, images placées (pixels, taille en cm) et remplissage vertical.
// Usage : node measure.mjs <pdf> <sortie.json>
import { createRequire } from 'node:module'
import fs from 'node:fs'
const require = createRequire('C:/dev/jappo-dundu/frontend/package.json')
const { chromium } = require('playwright')
const [pdf, out] = process.argv.slice(2)
const b64 = fs.readFileSync(pdf).toString('base64')
const browser = await chromium.launch({ channel: 'msedge' })
const page = await browser.newPage()
await page.setContent('<html><body></body></html>')
const res = await page.evaluate(async ({ data }) => {
  const pdfjs = await import('https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs'
  const doc = await pdfjs.getDocument({ data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) }).promise
  const OPS = pdfjs.OPS
  const pages = []
  for (let n = 1; n <= doc.numPages; n++) {
    const p = await doc.getPage(n)
    const [x0, y0, x1, y1] = p.view
    const W = x1 - x0
    const H = y1 - y0
    const ops = await p.getOperatorList()
    let ctm = [1, 0, 0, 1, 0, 0]
    const stack = []
    const mul = (m, t) => [
      m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1],
      m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3],
      m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5],
    ]
    const images = []
    for (let i = 0; i < ops.fnArray.length; i++) {
      const fn = ops.fnArray[i]
      const a = ops.argsArray[i]
      if (fn === OPS.save) stack.push(ctm.slice())
      else if (fn === OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0]
      else if (fn === OPS.transform) ctm = mul(ctm, a)
      else if (fn === OPS.paintImageXObject || fn === OPS.paintInlineImageXObject || fn === OPS.paintImageMaskXObject) {
        const wpt = Math.hypot(ctm[0], ctm[1])
        const hpt = Math.hypot(ctm[2], ctm[3])
        let px = null
        if (fn === OPS.paintImageXObject) {
          const id = a[0]
          const store = String(id).startsWith('g_') ? p.commonObjs : p.objs
          const obj = await new Promise((res) => {
            const t = setTimeout(() => res(null), 4000)
            try {
              store.get(id, (o) => { clearTimeout(t); res(o) })
            } catch { clearTimeout(t); res(null) }
          })
          if (obj) px = [obj.width, obj.height]
        } else if (a && a[0] && a[0].width) {
          px = [a[0].width, a[0].height]
        }
        images.push({ wpt, hpt, ytop: ctm[5] + hpt, ybot: ctm[5], px })
      }
    }
    const tc = await p.getTextContent()
    const items = tc.items.filter((it) => it.str.trim()).map((it) => ({ s: it.str, x: it.transform[4], y: it.transform[5], size: Math.hypot(it.transform[0], it.transform[1]) }))
    pages.push({ n, W, H, images, items: items.map((it) => ({ y: Math.round(it.y), size: Math.round(it.size * 10) / 10, s: it.s.slice(0, 30) })) })
  }
  return pages
}, { data: b64 })
fs.writeFileSync(out, JSON.stringify(res))
console.log('pages', res.length)
await browser.close()
