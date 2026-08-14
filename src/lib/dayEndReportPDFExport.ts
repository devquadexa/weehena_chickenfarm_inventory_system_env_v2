import html2pdf from 'html2pdf.js'
import { supabase } from './supabase'
import weehenaLogo from '../assets/images/Weehena Group of Companies.png'
import { formatDate } from '../utils/formatters'

// Add this NEW function at line 4 (before exportDayEndReportToPDF):
const showLoadingOverlay = (): HTMLDivElement => {
  const overlay = document.createElement('div')
  overlay.id = 'pdf-loading-overlay'
  overlay.style.cssText = `
    position: fixed;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    background: rgba(0, 0, 0, 0.7);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 99999;
  `
  overlay.innerHTML = `
    <div style="background: white; padding: 30px; border-radius: 10px; text-align: center;">
      <div style="font-size: 18px; font-weight: bold; margin-bottom: 15px;">Generating PDF...</div>
      <div style="width: 50px; height: 50px; border: 5px solid #f3f3f3; border-top: 5px solid #3498db; border-radius: 50%; animation: spin 1s linear infinite; margin: 0 auto;"></div>
      <style>
        @keyframes spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      </style>
    </div>
  `
  document.body.appendChild(overlay)
  return overlay
}

const hideLoadingOverlay = (overlay: HTMLDivElement) => {
  if (overlay && overlay.parentNode) {
    overlay.parentNode.removeChild(overlay)
  }
}

export const exportDayEndReportToPDF = async (reportId: string) => {
  let overlay: HTMLDivElement | null = null
  let iframe: HTMLIFrameElement | null = null
  
  try {
    // Show loading overlay
    overlay = showLoadingOverlay()
    
    // Fetch full report with all related data
    const { data: report, error } = await supabase
      .from('day_end_reports')
      .select(`
        *,
        sales_rep:users!sales_rep_id (username, first_name, last_name),
        day_end_report_items (*),
        day_end_report_cash_breakdown (*),
        day_end_report_expenses (*),
        day_end_report_inventory (*),
        day_end_report_returns (*),
        day_end_report_cheques (*)
      `)
      .eq('id', reportId)
      .single()

    if (error) {
      console.error('Supabase error:', error)
      throw new Error(`Failed to fetch report: ${error.message}`)
    }
    
    if (!report) {
      throw new Error('Report not found')
    }

    console.log('Report data loaded:', {
      items: report.day_end_report_items?.length || 0,
      cashBreakdown: report.day_end_report_cash_breakdown?.length || 0,
      expenses: report.day_end_report_expenses?.length || 0
    })

    // Check if report has items
    if (!report.day_end_report_items || report.day_end_report_items.length === 0) {
      throw new Error('This report has no order items. Please ensure the report was saved correctly.')
    }

    // Generate HTML content for PDF
    const htmlContent = generateReportHTML(report)
    console.log('HTML content generated, length:', htmlContent.length)

    // Create a completely detached container using iframe (more isolated)
    iframe = document.createElement('iframe')
    iframe.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 210mm;
      height: 297mm;
      border: none;
      z-index: 99998;
      background: white;
    `
    document.body.appendChild(iframe)

    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document
    if (!iframeDoc) throw new Error('Cannot access iframe document')

    iframeDoc.open()
    iframeDoc.write(htmlContent)
    iframeDoc.close()

    await new Promise(resolve => setTimeout(resolve, 500))

    // CRITICAL: Wait for iframe content to load
    await new Promise(resolve => setTimeout(resolve, 500))
    console.log('Iframe rendering complete')

    // Configure PDF options with improved settings
    const options = {
      margin: [10, 10, 10, 10],
      filename: `DayEndReport_${report.sales_rep_name.replace(/\s+/g, '_')}_${report.report_date}.pdf`,
      image: { 
        type: 'jpeg', 
        quality: 0.98 
      },
      html2canvas: { 
        scale: 2,
        useCORS: false,           // CRITICAL: Disable CORS to prevent image loading failures
        allowTaint: true,         // CRITICAL: Allow tainted canvas (needed for local images)
        logging: false,           // Disable logging in production
        backgroundColor: '#ffffff',
        windowWidth: 794, // A4 width in pixels at 96 DPI
        windowHeight: 1123, // A4 height in pixels at 96 DPI
        removeContainer: false,   // Keep container for debugging
        imageTimeout: 0,          // Don't wait for images to load
        ignoreElements: (element) => {
          // Ignore any img tags that might be in the container
          return element.tagName === 'IMG'
        }
      },
      jsPDF: { 
        unit: 'mm', 
        format: 'a4', 
        orientation: 'portrait',
        compress: true
      },
      pagebreak: { 
        mode: ['avoid-all', 'css', 'legacy'] 
      }
    }

    console.log('Starting PDF generation...')
    
    // Generate and download PDF from iframe content
    await html2pdf()
      .set(options)
      .from(iframeDoc.body)
      .save()
      .then(() => {
        console.log('PDF generated successfully')
      })
      .catch((pdfError: Error) => {
        console.error('PDF generation error:', pdfError)
        throw new Error(`PDF generation failed: ${pdfError.message}`)
      })

    console.log('PDF download initiated')

  } catch (error: any) {
    console.error('Error exporting PDF:', error)
    alert(`Failed to export PDF: ${error.message || 'Unknown error'}`)
    throw error
  } finally {
    // Clean up - delay to ensure PDF is saved
    await new Promise(resolve => setTimeout(resolve, 1000))
    
    // Clean up iframe
    if (iframe && iframe.parentNode) {
      document.body.removeChild(iframe)
      console.log('Iframe removed')
    }
    
    if (overlay) {
      hideLoadingOverlay(overlay)
      console.log('Overlay removed')
    }
  }
}

const generateReportHTML = (report: any): string => {
  const formatNumber = (num: number): string => {
    return num.toLocaleString('en-US', { 
      minimumFractionDigits: 2, 
      maximumFractionDigits: 2 
    });
  };
  
  const rawItems = report.day_end_report_items || []  // Use rawItems directly, no aggregation
  const cashBreakdown = report.day_end_report_cash_breakdown?.[0] || {}
  const expenses = report.day_end_report_expenses?.[0] || {}
  const inventory = report.day_end_report_inventory?.[0] || {}
  const returns = report.day_end_report_returns || []
  const cheques = report.day_end_report_cheques?.[0] || {}

  // Calculate totals from raw items (no aggregation)
  const totalSalesKg = rawItems.reduce((sum: number, item: any) => sum + item.sales_kg, 0)
  const totalCash = rawItems.reduce((sum: number, item: any) => sum + item.cash_amount, 0)
  const totalCheque = rawItems.reduce((sum: number, item: any) => sum + item.cheque_amount, 0)
  const totalCredit = rawItems.reduce((sum: number, item: any) => sum + item.credit_amount, 0)

  // Calculate cash breakdown total
  const cashTotal = 
    (cashBreakdown.denomination_5000 || 0) * 5000 +
    (cashBreakdown.denomination_2000 || 0) * 2000 +
    (cashBreakdown.denomination_1000 || 0) * 1000 +
    (cashBreakdown.denomination_500 || 0) * 500 +
    (cashBreakdown.denomination_100 || 0) * 100 +
    (cashBreakdown.denomination_50 || 0) * 50 +
    (cashBreakdown.denomination_20 || 0) * 20 +
    (cashBreakdown.denomination_10 || 0) * 10 +
    (cashBreakdown.denomination_5 || 0) * 5 +
    (cashBreakdown.denomination_2 || 0) * 2

  // Calculate expenses total
  const expensesTotal = 
    (expenses.parking || 0) +
    (expenses.diesel || 0) +
    (expenses.food || 0) +
    (expenses.other || 0)

  return `
  <!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <style>
      * { 
        box-sizing: border-box; 
        margin: 0; 
        padding: 0; 
      }
      body { 
        font-family: Arial, sans-serif; 
        font-size: 12px;
        line-height: 1.3;
        color: #1a1a1a;
        background: #fff;
      }
      table { 
        width: 100%;
        border-collapse: collapse;
      }
      .border-red { border-color: #dc2626; }
      @media print {
        .no-page-break {
          page-break-inside: avoid;
          break-inside: avoid;
        }
      }
      div[style*="border: 2px solid #000000"] {
        page-break-inside: avoid;
        break-inside: avoid;
      }
    </style>
  </head>
  <body>
    <div style="padding: 10px; max-width: 900px; margin: 0 auto; background-color: #ffffff;">
      
      <!-- Header -->
      <div style="margin-bottom: 12px; padding: 16px; background: #ffffff; border: 3px solid #000000; position: relative;">
        <div style="display: flex; align-items: center; gap: 16px;">
          <!-- Logo -->
          <div style="flex-shrink: 0;">
            <img src="${weehenaLogo}" alt="Weehena Logo" style="height: 60px; width: auto; display: block;" />
          </div>
          
          <!-- Company Info -->
          <div style="flex: 1; text-align: center;">
            <h1 style="margin: 0 0 4px 0; font-size: 26px; font-weight: bold; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 1px;">WEEHENA FARMS</h1>
            <div style="height: 3px; width: 100px; background: #000000; margin: 0 auto 6px;"></div>
            <h2 style="margin: 0 0 4px 0; font-size: 18px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif;">CASH SUMMARY</h2>
            <h3 style="margin: 0; font-size: 13px; color: #4a5568; font-weight: 600; font-family: Arial, sans-serif;">FRESH LINE DIVISION</h3>
          </div>
        </div>
        
        <!-- Report Metadata -->
        <div style="margin-top: 10px; padding-top: 8px; border-top: 1px solid #e5e7eb; display: flex; justify-content: space-between; color: #6b7280; font-size: 9px; font-family: Arial, sans-serif;">
          <div>Document No: DER-${new Date(report.report_date).toISOString().split('T')[0]}-${report.id.substring(0, 6).toUpperCase()}</div>
          <div>Generated: ${formatDate(new Date())} ${new Date().toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
        </div>
      </div>

      <!-- Report Details Section -->
      <div style="margin-bottom: 12px; padding: 0; background-color: #ffffff; border: 2px solid #000000; overflow: hidden;">
        <div style="padding: 12px 16px; background: #f5f5f5; border-bottom: 2px solid #000000;">
          <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 1px;">
            REPORT DETAILS
          </h3>
        </div>
        <div style="padding: 14px;">
          <table style="border-collapse: collapse;">
            <tr>
              <td style="width: 25%; padding: 8px 12px; border: none; vertical-align: top;">
                <strong style="color: #374151; font-size: 10px; font-weight: 700; font-family: Arial, sans-serif;">Date</strong>
              </td>
              <td style="width: 25%; padding: 8px 12px; border: none; vertical-align: top; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif; font-size: 11px;">${formatDate(report.report_date)}</td>
              <td style="width: 25%; padding: 8px 12px; border: none; vertical-align: top;">
                <strong style="color: #374151; font-size: 10px; font-weight: 700; font-family: Arial, sans-serif;">Area</strong>
              </td>
              <td style="width: 25%; padding: 8px 12px; border: none; vertical-align: top; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif; font-size: 11px;">${report.area || ''}</td>
            </tr>
            <tr style="background-color: #f9fafb;">
              <td style="padding: 8px 12px; border: none; vertical-align: top;">
                <strong style="color: #374151; font-size: 10px; font-weight: 700; font-family: Arial, sans-serif;">Sale Rep Name</strong>
              </td>
              <td style="padding: 8px 12px; border: none; vertical-align: top; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif; font-size: 11px;">${report.sales_rep_name}</td>
              <td style="padding: 8px 12px; border: none; vertical-align: top;">
                <strong style="color: #374151; font-size: 10px; font-weight: 700; font-family: Arial, sans-serif;">Vehicle No</strong>
              </td>
              <td style="padding: 8px 12px; border: none; vertical-align: top; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif; font-size: 11px;">${report.vehicle_no || ''}</td>
            </tr>
            <tr>
              <td style="padding: 8px 12px; border: none; vertical-align: top;">
                <strong style="color: #374151; font-size: 10px; font-weight: 700; font-family: Arial, sans-serif;">Driver's Name</strong>
              </td>
              <td style="padding: 8px 12px; border: none; vertical-align: top; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif; font-size: 11px;">${report.drivers_name || ''}</td>
              <td style="padding: 8px 12px; border: none; vertical-align: top;">
                <strong style="color: #374151; font-size: 10px; font-weight: 700; font-family: Arial, sans-serif;">Delivery Started</strong>
              </td>
              <td style="padding: 8px 12px; border: none; vertical-align: top; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif; font-size: 11px;">${report.delivery_started_time || ''} ${report.delivery_started_period || ''}</td>
            </tr>
            <tr style="background-color: #f9fafb;">
              <td style="padding: 8px 12px; border: none; vertical-align: top;">
                <strong style="color: #374151; font-size: 10px; font-weight: 700; font-family: Arial, sans-serif;">Helper's Name</strong>
              </td>
              <td style="padding: 8px 12px; border: none; vertical-align: top; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif; font-size: 11px;">${report.helpers_name || ''}</td>
              <td style="padding: 8px 12px; border: none; vertical-align: top;">
                <strong style="color: #374151; font-size: 10px; font-weight: 700; font-family: Arial, sans-serif;">Delivery End</strong>
              </td>
              <td style="padding: 8px 12px; border: none; vertical-align: top; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif; font-size: 11px;">${report.delivery_end_time || ''} ${report.delivery_end_period || ''}</td>
            </tr>
          </table>
        </div>
      </div>

      <!-- Orders Table -->
      <div style="margin-bottom: 12px; padding: 0; background-color: #ffffff; border: 2px solid #000000; overflow: hidden;">
        <div style="padding: 12px 16px; background: #f5f5f5; border-bottom: 2px solid #000000;">
          <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 1px;">
            ORDERS
          </h3>
        </div>
        <div style="padding: 0;">
          <table style="border-collapse: collapse;">
            <thead>
              <tr style="background: #f9fafb;">
                <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: center; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">NO</th>
                <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: left; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">CUSTOMER</th>
                <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: left; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">CODE</th>
                <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: center; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">BILL NO</th>
                <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">QTY (Kg)</th>
                <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">CASH</th>
                <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">CHEQUE</th>
                <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">CREDIT</th>
              </tr>
            </thead>
            <tbody>
              ${rawItems.map((item: any, index: number) => `
                <tr style="background-color: ${index % 2 === 0 ? '#ffffff' : '#fafbfc'};">
                  <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: center; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${index + 1}</td>
                  <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: left; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${item.customer_name}</td>
                  <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: left; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${item.customer_code || '-'}</td>
                  <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: center; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${item.bill_no || '-'}</td>
                  <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(item.sales_kg)}</td>
                  <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(item.cash_amount)}</td>
                  <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(item.cheque_amount)}</td>
                  <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(item.credit_amount)}</td>
                </tr>
              `).join('')}
              <tr style="background: #f5f5f5; border-top: 2px solid #000000;">
                <td colspan="4" style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 12px; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 0.5px;">TOTAL:</td>
                <td style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 12px; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 0.5px;">${formatNumber(rawItems.reduce((sum: number, item: any) => sum + item.sales_kg, 0))}</td>
                <td style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 12px; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 0.5px;">${formatNumber(rawItems.reduce((sum: number, item: any) => sum + item.cash_amount, 0))}</td>
                <td style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 12px; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 0.5px;">${formatNumber(rawItems.reduce((sum: number, item: any) => sum + item.cheque_amount, 0))}</td>
                <td style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 12px; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 0.5px;">${formatNumber(rawItems.reduce((sum: number, item: any) => sum + item.credit_amount, 0))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Cash Breakdown and Expenses Section (Two Columns) -->
      <div style="margin-bottom: 12px; padding: 0; background-color: #ffffff; border: 2px solid #000000; overflow: hidden;">
        <div style="padding: 12px 16px; background: #f5f5f5; border-bottom: 2px solid #000000;">
          <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 1px;">
            FINANCIAL SUMMARY
          </h3>
        </div>
        <div style="padding: 14px; display: flex; gap: 14px;">
          <!-- Left Column: Cash Breakdown -->
          <div style="flex: 1; padding: 16px; background-color: #fafafa; border: 1px solid #000000;">
            <h4 style="margin: 0 0 16px 0; font-size: 14px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; padding-bottom: 6px; border-bottom: 2px solid #000000;">Cash Breakdown</h4>
            <table style="border-collapse: collapse; width: 100%;">
              ${[
                { label: '5000', count: cashBreakdown.denomination_5000 || 0, value: 5000 },
                { label: '2000', count: cashBreakdown.denomination_2000 || 0, value: 2000 },
                { label: '1000', count: cashBreakdown.denomination_1000 || 0, value: 1000 },
                { label: '500', count: cashBreakdown.denomination_500 || 0, value: 500 },
                { label: '100', count: cashBreakdown.denomination_100 || 0, value: 100 },
                { label: '50', count: cashBreakdown.denomination_50 || 0, value: 50 },
                { label: '20', count: cashBreakdown.denomination_20 || 0, value: 20 },
                { label: '10', count: cashBreakdown.denomination_10 || 0, value: 10 },
                { label: '5', count: cashBreakdown.denomination_5 || 0, value: 5 },
                { label: '2', count: cashBreakdown.denomination_2 || 0, value: 2 }
              ].map(denom => `
                <tr>
                  <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">Rs. ${formatNumber(denom.value)} × ${denom.count === 0 ? '_____' : denom.count} =</td>
                  <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${denom.count === 0 ? '___________' : formatNumber(denom.count * denom.value)}</td>
                </tr>
              `).join('')}
              <tr style="border-top: 2px solid #000000;">
                <td style="padding: 12px 0 0 0; border: none; font-weight: 700; font-size: 13px; color: #1a1a1a; font-family: Arial, sans-serif;">Total =</td>
                <td style="padding: 12px 0 0 0; border: none; text-align: right; font-weight: 700; font-size: 13px; color: #1a1a1a; font-family: Arial, sans-serif;">${cashTotal === 0 ? '___________' : formatNumber(cashTotal)}</td>
              </tr>
            </table>
          </div>

          <!-- Right Column: Expenses -->
          <div style="flex: 1; padding: 16px; background-color: #fafafa; border: 1px solid #000000;">
            <h4 style="margin: 0 0 16px 0; font-size: 14px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; padding-bottom: 6px; border-bottom: 2px solid #000000;">Expenses</h4>
            <table style="border-collapse: collapse; width: 100%;">
              <tr>
                <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">Parking =</td>
                <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${(expenses.parking || 0) === 0 ? '___________' : formatNumber(expenses.parking || 0)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">Diesel =</td>
                <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${(expenses.diesel || 0) === 0 ? '___________' : formatNumber(expenses.diesel || 0)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">Food =</td>
                <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${(expenses.food || 0) === 0 ? '___________' : formatNumber(expenses.food || 0)}</td>
              </tr>
              <tr>
                <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">Other =</td>
                <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${(expenses.other || 0) === 0 ? '___________' : formatNumber(expenses.other || 0)}</td>
              </tr>
              <tr style="border-top: 2px solid #000000;">
                <td style="padding: 12px 0 0 0; border: none; font-weight: 700; font-size: 13px; color: #1a1a1a; font-family: Arial, sans-serif;">Total =</td>
                <td style="padding: 12px 0 0 0; border: none; text-align: right; font-weight: 700; font-size: 13px; color: #1a1a1a; font-family: Arial, sans-serif;">${expensesTotal === 0 ? '___________' : formatNumber(expensesTotal)}</td>
              </tr>
            </table>
          </div>
        </div>
      </div>

      <!-- Inventory and Number of Cheques Section (Two Columns) -->
      <div style="margin-bottom: 12px; padding: 0; background-color: #ffffff; border: 2px solid #000000; overflow: hidden;">
        <div style="padding: 12px 16px; background: #f5f5f5; border-bottom: 2px solid #000000;">
          <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 1px;">
            INVENTORY & PAYMENTS
          </h3>
        </div>
        <div style="padding: 14px; display: flex; gap: 14px;">
          <!-- Left Column: Inventory -->
          <div style="flex: 1; padding: 16px; background-color: #fafafa; border: 1px solid #000000;">
            <h4 style="margin: 0 0 16px 0; font-size: 14px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; padding-bottom: 6px; border-bottom: 2px solid #000000;">Inventory (Quantity in Kg)</h4>
            <table style="border-collapse: collapse; width: 100%;">
              <tbody>
                <tr>
                  <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">
                    <div style="font-weight: 700;">ISSUED</div>
                    <div style="font-size: 8px; color: #6b7280; margin-top: 2px;">Total Amounts of Loaded Quantities + On Demand Assignments</div>
                  </td>
                  <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(inventory.issue_qty_kg || 0)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">Bag Weight</td>
                  <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(inventory.bag_weight_kg || 0)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">
                    <div style="font-weight: 700;">SOLD</div>
                    <div style="font-size: 8px; color: #6b7280; margin-top: 2px;">Total Amounts of Final Delivery Weight + On Demand Order Weights</div>
                  </td>
                  <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(inventory.sale_qty_kg || 0)}</td>
                </tr>
                <tr>
                  <td style="padding: 8px 0; border: none; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">
                    <div style="font-weight: 700;">RETURNED</div>
                  </td>
                  <td style="padding: 8px 0; border: none; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(inventory.return_qty_kg || 0)}</td>
                </tr>
                <tr style="border-top: 2px solid #000000;">
                  <td style="padding: 12px 0 0 0; border: none; font-weight: 700; font-size: 13px; color: #1a1a1a; font-family: Arial, sans-serif;">
                    <div>Balance</div>
                    <div style="font-size: 8px; color: #6b7280; font-weight: 400; margin-top: 4px;">(ICE WEIGHT + FRESH WATER WEIGHT)</div>
                  </td>
                  <td style="padding: 12px 0 0 0; border: none; text-align: right; font-weight: 700; font-size: 13px; color: #1a1a1a; font-family: Arial, sans-serif;">${formatNumber(inventory.balance_qty_kg || 0)}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Right Column: Number of Cheques -->
          <div style="flex: 1; padding: 16px; background-color: #fafafa; border: 1px solid #000000;">
            <h4 style="margin: 0 0 16px 0; font-size: 14px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; padding-bottom: 6px; border-bottom: 2px solid #000000;">Number of Cheques</h4>
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; height: 150px;">
              <div style="font-size: 48px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; margin-bottom: 16px;">${cheques.number_of_cheques || 0}</div>
              <div style="font-size: 12px; color: #6b7280; font-family: Arial, sans-serif; text-align: center;">
                Total Cheque Amount: ${formatNumber(rawItems.reduce((sum: number, item: any) => sum + item.cheque_amount, 0))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Return Items -->
      ${returns.length > 0 ? `
        <div style="padding: 0; background-color: #ffffff; border: 2px solid #000000; overflow: hidden; margin-bottom: 12px;">
          <div style="padding: 12px 16px; background: #f5f5f5; border-bottom: 2px solid #000000;">
            <h3 style="margin: 0; font-size: 16px; font-weight: 700; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 1px;">
              RETURN ITEMS
            </h3>
          </div>
          <div style="padding: 0;">
            <table style="border-collapse: collapse; border: 1px solid #d1d5db;">
              <thead>
                <tr style="background: #f9fafb;">
                  <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: left; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">Return Item</th>
                  <th style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 11px; color: #1a1a1a; font-family: Arial, sans-serif; text-transform: uppercase; letter-spacing: 0.5px;">Weight (Kg)</th>
                </tr>
              </thead>
              <tbody>
                ${returns.map((ret: any, idx: number) => `
                  <tr style="background-color: ${idx % 2 === 0 ? '#ffffff' : '#f9fafb'};">
                    <td style="border: 1px solid #d1d5db; padding: 8px 12px; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${ret.return_item}</td>
                    <td style="border: 1px solid #d1d5db; padding: 8px 12px; text-align: right; font-size: 11px; color: #1a1a1a; font-weight: 500; font-family: Arial, sans-serif;">${formatNumber(ret.weight_kg)}</td>
                  </tr>
                `).join('')}
                <tr style="background: #f5f5f5; border-top: 2px solid #000000;">
                  <td style="border: 1px solid #d1d5db; padding: 10px 12px; font-weight: 700; font-size: 12px; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 0.5px;">Total</td>
                  <td style="border: 1px solid #d1d5db; padding: 10px 12px; text-align: right; font-weight: 700; font-size: 12px; color: #1a1a1a; font-family: Arial, sans-serif; letter-spacing: 0.5px;">
                    ${formatNumber(returns.reduce((sum: number, ret: any) => sum + ret.weight_kg, 0))}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      ` : ''}
      
      <!-- Professional Footer with Signatures -->
      <div style="margin-top: 16px; padding-top: 12px; border-top: 2px solid #000000;">
        <!-- Signature Section -->
        <div style="display: flex; justify-content: space-between; gap: 20px; margin-bottom: 16px;">
          <div style="flex: 1; text-align: center;">
            <div style="border-bottom: 2px solid #000000; margin-bottom: 6px; height: 40px;"></div>
            <div style="font-family: Arial, sans-serif; font-size: 11px; font-weight: 700; color: #1a1a1a;">Sales Representative</div>
            <div style="font-family: Arial, sans-serif; font-size: 9px; color: #6b7280; margin-top: 4px;">Signature & Date</div>
          </div>
          <div style="flex: 1; text-align: center;">
            <div style="border-bottom: 2px solid #000000; margin-bottom: 6px; height: 40px;"></div>
            <div style="font-family: Arial, sans-serif; font-size: 11px; font-weight: 700; color: #1a1a1a;">Verified By</div>
            <div style="font-family: Arial, sans-serif; font-size: 9px; color: #6b7280; margin-top: 4px;">Signature & Date</div>
          </div>
          <div style="flex: 1; text-align: center;">
            <div style="border-bottom: 2px solid #000000; margin-bottom: 6px; height: 40px;"></div>
            <div style="font-family: Arial, sans-serif; font-size: 11px; font-weight: 700; color: #1a1a1a;">Approved By</div>
            <div style="font-family: Arial, sans-serif; font-size: 9px; color: #6b7280; margin-top: 4px;">Signature & Date</div>
          </div>
        </div>
        
        <!-- Document Info Footer -->
        <div style="text-align: center; padding-top: 12px; border-top: 1px solid #d1d5db;">
          <div style="font-family: Arial, sans-serif; font-size: 9px; color: #6b7280;">
            This is an official document of Weehena Farms - Fresh Line Division
          </div>
          <div style="font-family: Arial, sans-serif; font-size: 9px; color: #9ca3af; margin-top: 4px;">
            For any queries, please contact your supervisor
          </div>
        </div>
      </div>
      
    </div>
  </body>
  </html>
`
}