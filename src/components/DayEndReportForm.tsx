import React, { useState, useEffect, useRef } from 'react'
import { useAuth } from '../hooks/useAuth'
import { supabase, Order, OnDemandOrder, DayEndReportItem } from '../lib/supabase'
import { FileText, Save, Send, Calendar, Loader, Download } from 'lucide-react'
import {
  calculateTotalKilosFromOrder,
  calculateTotalKilosFromOnDemandOrder as importedCalculateTotalKilosFromOnDemandOrder,
  getPaymentAmountByMethod as importedGetPaymentAmountByMethod,
  calculateCashBreakdownTotal,
  calculateExpensesTotal,
  validateReportData,
  getMostCommonVehicleNumber,
  aggregateReportItemsByCustomer
} from '../utils/dayEndReportHelpers'
import { exportDayEndReportToPDF } from '../lib/dayEndReportPDFExport'
import {
  calculateInventoryForDate,
  fetchReturnItems as fetchReturnItemsAuto,
  generateProductsSummary
} from '../utils/dayEndReportCalculations'
import { formatBagWeight } from '../utils/weightConversion';

export const DayEndReportForm: React.FC = () => {
  const { user } = useAuth()
  const isSavingRef = useRef(false)
  
  // Report header state
  const [reportDate, setReportDate] = useState(new Date().toISOString().split('T')[0])
  const [area, setArea] = useState('')
  const [salesRepName, setSalesRepName] = useState('')
  const [driversName, setDriversName] = useState('')
  const [helpersName, setHelpersName] = useState('')
  const [vehicleNo, setVehicleNo] = useState('')
  const [deliveryStartedTime, setDeliveryStartedTime] = useState('')
  const [deliveryStartedPeriod, setDeliveryStartedPeriod] = useState<'AM' | 'PM'>('AM')
  const [deliveryEndTime, setDeliveryEndTime] = useState('')
  const [deliveryEndPeriod, setDeliveryEndPeriod] = useState<'AM' | 'PM'>('PM')
  
  // Order items state
  const [reportItems, setReportItems] = useState<DayEndReportItem[]>([])
  
  // Cash breakdown state
  const [cashBreakdown, setCashBreakdown] = useState({
    denomination_5000: 0,
    denomination_2000: 0,
    denomination_1000: 0,
    denomination_500: 0,
    denomination_100: 0,
    denomination_50: 0,
    denomination_20: 0,
    denomination_10: 0,
    denomination_5: 0,
    denomination_2: 0
  })
  
  // Expenses state
  const [expenses, setExpenses] = useState({
    parking: 0,
    diesel: 0,
    food: 0,
    other: 0
  })
  
  // Inventory state
  const [inventory, setInventory] = useState({
    issue_qty_kg: 0,
    weighbridge_weight_kg: 0,
    sale_qty_kg: 0,
    return_qty_kg: 0,
    balance_qty_kg: 0,
    bag_weight_kg: 0
  })
  
  // Returns state
  const [returns, setReturns] = useState<Array<{ return_item: string; weight_kg: number }>>([])
  
  // Cheques state
  const [numberOfCheques, setNumberOfCheques] = useState(0)
  
  // UI state
  const [loading, setLoading] = useState(false)
  const [existingReportId, setExistingReportId] = useState<string | null>(null)
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null)
  const [exportingPDF, setExportingPDF] = useState(false)
  
  // New state variables
  const [isCalculatingInventory, setIsCalculatingInventory] = useState(false)
  const [autoPopulatedReturns, setAutoPopulatedReturns] = useState<Set<number>>(new Set())

  // Helper functions - Add these if not imported from helpers
  const calculateTotalKilosFromOnDemandOrder = (order: any): number => {
    // Use imported function if available, otherwise use local implementation
    if (importedCalculateTotalKilosFromOnDemandOrder) {
      return importedCalculateTotalKilosFromOnDemandOrder(order)
    }
    return Number(order.quantity_sold || 0)
  }

  const getPaymentAmountByMethod = (order: any, method: string): number => {
    // Use imported function if available, otherwise use local implementation
    if (importedGetPaymentAmountByMethod) {
      return importedGetPaymentAmountByMethod(order, method)
    }
    
    // For sales orders
    if (order.order_items) {
      const paymentMethod = order.payment_method
      const collectedAmount = order.collected_amount || 0
      if (method === 'Cash' && paymentMethod === 'Cash') return collectedAmount
      if (method === 'Cheque' && paymentMethod === 'Cheque') return collectedAmount
      if (method === 'Credit' && (paymentMethod === 'Net' || paymentMethod === 'Credit Card' || paymentMethod === 'Bank Transfer')) return collectedAmount
      return 0
    }

    
    // For on-demand orders
    if (order.payment_method === method) {
      return Number(order.collected_amount || 0)
    }
    
    return 0
  }

  // Initialize sales rep name and area
  useEffect(() => {
    if (user) {
      setSalesRepName(`${user.first_name} ${user.last_name}`)
      // Fetch area from customer_areas or user profile
      fetchSalesRepArea()
    }
  }, [user])

  // Fetch orders when date changes
  useEffect(() => {
    if (reportDate && user) {
      const checkAndFetch = async () => {
        const hasExistingDraft = await checkExistingReport()
        if (!hasExistingDraft) {
          await fetchOrdersForDate()
        }
      }
      checkAndFetch()
    }
  }, [reportDate, user])

  // Auto-calculate cash breakdown total
  useEffect(() => {
    // This will trigger UI update when denominations change
  }, [cashBreakdown])

  // Auto-calculate expenses total
  useEffect(() => {
    // This will trigger UI update when expenses change
  }, [expenses])

  const fetchSalesRepArea = async () => {
    // Fetch the sales rep's assigned area
    // This depends on your business logic - may come from user profile or customer_areas
    try {
      // Example: Query orders to find most common area
      const { data } = await supabase
        .from('orders')
        .select(`
          customers (
            customer_areas (
              area_name
            )
          )
        `)
        .eq('assigned_to', user?.id)
        .limit(1)
      
      if (data && data.length > 0) {
        const customerArea = (data[0] as any).customers?.customer_areas?.area_name
        if (customerArea) setArea(customerArea)
      }
    } catch (error) {
      console.error('Error fetching area:', error)
    }
  }

  const checkExistingReport = async (): Promise<boolean> => {
    try {
      const { data, error } = await supabase
        .from('day_end_reports')
        .select('id, status')
        .eq('sales_rep_id', user?.id)
        .eq('report_date', reportDate)
        .maybeSingle()

      if (data) {
        setExistingReportId(data.id)
        if (data.status === 'submitted') {
          setMessage({
            type: 'error',
            text: 'A report has already been submitted for this date. Please select a different date.'
          })
          return true
        } else {
          // Load draft report
          await loadDraftReport(data.id)
          return true
        }
      } else {
        setExistingReportId(null)
        return false
      }
    } catch (error) {
      console.error('Error checking existing report:', error)
      return false
    }
  }

  const loadDraftReport = async (reportId: string) => {
    // Load existing draft report data
    try {
      const { data: report } = await supabase
        .from('day_end_reports')
        .select(`
          *,
          day_end_report_items (*),
          day_end_report_cash_breakdown (*),
          day_end_report_expenses (*),
          day_end_report_inventory (*),
          day_end_report_returns (*),
          day_end_report_cheques (*)
        `)
        .eq('id', reportId)
        .single()

      if (report) {
        // Populate form fields with existing data
        setArea(report.area || '')
        setDriversName(report.drivers_name || '')
        setHelpersName(report.helpers_name || '')
        setVehicleNo(report.vehicle_no || '')
        // ... populate other fields
        setReportItems(report.day_end_report_items || [])
        if (report.day_end_report_cash_breakdown && report.day_end_report_cash_breakdown.length > 0) {
          setCashBreakdown(report.day_end_report_cash_breakdown[0])
        }
        // ... populate other sections
      }
    } catch (error) {
      console.error('Error loading draft report:', error)
    }
  }

  const fetchOrdersForDate = async () => {
    setLoading(true)
    try {
      // Fetch regular sales orders
      const { data: orders, error: ordersError } = await supabase
        .from('orders')
        .select(`
          *,
          order_items (
            *,
            products (
              *,
              categories (
                category_id,
                category_name,
                category_code
              )
            )
          ),
          customers (name, customer_display_id)
        `)
        .eq('assigned_to', user?.id)
        .in('status', ['Delivered', 'Delivered - Payment Partially Collected', 'Delivered - Payment Not Collected'])
        .gte('completed_at', `${reportDate}T00:00:00`)
        .lte('completed_at', `${reportDate}T23:59:59`)

      // Fetch on-demand orders
      const { data: onDemandOrders, error: onDemandError } = await supabase
        .from('on_demand_orders')
        .select(`
          *,
          customers (name, customer_display_id),
          on_demand_assignment_items (
            *,
            products (*)
          )
        `)
        .eq('sales_rep_id', user?.id)
        .gte('sale_date', `${reportDate}T00:00:00`)
        .lte('sale_date', `${reportDate}T23:59:59`)

      if (ordersError) throw ordersError
      if (onDemandError) throw onDemandError

      // Convert orders to report items - INDIVIDUAL ORDERS, NOT AGGREGATED
      const items: DayEndReportItem[] = []

      // Process sales orders - ONE ITEM PER ORDER
      if (orders) {
        orders.forEach((order: any) => {
          const totalKg = calculateTotalKilosFromOrder(order)
          const cashAmount = getPaymentAmountByMethod(order, 'Cash')
          const chequeAmount = getPaymentAmountByMethod(order, 'Cheque')
          const creditAmount = getPaymentAmountByMethod(order, 'Credit')
          
          // Generate products summary
          const productsSummary = generateProductsSummary(order.order_items || [])

          items.push({
            order_id: order.id,
            on_demand_order_id: null,
            customer_name: order.customers?.name || '',
            customer_code: order.customers?.customer_display_id || '',
            bill_no: order.receipt_no || order.order_display_id,
            sales_kg: totalKg,
            cash_amount: cashAmount,
            cheque_amount: chequeAmount,
            credit_amount: creditAmount,
            order_type: 'sales_order' as const,
            products_summary: productsSummary  // ADD THIS
          })
        })
      }

      // Process on-demand orders - GROUP BY CUSTOMER AND RECEIPT
      if (onDemandOrders) {
        // Group on-demand orders by customer and receipt number
        const groupedOnDemandOrders = new Map<string, any[]>()
        
        onDemandOrders.forEach((order: any) => {
          // Create a unique key combining customer identifier and receipt
          const customerKey = order.existing_customer_id || order.customer_name
          const receiptKey = order.receipt_no || order.on_demand_order_display_id
          const groupKey = `${customerKey}_${receiptKey}`
          
          if (!groupedOnDemandOrders.has(groupKey)) {
            groupedOnDemandOrders.set(groupKey, [])
          }
          groupedOnDemandOrders.get(groupKey)!.push(order)
        })
        
        // Process each group as a single line item
        groupedOnDemandOrders.forEach((ordersInGroup) => {
          // Use the first order for common data
          const firstOrder = ordersInGroup[0]
          
          // Calculate total kg across all orders in group
          let totalKg = 0
          let totalCash = 0
          let totalCheque = 0
          let totalCredit = 0
          const productsList: string[] = []
          
          ordersInGroup.forEach((order: any) => {
            totalKg += calculateTotalKilosFromOnDemandOrder(order)
            totalCash += getPaymentAmountByMethod(order, 'Cash')
            totalCheque += getPaymentAmountByMethod(order, 'Cheque')
            totalCredit += getPaymentAmountByMethod(order, 'Credit')
            
            // Build products list
            const assignmentItem = order.on_demand_assignment_items?.[0]
            const productName = assignmentItem?.products?.name || 'Product'
            productsList.push(`${productName} ${order.quantity_sold}kg`)
          })
          
          // Generate combined products summary
          const productsSummary = productsList.join(' + ')
          
          items.push({
            order_id: null,
            on_demand_order_id: firstOrder.id, // Use first order's ID for reference
            customer_name: firstOrder.customer_name || '',
            customer_code: firstOrder.customers?.customer_display_id || '',
            bill_no: firstOrder.receipt_no || firstOrder.on_demand_order_display_id,
            sales_kg: totalKg,
            cash_amount: totalCash,
            cheque_amount: totalCheque,
            credit_amount: totalCredit,
            order_type: 'on_demand_order' as const,
            products_summary: productsSummary
          })
        })
      }

      // DO NOT AGGREGATE - Set items directly
      setReportItems(items)

      // Auto-populate vehicle number if available
      const allOrders = [...(orders || []), ...(onDemandOrders || [])]
      const commonVehicle = getMostCommonVehicleNumber(allOrders)
      if (commonVehicle) setVehicleNo(commonVehicle)

      // Auto-calculate inventory
      await autoCalculateInventory()
      
      // Auto-populate return items
      await autoPopulateReturnItems()

    } catch (error) {
      console.error('Error fetching orders:', error)
      setMessage({ type: 'error', text: 'Failed to fetch orders for the selected date' })
    } finally {
      setLoading(false)
    }
  }

  const autoCalculateInventory = async () => {
    if (!user?.id || !reportDate) return
    
    setIsCalculatingInventory(true)
    try {
      const calculations = await calculateInventoryForDate(user.id, reportDate)
      setInventory({
        issue_qty_kg: calculations.issue_qty_kg,
        weighbridge_weight_kg: 0, // Deprecated
        bag_weight_kg: calculations.bag_weight_kg,
        sale_qty_kg: calculations.sale_qty_kg,
        return_qty_kg: calculations.return_qty_kg,
        balance_qty_kg: calculations.balance_qty_kg
      })
    } catch (error) {
      console.error('Error calculating inventory:', error)
      setMessage({ type: 'error', text: 'Failed to calculate inventory' })
    } finally {
      setIsCalculatingInventory(false)
    }
  }

  const autoPopulateReturnItems = async () => {
    if (!user?.id || !reportDate) return
    
    try {
      const returnItemsData = await fetchReturnItemsAuto(user.id, reportDate)
      
      if (returnItemsData.length > 0) {
        const formattedReturns = returnItemsData.map(item => ({
          return_item: item.return_item,
          weight_kg: item.weight_kg
        }))
        
        setReturns(formattedReturns)
        
        // Track which items are auto-populated (all initially)
        const autoPopulated = new Set<number>()
        formattedReturns.forEach((_, index) => autoPopulated.add(index))
        setAutoPopulatedReturns(autoPopulated)
      }
    } catch (error) {
      console.error('Error fetching return items:', error)
    }
  }

  const handleSaveDraft = async () => {
    await saveReport('draft')
  }

  const handleSubmit = async () => {
    // Add validation check for empty orders
    if (reportItems.length === 0) {
      setMessage({
        type: 'error',
        text: 'Cannot submit report with no orders. Please ensure you have delivered orders for this date.'
      })
      return
    }

    const validation = validateReportData(
      { report_date: reportDate, sales_rep_name: salesRepName },
      reportItems
    )

    if (!validation.isValid) {
      setMessage({
        type: 'error',
        text: validation.errors.join(', ')
      })
      return
    }

    await saveReport('submitted')
  }

  const saveReport = async (status: 'draft' | 'submitted') => {
    // Guard against concurrent saves
    if (isSavingRef.current) {
      console.log('Save already in progress, skipping...')
      return
    }
    isSavingRef.current = true
    setLoading(true)
    try {
      // Save or update main report
      const reportData = {
        sales_rep_id: user?.id,
        report_date: reportDate,
        area,
        sales_rep_name: salesRepName,
        drivers_name: driversName || null,
        helpers_name: helpersName || null,
        vehicle_no: vehicleNo || null,
        delivery_started_time: deliveryStartedTime || null,
        delivery_started_period: deliveryStartedPeriod,
        delivery_end_time: deliveryEndTime || null,
        delivery_end_period: deliveryEndPeriod,
        status,
        updated_at: new Date().toISOString()
      }

      let reportId = existingReportId

      if (existingReportId) {
        // Update existing report
        const { error } = await supabase
          .from('day_end_reports')
          .update(reportData)
          .eq('id', existingReportId)

        if (error) throw error
      } else {
        // Create new report
        const { data, error } = await supabase
          .from('day_end_reports')
          .insert(reportData)
          .select()
          .single()

        if (error) throw error
        reportId = data.id
        setExistingReportId(reportId)
      }

      // Delete existing related records
      const { error: deleteItemsError } = await supabase.from('day_end_report_items').delete().eq('day_end_report_id', reportId)
      if (deleteItemsError) throw deleteItemsError
      
      const { error: deleteCashError } = await supabase.from('day_end_report_cash_breakdown').delete().eq('day_end_report_id', reportId)
      if (deleteCashError) throw deleteCashError
      
      const { error: deleteExpensesError } = await supabase.from('day_end_report_expenses').delete().eq('day_end_report_id', reportId)
      if (deleteExpensesError) throw deleteExpensesError
      
      const { error: deleteInventoryError } = await supabase.from('day_end_report_inventory').delete().eq('day_end_report_id', reportId)
      if (deleteInventoryError) throw deleteInventoryError
      
      const { error: deleteReturnsError } = await supabase.from('day_end_report_returns').delete().eq('day_end_report_id', reportId)
      if (deleteReturnsError) throw deleteReturnsError
      
      const { error: deleteChequesError } = await supabase.from('day_end_report_cheques').delete().eq('day_end_report_id', reportId)
      if (deleteChequesError) throw deleteChequesError

      // Insert report items - deduplicate before inserting
      if (reportItems.length > 0) {
        // Create a Set to track unique items by a combination of fields
        const uniqueItemsMap = new Map()
        reportItems.forEach(item => {
          // Create a unique key based on order_id and on_demand_order_id
          const key = `${item.order_id || 'null'}_${item.on_demand_order_id || 'null'}`
          if (!uniqueItemsMap.has(key)) {
            uniqueItemsMap.set(key, item)
          }
        })
        
        const uniqueItems = Array.from(uniqueItemsMap.values())
        const itemsToInsert = uniqueItems.map(item => {
          const { id, created_at, ...itemData } = item // Remove id and created_at
          return {
            ...itemData,
            day_end_report_id: reportId
          }
        })
        const { error: itemsError } = await supabase
          .from('day_end_report_items')
          .insert(itemsToInsert)
        if (itemsError) throw itemsError
      }

      // Insert cash breakdown
      const cashTotal = calculateCashBreakdownTotal(cashBreakdown)
      const { error: cashError } = await supabase
        .from('day_end_report_cash_breakdown')
        .insert({
          day_end_report_id: reportId,
          ...cashBreakdown,
          total: cashTotal
        })
      if (cashError) throw cashError

      // Insert expenses
      const expensesTotal = calculateExpensesTotal(expenses)
      const { error: expensesError } = await supabase
        .from('day_end_report_expenses')
        .insert({
          day_end_report_id: reportId,
          ...expenses,
          total: expensesTotal
        })
      if (expensesError) throw expensesError

      // Insert inventory - FIXED: Remove redundant bag_weight_kg line
      const { error: inventoryError } = await supabase
        .from('day_end_report_inventory')
        .insert({
          day_end_report_id: reportId,
          ...inventory
        })
      if (inventoryError) throw inventoryError

      // Insert returns
      if (returns.length > 0) {
        const returnsToInsert = returns.map(ret => ({
          ...ret,
          day_end_report_id: reportId
        }))
        const { error: returnsError } = await supabase
          .from('day_end_report_returns')
          .insert(returnsToInsert)
        if (returnsError) throw returnsError
      }

      // Insert cheques
      const { error: chequesError } = await supabase
        .from('day_end_report_cheques')
        .insert({
          day_end_report_id: reportId,
          number_of_cheques: numberOfCheques
        })
      if (chequesError) throw chequesError

      setMessage({
        type: 'success',
        text: status === 'draft' ? 'Draft saved successfully!' : 'Report submitted successfully!'
      })

    } catch (error) {
      console.error('Error saving report:', error)
      // FIXED: More specific error message
      setMessage({ 
        type: 'error', 
        text: `Failed to save report. ${error instanceof Error ? error.message : 'Please try again.'}`
      })
    } finally {
      setLoading(false)
      isSavingRef.current = false
    }
  }

  const handleExportPDF = async () => {
    if (!existingReportId) {
      setMessage({
        type: 'error',
        text: 'Please save the report before exporting to PDF'
      })
      return
    }

    setExportingPDF(true)
    try {
      await exportDayEndReportToPDF(existingReportId)
      setMessage({
        type: 'success',
        text: 'PDF exported successfully!'
      })
    } catch (error) {
      console.error('Error exporting PDF:', error)
      setMessage({
        type: 'error',
        text: 'Failed to export PDF. Please try again.'
      })
    } finally {
      setExportingPDF(false)
    }
  }

  const addReturnItem = () => {
    setReturns([...returns, { return_item: '', weight_kg: 0 }])
  }

  const removeReturnItem = (index: number) => {
    const updatedReturns = returns.filter((_, i) => i !== index)
    setReturns(updatedReturns)
    
    // Remove from auto-populated set
    const updatedAutoPopulated = new Set(autoPopulatedReturns)
    updatedAutoPopulated.delete(index)
    setAutoPopulatedReturns(updatedAutoPopulated)
  }

  const updateReturnItem = (index: number, field: 'return_item' | 'weight_kg', value: string | number) => {
    const updated = [...returns]
    updated[index] = { ...updated[index], [field]: value }
    setReturns(updated)
  }

  // Calculate totals for display
  const cashBreakdownTotal = calculateCashBreakdownTotal(cashBreakdown)
  const expensesTotal = calculateExpensesTotal(expenses)
  const totalSalesKg = reportItems.reduce((sum, item) => sum + item.sales_kg, 0)
  const totalCash = reportItems.reduce((sum, item) => sum + item.cash_amount, 0)
  const totalCheque = reportItems.reduce((sum, item) => sum + item.cheque_amount, 0)
  const totalCredit = reportItems.reduce((sum, item) => sum + item.credit_amount, 0)

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <FileText className="w-6 h-6" />
          Day End Report
        </h1>
      </div>

      {message && (
        <div className={`mb-4 p-4 rounded ${message.type === 'success' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
          {message.text}
        </div>
      )}

      {/* Report Header */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <div className="text-center mb-6">
          <h2 className="text-xl font-bold">WEEHENA FARMS</h2>
          <h3 className="text-lg">CASH SUMMARY</h3>
          <h4 className="text-md">FRESH LINE</h4>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Date <span className="text-red-600">*</span>
            </label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              max={new Date().toISOString().split('T')[0]}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Area
            </label>
            <input
              type="text"
              value={area}
              onChange={(e) => setArea(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              placeholder="Auto-filled or enter manually"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Sale Rep Name <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              value={salesRepName}
              readOnly
              className="w-full px-3 py-2 border border-gray-300 rounded-md bg-gray-50"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Driver's Name
            </label>
            <input
              type="text"
              value={driversName}
              onChange={(e) => setDriversName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              placeholder="Optional"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Helper's Name
            </label>
            <input
              type="text"
              value={helpersName}
              onChange={(e) => setHelpersName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              placeholder="Optional"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Vehicle No
            </label>
            <input
              type="text"
              value={vehicleNo}
              onChange={(e) => setVehicleNo(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
              placeholder="Auto-filled from orders or enter manually"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Delivery Started
            </label>
            <div className="flex gap-2">
              <input
                type="time"
                value={deliveryStartedTime}
                onChange={(e) => setDeliveryStartedTime(e.target.value)}
                className="flex-1 px-3 py-2 border border-gray-300 rounded-md"
              />
              <select
                value={deliveryStartedPeriod}
                onChange={(e) => setDeliveryStartedPeriod(e.target.value as 'AM' | 'PM')}
                className="px-3 py-2 border border-gray-300 rounded-md"
              >
                <option value="AM">AM</option>
                <option value="PM">PM</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Delivery End
            </label>
            <div className="flex gap-2">
              <input
                type="time"
                value={deliveryEndTime}
                onChange={(e) => setDeliveryEndTime(e.target.value)}
                className="flex-1 px-3 py-2 border border-gray-300 rounded-md"
              />
              <select
                value={deliveryEndPeriod}
                onChange={(e) => setDeliveryEndPeriod(e.target.value as 'AM' | 'PM')}
                className="px-3 py-2 border border-gray-300 rounded-md"
              >
                <option value="AM">AM</option>
                <option value="PM">PM</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Orders Table */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <h3 className="text-lg font-semibold mb-4">Orders</h3>
        
        {loading ? (
          <div className="flex justify-center py-8">
            <Loader className="w-6 h-6 animate-spin text-red-600" />
          </div>
        ) : reportItems.length === 0 ? (
          <p className="text-gray-500 text-center py-8">
            No delivered orders found for the selected date
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">NO</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">CUSTOMER</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">CODE</th>
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">BILL NO</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">SALES (Kg)</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">CASH</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">CHEQUE</th>
                  <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">CREDIT</th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200">
                {reportItems.map((item, index) => (
                  <tr key={index}>
                    <td className="px-4 py-3 text-sm text-gray-900">{index + 1}</td>
                    <td className="px-4 py-3 text-sm text-gray-900">{item.customer_name}</td>
                    <td className="px-4 py-3 text-sm text-gray-900">{item.customer_code || '-'}</td>
                    <td className="px-4 py-3 text-sm text-gray-900">{item.bill_no || '-'}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 text-right">{item.sales_kg.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 text-right">{item.cash_amount.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 text-right">{item.cheque_amount.toFixed(2)}</td>
                    <td className="px-4 py-3 text-sm text-gray-900 text-right">{item.credit_amount.toFixed(2)}</td>
                  </tr>
                ))}
                <tr className="bg-gray-50 font-semibold">
                  <td colSpan={4} className="px-4 py-3 text-sm text-gray-900 text-right">TOTAL:</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{totalSalesKg.toFixed(2)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{totalCash.toFixed(2)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{totalCheque.toFixed(2)}</td>
                  <td className="px-4 py-3 text-sm text-gray-900 text-right">{totalCredit.toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Cash Breakdown Section */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <h3 className="text-lg font-semibold mb-4">Cash Breakdown</h3>
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {[
            { label: '5000', key: 'denomination_5000', value: 5000 },
            { label: '2000', key: 'denomination_2000', value: 2000 },
            { label: '1000', key: 'denomination_1000', value: 1000 },
            { label: '500', key: 'denomination_500', value: 500 },
            { label: '100', key: 'denomination_100', value: 100 },
            { label: '50', key: 'denomination_50', value: 50 },
            { label: '20', key: 'denomination_20', value: 20 },
            { label: '10', key: 'denomination_10', value: 10 },
            { label: '5', key: 'denomination_5', value: 5 },
            { label: '2', key: 'denomination_2', value: 2 }
          ].map((denom) => (
            <div key={denom.key}>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {denom.label} X
              </label>
              <input
                type="number"
                min="0"
                value={cashBreakdown[denom.key as keyof typeof cashBreakdown]}
                onChange={(e) => setCashBreakdown({
                  ...cashBreakdown,
                  [denom.key]: parseInt(e.target.value) || 0
                })}
                className="w-full px-3 py-2 border border-gray-300 rounded-md"
              />
            </div>
          ))}
        </div>
        <div className="mt-4 text-right">
          <span className="text-lg font-semibold">
            Total = {cashBreakdownTotal.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Expenses Section */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <h3 className="text-lg font-semibold mb-4">Expenses</h3>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Parking =
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={expenses.parking}
              onChange={(e) => setExpenses({ ...expenses, parking: parseFloat(e.target.value) || 0 })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Diesel =
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={expenses.diesel}
              onChange={(e) => setExpenses({ ...expenses, diesel: parseFloat(e.target.value) || 0 })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Food =
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={expenses.food}
              onChange={(e) => setExpenses({ ...expenses, food: parseFloat(e.target.value) || 0 })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Other =
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={expenses.other}
              onChange={(e) => setExpenses({ ...expenses, other: parseFloat(e.target.value) || 0 })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md"
            />
          </div>
        </div>
        <div className="mt-4 text-right">
          <span className="text-lg font-semibold">
            Total = {expensesTotal.toFixed(2)}
          </span>
        </div>
      </div>

      {/* Inventory Section */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-semibold">Inventory (Qty in Kg)</h3>
          {isCalculatingInventory && (
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <Loader className="w-4 h-4 animate-spin" />
              <span>Calculating...</span>
            </div>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full border border-gray-300">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-2 border border-gray-300 text-center"></th>
                <th className="px-4 py-2 border border-gray-300 text-center">Qty (Kg)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="px-4 py-2 border border-gray-300">Issue</td>
                <td className="px-4 py-2 border border-gray-300">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={inventory.issue_qty_kg}
                    readOnly
                    className="w-full px-2 py-1 border border-gray-300 rounded bg-gray-50"
                    title="Auto-calculated: Sales Orders Loaded Quantity + On Demand Assigned Quantity"
                  />
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2 border border-gray-300">Bag Weight</td>
                <td className="px-4 py-2 border border-gray-300">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={inventory.bag_weight_kg || 0}
                    readOnly
                    className="w-full px-2 py-1 border border-gray-300 rounded bg-gray-50"
                    title="Auto-calculated: Total bag weights from all orders"
                  />
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2 border border-gray-300">Sale</td>
                <td className="px-4 py-2 border border-gray-300">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={inventory.sale_qty_kg}
                    readOnly
                    className="w-full px-2 py-1 border border-gray-300 rounded bg-gray-50"
                    title="Auto-calculated: Final Delivery Weight + On Demand Sold Quantity"
                  />
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2 border border-gray-300">Return</td>
                <td className="px-4 py-2 border border-gray-300">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={inventory.return_qty_kg}
                    readOnly
                    className="w-full px-2 py-1 border border-gray-300 rounded bg-gray-50"
                    title="Auto-calculated: Returned quantity from all orders"
                  />
                </td>
              </tr>
              <tr>
                <td className="px-4 py-2 border border-gray-300">Balance</td>
                <td className="px-4 py-2 border border-gray-300">
                  <input
                    type="number"
                    step="0.01"
                    value={inventory.balance_qty_kg}
                    readOnly
                    className="w-full px-2 py-1 border border-gray-300 rounded bg-gray-50 font-semibold"
                    title="Auto-calculated: Issue - (Sale + Return)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm text-gray-600">
          All inventory values are auto-calculated from your orders and cannot be manually edited.
        </p>
      </div>

      {/* Number of Cheques */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <h3 className="text-lg font-semibold mb-4">No Of Cheque</h3>
        <input
          type="number"
          min="0"
          value={numberOfCheques}
          onChange={(e) => setNumberOfCheques(parseInt(e.target.value) || 0)}
          className="w-full md:w-64 px-3 py-2 border border-gray-300 rounded-md"
        />
      </div>

      {/* Return Items */}
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <h3 className="text-lg font-semibold mb-4">Return Items</h3>
        <div className="overflow-x-auto">
          <table className="min-w-full border border-gray-300">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-2 border border-gray-300 text-left">Return Item</th>
                <th className="px-4 py-2 border border-gray-300 text-left">Weight (Kg)</th>
                <th className="px-4 py-2 border border-gray-300 text-center">Actions</th>
              </tr>
            </thead>
            <tbody>
              {returns.map((ret, index) => (
                <tr key={index}>
                  <td className="px-4 py-2 border border-gray-300">
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={ret.return_item}
                        onChange={(e) => updateReturnItem(index, 'return_item', e.target.value)}
                        className="flex-1 px-2 py-1 border border-gray-300 rounded"
                        placeholder="Item name"
                      />
                      {autoPopulatedReturns.has(index) && (
                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-1 rounded">
                          Auto
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2 border border-gray-300">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={ret.weight_kg}
                      onChange={(e) => updateReturnItem(index, 'weight_kg', parseFloat(e.target.value) || 0)}
                      className="w-full px-2 py-1 border border-gray-300 rounded"
                    />
                  </td>
                  <td className="px-4 py-2 border border-gray-300 text-center">
                    <button
                      onClick={() => removeReturnItem(index)}
                      className="text-red-600 hover:text-red-700"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={2} className="px-4 py-2 border border-gray-300 font-semibold">
                  Total
                </td>
                <td className="px-4 py-2 border border-gray-300 text-right font-semibold">
                  {returns.reduce((sum, ret) => sum + ret.weight_kg, 0).toFixed(2)} Kg
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <button
          onClick={addReturnItem}
          className="mt-4 px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300"
        >
          + Add Return Item
        </button>
      </div>

      {/* Action Buttons */}
      <div className="flex gap-4 justify-end">
        {existingReportId && (
          <button
            onClick={handleExportPDF}
            disabled={exportingPDF}
            className="px-6 py-3 bg-green-600 text-white rounded-md hover:bg-green-700 flex items-center gap-2 disabled:opacity-50"
          >
            <Download className="w-5 h-5" />
            {exportingPDF ? 'Exporting...' : 'Export to PDF'}
          </button>
        )}
        <button
          onClick={handleSaveDraft}
          disabled={loading}
          className="px-6 py-3 bg-gray-600 text-white rounded-md hover:bg-gray-700 flex items-center gap-2 disabled:opacity-50"
        >
          <Save className="w-5 h-5" />
          Save as Draft
        </button>
        <button
          onClick={handleSubmit}
          disabled={loading || reportItems.length === 0}
          className="px-6 py-3 bg-red-600 text-white rounded-md hover:bg-red-700 flex items-center gap-2 disabled:opacity-50"
        >
          <Send className="w-5 h-5" />
          Submit Report
        </button>
      </div>
    </div>
  )
}