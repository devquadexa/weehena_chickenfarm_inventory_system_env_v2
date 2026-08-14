import html2pdf from 'html2pdf.js'
import { formatDate } from '../utils/formatters'

const CHICKEN_CATEGORY_CODES = ['BT', 'LD', 'OC', 'PS', 'WT']

const isChickenProduct = (item: any): boolean => {
  const categoryCode = item.products?.categories?.category_code
  const categoryName = item.products?.categories?.category_name
  if (categoryCode && CHICKEN_CATEGORY_CODES.includes(categoryCode.toUpperCase())) return true
  if (categoryName && categoryName.toLowerCase().includes('chicken')) return true
  return false
}

const showLoadingOverlay = (): HTMLDivElement => {
  const overlay = document.createElement('div')
  overlay.id = 'pdf-loading-overlay'
  overlay.style.cssText = `
    position: fixed; top: 0; left: 0;
    width: 100%; height: 100%;
    background: rgba(0,0,0,0.7);
    display: flex; align-items: center; justify-content: center;
    z-index: 99999;
  `
  overlay.innerHTML = `
    <div style="background:white;padding:30px;border-radius:10px;text-align:center;">
      <div style="font-size:18px;font-weight:bold;margin-bottom:15px;">Generating PDF...</div>
      <div style="width:50px;height:50px;border:5px solid #f3f3f3;border-top:5px solid #333;border-radius:50%;animation:spin 1s linear infinite;margin:0 auto;"></div>
      <style>@keyframes spin{0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}</style>
    </div>
  `
  document.body.appendChild(overlay)
  return overlay
}

const hideLoadingOverlay = (overlay: HTMLDivElement) => {
  if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay)
}

const numberToWords = (num: number): string => {
  if (num === 0) return 'Zero Rupees Only'
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

  const convertHundreds = (n: number): string => {
    if (n >= 100) return ones[Math.floor(n / 100)] + ' Hundred ' + convertHundreds(n % 100)
    if (n >= 20) return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ones[n % 10] : '')
    return ones[n]
  }

  const intPart = Math.floor(num)
  const decPart = Math.round((num - intPart) * 100)

  let result = ''
  if (intPart >= 100000) {
    result += convertHundreds(Math.floor(intPart / 100000)) + ' Lakh '
    const rem = intPart % 100000
    if (rem >= 1000) result += convertHundreds(Math.floor(rem / 1000)) + ' Thousand '
    result += convertHundreds(rem % 1000)
  } else if (intPart >= 1000) {
    result += convertHundreds(Math.floor(intPart / 1000)) + ' Thousand '
    result += convertHundreds(intPart % 1000)
  } else {
    result += convertHundreds(intPart)
  }

  result = result.trim() + ' Rupees'
  if (decPart > 0) result += ' and ' + convertHundreds(decPart) + ' Cents'
  return result + ' Only'
}

const generateTaxInvoiceHTML = (order: any): string => {
  const fmt = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const invoiceNo = order.taxInvoiceNo || `TXN-${order.order_display_id}`
  const salesOrderNo = order.order_display_id
  const invoiceDate = formatDate(order.delivery_date || order.created_at)
  const deliveryDate = order.delivery_date ? formatDate(order.delivery_date) : formatDate(order.created_at)
  const totalExVat = (order.total_amount || 0) - (order.vat_amount || 0)
  const vatAmount = order.vat_amount || 0
  const totalIncVat = order.total_amount || 0
  const customer = (order as any).customers || {}
  const placeOfSupply = customer.place_of_supply || customer.address || ''

  // Build item rows — identical logic to TaxInvoiceModal
  const itemRowsHtml = (order.order_items || []).map((item: any, i: number) => {
    const product = item.products || {}
    const weightPerPackKg = product.weight_per_pack_kg || 0
    const unitType = product.unit_type || ''
    const price = item.price || 0

    const isChicken = isChickenProduct(item)
    let billingQuantity: number
    if (isChicken && item.final_delivery_weight_kg && item.final_delivery_weight_kg > 0) {
      billingQuantity = item.final_delivery_weight_kg
    } else if (item.loaded_quantity && item.loaded_quantity > 0) {
      billingQuantity = item.loaded_quantity
    } else {
      billingQuantity = item.quantity || 0
    }

    let displayQuantity = ''
    let calcQuantity = billingQuantity
    if (unitType === 'Packs' && weightPerPackKg > 0) {
      const packs = Math.round(billingQuantity / weightPerPackKg)
      displayQuantity = `${packs} Packs`
      calcQuantity = packs
    } else {
      displayQuantity = `${billingQuantity} Kg`
    }

    const amount = calcQuantity * price

    return `
      <tr>
        <td style="border:1px solid #d1d5db; padding:5px 8px; font-size:13px; color:#1a4e8c;">${i + 1}</td>
        <td style="border:1px solid #d1d5db; padding:5px 8px; font-size:13px; color:#1a4e8c;">${product.name || ''}</td>
        <td style="border:1px solid #d1d5db; padding:5px 8px; font-size:13px; text-align:center; color:#1a4e8c;">${displayQuantity}</td>
        <td style="border:1px solid #d1d5db; padding:5px 8px; font-size:13px; text-align:right; color:#1a4e8c;">${fmt(price)}</td>
        <td style="border:1px solid #d1d5db; padding:5px 8px; font-size:13px; text-align:right; color:#1a4e8c;">${fmt(amount)}</td>
      </tr>`
  }).join('')

  // Filler rows to pad to minimum 3 item rows
  const fillerCount = Math.max(0, 3 - (order.order_items || []).length)
  const fillerRowsHtml = Array.from({ length: fillerCount }).map(() =>
    `<tr>
      <td colspan="5" style="border:1px solid #d1d5db; padding:0; height:22px;">&nbsp;</td>
    </tr>`
  ).join('')

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    @page { size: A4 portrait; margin: 10mm 12mm 10mm 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 13px;
      color: #1a4e8c;
      background: #fff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    table { width: 100%; border-collapse: collapse; }
  </style>
</head>
<body>

<!-- ═══════════════════════════════════════
     OUTER WRAPPER — matches modal border
═════════════════════════════════════════ -->
<div style="border:1px solid #d1d5db; color:#1a4e8c; font-family:Arial,Helvetica,sans-serif; font-size:13px;">

  <!-- TITLE ROW -->
  <div style="display:flex; justify-content:center; align-items:center; padding:7px; border-bottom:1px solid #d1d5db;">
    <div style="border:2px solid #1a4e8c; padding:4px 32px; display:inline-block;">
      <span style="font-weight:700; font-size:15px; letter-spacing:1px; color:#1a4e8c;">Tax Invoice</span>
    </div>
  </div>

  <!-- META ROW: Date of Invoice | Tax Invoice No. | Delivered No. -->
  <table style="border-collapse:collapse; width:100%;">
    <tr>
      <!-- COL 1: Date of Invoice -->
      <td style="width:33.33%; border-bottom:1px solid #d1d5db; border-right:1px solid #d1d5db; padding:6px 10px; font-size:13px; color:#1a4e8c;">
        <span style="font-weight:700;">Date of Invoice:</span> ${invoiceDate}
      </td>
      <!-- COL 2: Delivered No. -->
      <td style="width:33.33%; border-bottom:1px solid #d1d5db; border-right:1px solid #d1d5db; padding:6px 10px; font-size:13px; color:#1a4e8c;">
        <span style="font-weight:700;">Delivered No.:</span> ${salesOrderNo}
      </td>
      <!-- COL 3: Tax Invoice No. -->
      <td style="width:33.34%; border-bottom:1px solid #d1d5db; padding:6px 10px; font-size:13px; color:#1a4e8c;">
        <span style="font-weight:700;">Tax Invoice No.:</span><br>${invoiceNo}
      </td>
    </tr>
  </table>

  <!-- SUPPLIER / CUSTOMER ROW -->
  <table style="border-collapse:collapse; width:100%;">
    <tr style="vertical-align:top;">
      <!-- SUPPLIER (fixed Weehena Farms data) -->
      <td style="width:50%; border-bottom:1px solid #d1d5db; border-right:1px solid #d1d5db; padding:8px 10px; font-size:13px; color:#1a4e8c;">
        <div style="margin-bottom:3px;"><span style="font-weight:700;">Supplier's TIN:</span> 101052222</div>
        <div style="margin-bottom:3px;"><span style="font-weight:700;">Supplier's Name:</span> Weehena Farms</div>
        <div style="margin-bottom:3px;">
          <span style="font-weight:700;">Address:</span> Weehena Farms<br>
          &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;193 Ihala Mahawewa, Mahawewa.
        </div>
        <div style="margin-top:5px;"><span style="font-weight:700;">Telephone No:</span> 032-2254209</div>
      </td>
      <!-- CUSTOMER (dynamic) -->
      <td style="width:50%; border-bottom:1px solid #d1d5db; padding:8px 10px; font-size:13px; color:#1a4e8c;">
        <div style="margin-bottom:3px;"><span style="font-weight:700;">Purchaser's TIN:</span> ${customer.tin_number || ''}</div>
        <div style="margin-bottom:3px;"><span style="font-weight:700;">Purchaser's Name:</span> ${customer.name || ''}</div>
        <div style="margin-bottom:3px;"><span style="font-weight:700;">Address:</span> ${customer.address || ''}</div>
        <div style="margin-top:5px;"><span style="font-weight:700;">Telephone No:</span> ${customer.phone_number || ''}</div>
       </td>
    </tr>
  </table>

  <!-- DATE OF DELIVERY / PLACE OF SUPPLY ROW -->
  <table style="border-collapse:collapse; width:100%;">
    <tr>
      <td style="width:50%; border-bottom:1px solid #d1d5db; border-right:1px solid #d1d5db; padding:6px 10px; font-size:13px; color:#1a4e8c;">
        <span style="font-weight:700;">Date of Delivery:</span> ${deliveryDate}
       </td>
      <td style="width:50%; border-bottom:1px solid #d1d5db; padding:6px 10px; font-size:13px; color:#1a4e8c;">
        <span style="font-weight:700;">Place of Supply:</span> ${placeOfSupply}
       </td>
    </tr>
  </table>

  <!-- ADDITIONAL INFORMATION ROW -->
  <div style="border-bottom:1px solid #d1d5db; padding:6px 10px; min-height:28px; font-size:13px; color:#1a4e8c;">
    <span style="font-weight:700;">Additional Information If any:</span>
  </div>

  <!-- ITEMS TABLE -->
  <table style="border-collapse:collapse; width:100%;">
    <thead>
      <tr style="background-color:#e8f0fb;">
        <th style="border:1px solid #d1d5db; padding:6px 8px; text-align:left; font-size:13px; font-weight:700; color:#1a4e8c; width:8%;">Reference</th>
        <th style="border:1px solid #d1d5db; padding:6px 8px; text-align:left; font-size:13px; font-weight:700; color:#1a4e8c;">Description of Goods or Services</th>
        <th style="border:1px solid #d1d5db; padding:6px 8px; text-align:center; font-size:13px; font-weight:700; color:#1a4e8c; width:13%;">Quantity (Kg)</th>
        <th style="border:1px solid #d1d5db; padding:6px 8px; text-align:right; font-size:13px; font-weight:700; color:#1a4e8c; width:14%;">Unit Price</th>
        <th style="border:1px solid #d1d5db; padding:6px 8px; text-align:right; font-size:13px; font-weight:700; color:#1a4e8c; width:16%;">Amount Excluding<br>VAT (Rs.)</th>
      </tr>
    </thead>
    <tbody>
      ${itemRowsHtml}
      ${fillerRowsHtml}
    </tbody>
  </table>

  <!-- TOTALS -->
  <table style="border-collapse:collapse; width:100%;">
    <tr>
      <td style="border-top:1px solid #d1d5db; border-left:1px solid #d1d5db; border-bottom:1px solid #d1d5db; padding:6px 10px; font-size:13px; font-weight:700; color:#1a4e8c;">
        Total Value of Supply
      </td>
      <td style="border:1px solid #d1d5db; padding:6px 10px; text-align:right; font-size:13px; color:#1a4e8c; width:180px;">
        ${fmt(totalExVat)}
       </td>
    </tr>
    <tr>
      <td style="border-left:1px solid #d1d5db; border-bottom:1px solid #d1d5db; padding:6px 10px; font-size:13px; font-weight:700; color:#1a4e8c;">
        Vat Amount (Total Value Of Supply @18%)
       </td>
      <td style="border-right:1px solid #d1d5db; border-bottom:1px solid #d1d5db; padding:6px 10px; text-align:right; font-size:13px; color:#1a4e8c; width:180px;">
        ${fmt(vatAmount)}
       </td>
    </tr>
    <tr>
      <td style="border-left:1px solid #d1d5db; border-bottom:1px solid #d1d5db; padding:6px 10px; font-size:13px; font-weight:700; color:#1a4e8c;">
        Total Amount including VAT
       </td>
      <td style="border-right:1px solid #d1d5db; border-bottom:1px solid #d1d5db; padding:6px 10px; text-align:right; font-size:13px; font-weight:700; color:#1a4e8c; width:180px;">
        ${fmt(totalIncVat)}
       </td>
    </tr>
  </table>

  <!-- TOTAL AMOUNT IN WORDS -->
  <div style="border-left:1px solid #d1d5db; border-right:1px solid #d1d5db; border-bottom:1px solid #d1d5db; padding:6px 10px; font-size:13px; color:#1a4e8c;">
    <span style="font-weight:700;">Total Amount in word</span> :${numberToWords(totalIncVat)}
  </div>

  <!-- MODE OF PAYMENT -->
  <div style="border-left:1px solid #d1d5db; border-right:1px solid #d1d5db; border-bottom:1px solid #d1d5db; padding:6px 10px; font-size:13px; color:#1a4e8c;">
    <span style="font-weight:700;">Mode of Payment</span> : CREDIT
  </div>

  <!-- FOOTER -->
  <div style="border-top:1px solid #d1d5db; padding:8px 12px; color:#1a4e8c;">
    <table style="border-collapse:collapse; width:100%;">
      <tr style="vertical-align:top;">
        <td style="width:33.33%; padding-right:12px; font-size:11px; color:#1a4e8c;">
          <div style="font-weight:700; margin-bottom:4px; font-size:11px;">Registered Address Contact Info</div>
          <div>No. 193,</div>
          <div>Ihala Mahawewa</div>
          <div>Mahawewa</div>
          <div style="margin-top:8px;">032-2254209</div>
          <div>acc@weehenafarms.com</div>
         </td>
        <td style="width:33.33%; padding-right:12px; font-size:11px; color:#1a4e8c;">
          <div style="font-weight:700; margin-bottom:4px; font-size:11px;">Bank Details</div>
          <div>Weehena Farms</div>
          <div>101000665775</div>
          <div>NDB</div>
          <div>Chilaw</div>
         </td>
        <td style="width:33.34%; font-size:11px; color:#1a4e8c;">
          <div style="font-weight:700; margin-bottom:4px; font-size:11px;">&nbsp;</div>
          <div>N.S.Victor</div>
          <div>303100110000081</div>
          <div>People's Bank</div>
          <div>Mahawewa</div>
         </td>
       </tr>
     </table>
    <div style="margin-top:6px; font-size:11px; color:#9ca3af; font-style:italic;">
      This is a Computer Generated Document No Signature is required.
    </div>
  </div>

</div>

</body>
</html>`
}

export const exportTaxInvoiceToPDF = async (order: any): Promise<void> => {
  let overlay: HTMLDivElement | null = null
  let iframe: HTMLIFrameElement | null = null

  try {
    overlay = showLoadingOverlay()
    const htmlContent = generateTaxInvoiceHTML(order)

    iframe = document.createElement('iframe')
    iframe.style.cssText = `
      position: fixed; top: 0; left: 0;
      width: 210mm; height: 297mm;
      border: none; z-index: 99998; background: white;
    `
    document.body.appendChild(iframe)

    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document
    if (!iframeDoc) throw new Error('Cannot access iframe document')

    iframeDoc.open()
    iframeDoc.write(htmlContent)
    iframeDoc.close()

    await new Promise(resolve => setTimeout(resolve, 600))

    const invoiceNo = order.taxInvoiceNo || `TXN-${order.order_display_id}`

    const options = {
      margin: [10, 12, 10, 12],
      filename: `TaxInvoice_${invoiceNo}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: {
        scale: 3,
        useCORS: false,
        allowTaint: true,
        logging: false,
        backgroundColor: '#ffffff',
        windowWidth: 794,
        windowHeight: 1050,
        removeContainer: false,
        imageTimeout: 0,
        ignoreElements: (element: Element) => element.tagName === 'IMG'
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true },
      pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
    }

    await html2pdf()
      .set(options)
      .from(iframeDoc.body)
      .save()

  } catch (error: any) {
    console.error('Error exporting Tax Invoice PDF:', error)
    alert(`Failed to export PDF: ${error.message || 'Unknown error'}`)
    throw error
  } finally {
    await new Promise(resolve => setTimeout(resolve, 500))
    if (iframe && iframe.parentNode) document.body.removeChild(iframe)
    if (overlay) hideLoadingOverlay(overlay)
  }
}

// ─── Generate PDF as Blob (for upload, not download) ──────────────────────────
export const generateTaxInvoicePDFBlob = async (order: any): Promise<Blob> => {
  let iframe: HTMLIFrameElement | null = null
  try {
    const htmlContent = generateTaxInvoiceHTML(order)
    iframe = document.createElement('iframe')
    iframe.style.cssText = `
      position: fixed; top: -9999px; left: -9999px;
      width: 210mm; height: 297mm;
      border: none; background: white;
    `
    document.body.appendChild(iframe)
    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document
    if (!iframeDoc) throw new Error('Cannot access iframe document')
    iframeDoc.open()
    iframeDoc.write(htmlContent)
    iframeDoc.close()
    await new Promise(resolve => setTimeout(resolve, 600))
    const invoiceNo = order.taxInvoiceNo || `TXN-${order.order_display_id}`
    const options = {
      margin: [10, 12, 10, 12],
      filename: `TaxInvoice_${invoiceNo}.pdf`,
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: {
        scale: 3,
        useCORS: false,
        allowTaint: true,
        logging: false,
        backgroundColor: '#ffffff',
        windowWidth: 794,
        windowHeight: 1050,
        removeContainer: false,
        imageTimeout: 0,
        ignoreElements: (element: Element) => element.tagName === 'IMG'
      },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait', compress: true },
      pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
    }
    const blob: Blob = await html2pdf()
      .set(options)
      .from(iframeDoc.body)
      .outputPdf('blob')
    return blob
  } finally {
    await new Promise(resolve => setTimeout(resolve, 300))
    if (iframe && iframe.parentNode) document.body.removeChild(iframe)
  }
}

// ─── Upload PDF to Bolt Database Storage and return public URL ─────────────────────
export const uploadTaxInvoicePDFAndGetUrl = async (
  order: any,
  supabaseClient: any
): Promise<string> => {
  const invoiceNo = order.taxInvoiceNo || `TXN-${order.order_display_id}`
  const fileName = `TaxInvoice_${invoiceNo}.pdf`
  const blob = await generateTaxInvoicePDFBlob(order)
  const { error } = await supabaseClient.storage
    .from('tax-invoices')
    .upload(fileName, blob, {
      contentType: 'application/pdf',
      upsert: true,
    })
  if (error) {
    console.error('Supabase storage upload error:', error)
    throw new Error(`Storage upload failed: ${error.message}`)
  }
  const { data } = supabaseClient.storage
    .from('tax-invoices')
    .getPublicUrl(fileName)
  return data.publicUrl
}