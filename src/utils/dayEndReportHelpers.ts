import { Order, OnDemandOrder, DayEndReportItem } from '../lib/supabase'

// Calculate total kilos from order items
export const calculateTotalKilosFromOrder = (order: Order): number => {
  if (!order.order_items || order.order_items.length === 0) return 0
  
  return order.order_items.reduce((total, item) => {
    // Check if product is in Sausages category
    const categoryName = item.products?.categories?.category_name
    const isSausageProduct = categoryName === 'Sausages'
    
    let quantity = 0
    
    if (isSausageProduct) {
      // For sausage products: use loaded_quantity (no final delivery weights)
      quantity = item.loaded_quantity || item.quantity || 0
    } else {
      // For non-sausage products: use final_delivery_weight_kg, fallback to loaded_quantity
      quantity = item.final_delivery_weight_kg || item.loaded_quantity || item.quantity || 0
    }
    
    return total + quantity
  }, 0)
}

// Calculate total kilos from on-demand order
export const calculateTotalKilosFromOnDemandOrder = (order: OnDemandOrder): number => {
  return order.loaded_quantity || order.quantity_sold || 0
}

// Determine payment amount by method
export const getPaymentAmountByMethod = (
  order: Order | OnDemandOrder,
  method: 'Cash' | 'Cheque' | 'Credit'
): number => {
  const totalAmount = (order as any).total_amount || 0
  const collectedAmount = order.collected_amount || 0
  const paymentMethod = order.payment_method

  // No payment method means no payment was collected at delivery
  // Show the full order total under CREDIT column
  if (!paymentMethod) {
    if (method === 'Credit') {
      return totalAmount
    }
    return 0
  }

  if (method === 'Cash' && paymentMethod === 'Cash') {
    return collectedAmount
  }
  if (method === 'Cheque' && paymentMethod === 'Cheque') {
    return collectedAmount
  }
  if (method === 'Credit' && (paymentMethod === 'Net' || paymentMethod === 'Credit Card' || paymentMethod === 'Bank Transfer')) {
    return collectedAmount
  }

  return 0
}

// Calculate cash breakdown total
export const calculateCashBreakdownTotal = (breakdown: {
  denomination_5000: number
  denomination_2000: number
  denomination_1000: number
  denomination_500: number
  denomination_100: number
  denomination_50: number
  denomination_20: number
  denomination_10: number
  denomination_5: number
  denomination_2: number
}): number => {
  return (
    breakdown.denomination_5000 * 5000 +
    breakdown.denomination_2000 * 2000 +
    breakdown.denomination_1000 * 1000 +
    breakdown.denomination_500 * 500 +
    breakdown.denomination_100 * 100 +
    breakdown.denomination_50 * 50 +
    breakdown.denomination_20 * 20 +
    breakdown.denomination_10 * 10 +
    breakdown.denomination_5 * 5 +
    breakdown.denomination_2 * 2
  )
}

// Calculate expenses total
export const calculateExpensesTotal = (expenses: {
  parking: number
  diesel: number
  food: number
  other: number
}): number => {
  return expenses.parking + expenses.diesel + expenses.food + expenses.other
}

// Validate report data before submission
export const validateReportData = (
  report: any,
  items: DayEndReportItem[]
): { isValid: boolean; errors: string[] } => {
  const errors: string[] = []
  
  if (!report.report_date) {
    errors.push('Report date is required')
  }
  
  if (!report.sales_rep_name) {
    errors.push('Sales rep name is required')
  }
  
  if (items.length === 0) {
    errors.push('At least one order item is required')
  }
  
  return {
    isValid: errors.length === 0,
    errors
  }
}

// Format report data for display
export const formatReportData = (report: any): any => {
  return {
    ...report,
    report_date: new Date(report.report_date).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })
  }
}

// Get most common vehicle number from orders
export const getMostCommonVehicleNumber = (orders: (Order | OnDemandOrder)[]): string | null => {
  const vehicleNumbers: { [key: string]: number } = {}
  
  orders.forEach(order => {
    const vehicleNo = (order as Order).vehicle_number
    if (vehicleNo) {
      vehicleNumbers[vehicleNo] = (vehicleNumbers[vehicleNo] || 0) + 1
    }
  })
  
  if (Object.keys(vehicleNumbers).length === 0) return null
  
  return Object.keys(vehicleNumbers).reduce((a, b) =>
    vehicleNumbers[a] > vehicleNumbers[b] ? a : b
  )
}

// Aggregate report items by customer (combine all orders for same customer)
export const aggregateReportItemsByCustomer = (
  items: DayEndReportItem[]
): DayEndReportItem[] => {
  // Group items by customer identifier (using customer_name + customer_code as key)
  const customerMap = new Map<string, {
    customer_name: string
    customer_code: string | null
    bill_count: number
    sales_kg: number
    cash_amount: number
    cheque_amount: number
    credit_amount: number
    order_ids: string[]
    on_demand_order_ids: string[]
  }>()

  items.forEach(item => {
    const key = `${item.customer_name}-${item.customer_code || 'NOCODE'}`
    
    if (customerMap.has(key)) {
      const existing = customerMap.get(key)!
      existing.bill_count += 1
      existing.sales_kg += item.sales_kg
      existing.cash_amount += item.cash_amount
      existing.cheque_amount += item.cheque_amount
      existing.credit_amount += item.credit_amount
      
      if (item.order_id) existing.order_ids.push(item.order_id)
      if (item.on_demand_order_id) existing.on_demand_order_ids.push(item.on_demand_order_id)
    } else {
      customerMap.set(key, {
        customer_name: item.customer_name,
        customer_code: item.customer_code,
        bill_count: 1,
        sales_kg: item.sales_kg,
        cash_amount: item.cash_amount,
        cheque_amount: item.cheque_amount,
        credit_amount: item.credit_amount,
        order_ids: item.order_id ? [item.order_id] : [],
        on_demand_order_ids: item.on_demand_order_id ? [item.on_demand_order_id] : []
      })
    }
  })

  // Convert map back to array of DayEndReportItem
  const aggregatedItems: DayEndReportItem[] = []
  customerMap.forEach((data, key) => {
    aggregatedItems.push({
      id: '', // Will be generated on save
      day_end_report_id: '', // Will be set on save
      order_id: data.order_ids[0] || null,
      on_demand_order_id: data.on_demand_order_ids[0] || null,
      customer_name: data.customer_name,
      customer_code: data.customer_code,
      bill_no: `${data.bill_count} bill${data.bill_count > 1 ? 's' : ''}`,
      sales_kg: data.sales_kg,
      cash_amount: data.cash_amount,
      cheque_amount: data.cheque_amount,
      credit_amount: data.credit_amount,
      order_type: 'sales_order',
      created_at: new Date().toISOString()
    })
  })

  return aggregatedItems
}