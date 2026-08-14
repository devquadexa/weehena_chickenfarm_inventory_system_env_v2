import React from 'react'
import { X, Download, FileText } from 'lucide-react'
import { exportTaxInvoiceToPDF } from '../lib/taxInvoicePDFExport'
import { formatDate } from '../utils/formatters'

interface TaxInvoiceModalProps {
  order: any
  onClose: () => void
}

// Chicken category codes - same as SalesOrders.tsx
const CHICKEN_CATEGORY_CODES = ['BT', 'LD', 'OC', 'PS', 'WT']

const isChickenProduct = (item: any): boolean => {
  const categoryCode = item.products?.categories?.category_code
  const categoryName = item.products?.categories?.category_name
  if (categoryCode && CHICKEN_CATEGORY_CODES.includes(categoryCode.toUpperCase())) return true
  if (categoryName && categoryName.toLowerCase().includes('chicken')) return true
  return false
}

export const TaxInvoiceModal: React.FC<TaxInvoiceModalProps> = ({ order, onClose }) => {
  const customer = (order as any).customers || {}
  const invoiceNo = order.taxInvoiceNo || `TXN-${order.order_display_id}`
  const salesOrderNo = order.order_display_id
  const invoiceDate = formatDate(order.delivery_date || order.created_at)
  const deliveryDate = order.delivery_date ? formatDate(order.delivery_date) : formatDate(order.created_at)
  const totalExVat = (order.total_amount || 0) - (order.vat_amount || 0)
  const vatAmount = order.vat_amount || 0
  const totalIncVat = order.total_amount || 0

  // Place of supply: use customer's place_of_supply field if set, else fallback to address
  const placeOfSupply = customer.place_of_supply || customer.address || ''

  const numberToWords = (num: number): string => {
    if (num === 0) return 'Zero Rupees Only'
    const ones = [
      '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
      'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
      'Seventeen', 'Eighteen', 'Nineteen'
    ]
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

  const fmt = (n: number) =>
    n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 z-[60]">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[95vh] flex flex-col">

        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 flex-shrink-0">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-blue-700" />
            <h2 className="text-lg font-bold text-gray-900">Tax Invoice - {invoiceNo}</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => exportTaxInvoiceToPDF({ ...order, taxInvoiceNo: order.taxInvoiceNo })}
              className="flex items-center gap-2 px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 transition-colors text-sm font-medium"
            >
              <Download className="w-4 h-4" />
              Export PDF
            </button>
            <button
              onClick={onClose}
              className="p-2 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Invoice Body - Scrollable */}
        <div className="overflow-y-auto flex-1 p-6">
          <div className="border border-gray-300 font-sans text-sm" style={{ color: '#1a4e8c' }}>

            {/* Title */}
            <div className="flex justify-center py-3 border-b border-gray-300">
              <div className="border-2 px-8 py-1" style={{ borderColor: '#1a4e8c' }}>
                <span className="font-bold text-base tracking-wide" style={{ color: '#1a4e8c' }}>
                  Tax Invoice
                </span>
              </div>
            </div>

            {/* Row 1: Date and Invoice No */}
            <div className="grid grid-cols-3">
              <div className="border-b border-r border-gray-300 p-3">
                <span className="font-semibold">Date of Invoice:</span> {invoiceDate}
              </div>
              <div className="border-b border-r border-gray-300 p-3">
                <span className="font-semibold">Tax Invoice No.:</span> {invoiceNo}
              </div>
              <div className="border-b border-gray-300 p-3">
                <span className="font-semibold">Delivered No.:</span> {salesOrderNo}
              </div>
            </div>

            {/* Row 2: Supplier and Purchaser */}
            <div className="grid grid-cols-2">
              {/* CHANGE 1: Fixed supplier details */}
              <div className="border-b border-r border-gray-300 p-3 space-y-1">
                <div><span className="font-semibold">Supplier's TIN:</span> 101052222</div>
                <div><span className="font-semibold">Supplier's Name:</span> Weehena Farms</div>
                <div>
                  <span className="font-semibold">Address:</span> Weehena Farms<br />
                  193 Ihala Mahawewa, Mahawewa.
                </div>
                <div className="pt-3">
                  <span className="font-semibold">Telephone No:</span> 032-2254209
                </div>
              </div>
              <div className="border-b border-gray-300 p-3 space-y-1">
                <div><span className="font-semibold">Purchaser's TIN:</span> {customer.tin_number || ''}</div>
                <div><span className="font-semibold">Purchaser's Name:</span> {customer.name || ''}</div>
                <div><span className="font-semibold">Address:</span> {customer.address || ''}</div>
                <div className="pt-3">
                  <span className="font-semibold">Telephone No:</span> {customer.phone_number || ''}
                </div>
              </div>
            </div>

            {/* Row 3: Date of Delivery and Place of Supply */}
            <div className="grid grid-cols-2">
              <div className="border-b border-r border-gray-300 p-3">
                <span className="font-semibold">Date of Delivery:</span> {deliveryDate}
              </div>
              {/* CHANGE 5: Place of supply from customer field */}
              <div className="border-b border-gray-300 p-3">
                <span className="font-semibold">Place of Supply:</span> {placeOfSupply}
              </div>
            </div>

            {/* Row 4: Additional Information */}
            <div className="border-b border-gray-300 p-3 min-h-[60px]">
              <span className="font-semibold">Additional Information If any:</span>
            </div>

            {/* Items Table - CHANGE 4: Use final_delivery_weight_kg for chicken products */}
            <table className="w-full border-collapse">
              <thead>
                <tr style={{ backgroundColor: '#e8f0fb' }}>
                  <th className="border border-gray-300 p-2 text-left text-xs font-bold w-12">
                    Reference
                  </th>
                  <th className="border border-gray-300 p-2 text-left text-xs font-bold">
                    Description of Goods or Services
                  </th>
                  <th className="border border-gray-300 p-2 text-center text-xs font-bold w-24">
                    Quantity (Kg)
                  </th>
                  <th className="border border-gray-300 p-2 text-right text-xs font-bold w-28">
                    Unit Price
                  </th>
                  <th className="border border-gray-300 p-2 text-right text-xs font-bold w-36">
                    Amount Excluding VAT (Rs.)
                  </th>
                </tr>
              </thead>
              <tbody>
                {(order.order_items || []).map((item: any, i: number) => {
                  const product = item.products || {}
                  const weightPerPackKg = product.weight_per_pack_kg || 0
                  const unitType = product.unit_type || ''
                  const price = item.price || 0

                  // CHANGE 4: Priority = final_delivery_weight_kg (if set) > loaded_quantity > quantity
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

                  return (
                    <tr key={item.id || i}>
                      <td className="border border-gray-300 p-2 text-xs">{i + 1}</td>
                      <td className="border border-gray-300 p-2 text-xs">{product.name || ''}</td>
                      <td className="border border-gray-300 p-2 text-xs text-center">
                        {displayQuantity}
                      </td>
                      <td className="border border-gray-300 p-2 text-xs text-right">
                        {fmt(price)}
                      </td>
                      <td className="border border-gray-300 p-2 text-xs text-right">
                        {fmt(amount)}
                      </td>
                    </tr>
                  )
                })}
                {/* Filler rows to match reference design */}
                {Array.from({ length: Math.max(0, 5 - (order.order_items || []).length) }).map((_, i) => (
                  <tr key={`filler-${i}`}>
                    <td className="border border-gray-300 p-3" colSpan={5}>&nbsp;</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Totals */}
            <div className="grid grid-cols-[1fr_auto]">
              <div className="border-t border-l border-b border-gray-300 p-3 font-semibold text-sm">
                Total Value of Supply
              </div>
              <div className="border border-gray-300 p-3 text-right text-sm min-w-[160px]">
                {fmt(totalExVat)}
              </div>
            </div>
            <div className="grid grid-cols-[1fr_auto]">
              <div className="border-l border-b border-gray-300 p-3 font-semibold text-sm">
                Vat Amount (Total Value Of Supply @18%)
              </div>
              <div className="border-r border-b border-gray-300 p-3 text-right text-sm min-w-[160px]">
                {fmt(vatAmount)}
              </div>
            </div>
            <div className="grid grid-cols-[1fr_auto]">
              <div className="border-l border-b border-gray-300 p-3 font-semibold text-sm">
                Total Amount including VAT
              </div>
              <div className="border-r border-b border-gray-300 p-3 text-right text-sm min-w-[160px] font-bold">
                {fmt(totalIncVat)}
              </div>
            </div>

            {/* Total in Words */}
            <div className="border-l border-r border-b border-gray-300 p-3 text-sm">
              <span className="font-semibold">Total Amount in word</span>{' '}
              :{numberToWords(totalIncVat)}
            </div>

            {/* CHANGE 2: Mode of Payment always shows Credit with others struck through */}
            <div className="border-l border-r border-b border-gray-300 p-3 text-sm">
              <span className="font-semibold">Mode of Payment</span>{' '}
              : CREDIT
            </div>

            {/* Footer info matching reference photo */}
            <div className="border-t border-gray-300 p-3">
              <div className="grid grid-cols-3 gap-4 text-xs">
                <div>
                  <div className="font-semibold mb-1">Registered Address Contact Info</div>
                  <div>No. 193,</div>
                  <div>Ihala Mahawewa</div>
                  <div>Mahawewa</div>
                  <div className="mt-2">032-2254209</div>
                  <div>acc@weehenafarms.com</div>
                </div>
                <div>
                  <div className="font-semibold mb-1">Bank Details</div>
                  <div>Weehena Farms</div>
                  <div>101000665775</div>
                  <div>NDB</div>
                  <div>Chilaw</div>
                </div>
                <div>
                  <div className="font-semibold mb-1">&nbsp;</div>
                  <div>N.S.Victor</div>
                  <div>303100110000081</div>
                  <div>People's Bank</div>
                  <div>Mahawewa</div>
                </div>
              </div>
              <div className="mt-3 text-xs text-gray-500 italic">
                This is a Computer Generated Document No Signature is required.
              </div>
            </div>

          </div>
        </div>
      </div>
    </div>
  )
}
