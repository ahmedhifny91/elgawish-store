// يحوّل الفاتورة لملف PDF مقاس A4 (من الصفحة نفسها، فالعربي بيطلع مظبوط)
export async function elementToPdf(el, fileName) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
  await document.fonts?.ready

  // نسخة بعرض A4 ثابت علشان الشكل يبقى واحد على الموبايل والكمبيوتر
  const holder = document.createElement('div')
  holder.style.cssText = 'position:fixed;top:0;left:-10000px;width:794px;background:#fff;z-index:-1'
  const clone = el.cloneNode(true)
  clone.classList.add('pdf-mode')
  holder.appendChild(clone)
  document.body.appendChild(holder)
  try {
    const canvas = await html2canvas(clone, { scale: 2, backgroundColor: '#ffffff', useCORS: true, windowWidth: 794 })
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
    const pageW = 210, pageH = 297
    const imgH = canvas.height * pageW / canvas.width
    const img = canvas.toDataURL('image/jpeg', 0.92)
    let y = 0
    pdf.addImage(img, 'JPEG', 0, y, pageW, imgH)
    let left = imgH - pageH
    while (left > 1) {
      y -= pageH
      pdf.addPage()
      pdf.addImage(img, 'JPEG', 0, y, pageW, imgH)
      left -= pageH
    }
    const blob = pdf.output('blob')
    return new File([blob], fileName, { type: 'application/pdf' })
  } finally {
    holder.remove()
  }
}

export function downloadFile(file) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = file.name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
