// All the text in a PDF, page by page, read in the browser. The PDF reader is
// only loaded when a statement is uploaded, so it doesn't slow the app down.
export async function pdfText(file) {
  const pdfjs = await import('pdfjs-dist')
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
  // Statements are only read, never run: no scripts, fonts or eval.
  const task = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, enableScripting: false, disableFontFace: true })
  const pdf = await task.promise
  const pages = []
  for (let n = 1; n <= pdf.numPages; n++) {
    const content = await (await pdf.getPage(n)).getTextContent()
    pages.push(content.items.map((item) => item.str + (item.hasEOL ? '\n' : ' ')).join(''))
  }
  await task.destroy()
  return pages.join('\n')
}
